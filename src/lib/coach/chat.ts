/** Conversation avec le coach : Claude dispose du profil et peut consulter les parties ou Stockfish. */
import { z } from 'zod';
import type { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { isNormal } from 'chessops/types';
import type { Engine } from '../engine/uci';
import type { Game } from '../types';
import { fenOf, legalMove, numberedLine, posAt, posFromFen, uciOf } from '../chess/position';
import { formatScore } from '../chess/score';
import { openingFamily, openingLine } from '../chesscom/openings';
import { timeControlText } from '../format';
import { CLASS_LABEL, END_LABEL } from '../training/labels';
import { parseRef, type Plan } from '../training/plan';
import { describeGame, type Checked } from './coach';
import { buildDigest, type DigestInput } from './digest';
import { legalSans, movesIn, unknownMoves } from './guard';
import { CHAT, coachFor } from './prompts';
import type { AskOptions, CoachProvider, CoachTool, Turn } from './types';

export interface ChatSource {
  input: DigestInput;
  /** Parties de la cadence étudiée, de la plus ancienne à la plus récente. */
  list: readonly Game[];
  plan: Plan | null;
  engine: () => Engine;
}

const FR_TO_EN: Record<string, string> = { R: 'K', D: 'Q', T: 'R', F: 'B', C: 'N' };

/** Lit un coup écrit en notation française (« 14…Cxe5 »), internationale ou UCI. Renvoie l'UCI, ou null. */
export function readMove(pos: Chess, text: string): string | null {
  const raw = text.trim().replace(/^\d+\s*(\.{1,3}|…)\s*/, '').replace(/[!?]+$/, '');
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(raw) && legalMove(pos, raw)) return raw;
  const castled = raw.replace(/0/g, 'O');
  for (const san of [castled.replace(/[RDTFC]/g, (c) => FR_TO_EN[c]), castled]) {
    const move = parseSan(pos, san);
    if (move && isNormal(move)) return uciOf(pos, move);
  }
  return null;
}

const day = (g: Game): string => new Date(g.t * 1000).toISOString().slice(0, 10);
const openingName = (g: Game): string => {
  const line = openingLine(g.opening);
  return openingFamily(g.opening) + (line ? `, ${line}` : '');
};
const outcome = (g: Game): string => (g.score === 1 ? 'gagnée' : g.score === 0 ? 'perdue' : 'nulle');

function tool<S extends z.ZodObject>(t: CoachTool<S>): CoachTool {
  return t as unknown as CoachTool;
}

/** `seen` recueille tout ce que les outils ont montré à Claude : ces coups-là, il peut les citer. */
function chatTools(src: ChatSource, seen: string[]): CoachTool[] {
  const { games, analyses } = src.input;
  const show = (text: string): string => {
    seen.push(text);
    return text;
  };
  const find = (id: string): Game => {
    const g = games.get(id.replace(/[[\]]/g, '').trim());
    if (!g) throw new Error(`Aucune partie ne porte l’identifiant ${id}. Utilise l’outil parties pour en obtenir.`);
    return g;
  };

  return [
    tool({
      name: 'parties',
      description:
        'Liste des parties du joueur, de la plus récente à la plus ancienne : identifiant, date, couleur, ouverture, résultat, précision et nombre de gaffes. À utiliser pour trouver une partie précise ou comparer un groupe de parties.',
      schema: z.object({
        ouverture: z.string().nullable().describe('Mot contenu dans le nom de l’ouverture, ou null'),
        couleur: z.enum(['blancs', 'noirs']).nullable(),
        resultat: z.enum(['gagnée', 'perdue', 'nulle']).nullable(),
        nombre: z.number().describe('Nombre de parties voulu, 20 au plus'),
      }),
      label: 'Je cherche dans tes parties…',
      run: async (a) => {
        const word = a.ouverture?.toLowerCase();
        const hits = [...src.list]
          .reverse()
          .filter(
            (g) =>
              (!word || openingName(g).toLowerCase().includes(word)) &&
              (!a.couleur || (g.side === 'w') === (a.couleur === 'blancs')) &&
              (!a.resultat || outcome(g) === a.resultat),
          );
        const rows = hits.slice(0, Math.max(1, Math.min(20, Math.round(a.nombre)))).map((g) => {
          const an = analyses.get(g.id);
          const depth = an ? `, précision ${an.acc[0] ?? '—'}, ${an.counts.gaffe[0]} gaffes` : ', pas encore analysée';
          return `${g.id} | ${day(g)} | ${g.side === 'w' ? 'blancs' : 'noirs'} | ${openingName(g)} | ${outcome(g)} (${END_LABEL[g.end]}) | ${CLASS_LABEL[g.cls]} ${timeControlText(g.tc)}, adversaire ${g.opp}${depth}`;
        });
        return show(rows.length ? `${hits.length} parties trouvées, dont :\n${rows.join('\n')}` : 'Aucune partie ne correspond.');
      },
    }),
    tool({
      name: 'partie',
      description:
        'Une partie complète : tous les coups, les évaluations de Stockfish avant et après chaque erreur, le meilleur coup, et le temps dépensé. À utiliser avant de commenter une partie.',
      schema: z.object({ id: z.string().describe('Identifiant de la partie') }),
      label: 'Je relis la partie…',
      run: async ({ id }) => {
        const g = find(id);
        return show(describeGame(g, analyses.get(g.id)));
      },
    }),
    tool({
      name: 'stockfish',
      description:
        'Évalue une position avec Stockfish et donne ses trois meilleures lignes. À utiliser pour toute question sur une position, un coup ou une variante.',
      schema: z.object({
        position: z.string().describe('FEN, ou identifiant « partie:demi-coup » donné dans les données, ou « depart »'),
        coups: z.array(z.string()).describe('Coups à jouer d’abord depuis cette position, en notation française. Liste vide si aucun.'),
      }),
      label: 'Je vérifie avec Stockfish…',
      run: async ({ position, coups }) => {
        const pos = readPosition(position, games);
        for (const c of coups) {
          const uci = readMove(pos, c);
          if (!uci) throw new Error(`Le coup ${c} est impossible dans la position ${fenOf(pos)}.`);
          pos.play(legalMove(pos, uci)!);
        }
        seen.push([...legalSans(pos)].join(' '));
        if (pos.isCheckmate()) return show('Échec et mat.');
        if (pos.isEnd()) return show('Partie nulle dans cette position.');
        const white = pos.turn === 'white';
        const lines = await src.engine().search({ fen: fenOf(pos) }, { nodes: 400_000, movetime: 4000, multipv: 3 });
        const rows = lines.map((l) => `${formatScore(white ? l.score : -l.score)} : ${numberedLine(pos, l.moves.slice(0, 8), 'fr')}`);
        return show(`FEN ${fenOf(pos)}, trait aux ${white ? 'blancs' : 'noirs'}. Évaluations du point de vue des blancs :\n${rows.join('\n')}`);
      },
    }),
  ];
}

function readPosition(text: string, games: ReadonlyMap<string, Game>): Chess {
  const t = text.replace(/[[\]]/g, '').trim();
  if (t === 'depart' || t === 'départ') return posAt('', 0);
  if (t.includes('/')) {
    try {
      return posFromFen(t);
    } catch {
      throw new Error(`Cette FEN n’est pas valide : ${t}`);
    }
  }
  const { gameId, ply } = parseRef(t);
  const g = games.get(gameId);
  if (!g || !Number.isInteger(ply) || ply < 0) throw new Error(`Position inconnue : ${t}`);
  return posAt(g.moves, ply);
}

const planText = (p: Plan): string =>
  [
    `« ${p.titre} » ${p.resume}`,
    ...p.axes.map((a, i) => `${i + 1}. ${a.titre} : ${a.constat} ${a.methode}`),
    `Règle de la semaine : ${p.regle}`,
  ].join('\n');

/** Au-delà, les plus anciens messages sont oubliés : la conversation reste rapide et peu coûteuse. */
const MEMORY = 16;

export async function chat(
  coach: CoachProvider,
  src: ChatSource,
  history: readonly Turn[],
  question: string,
  options: Omit<AskOptions, 'effort' | 'tools'>,
): Promise<Checked> {
  const digest = buildDigest(src.input);
  const intro = `<donnees>\n${digest}\n</donnees>${src.plan ? `\n\n<programme_en_cours>\n${planText(src.plan)}\n</programme_en_cours>` : ''}`;
  const seen = [intro, question, ...history.map((t) => t.text)];
  // Les tours commencent et finissent par le joueur ; les données restent toujours en tête.
  let recent = history.slice(-MEMORY);
  while (recent.length && recent[0].role !== 'user') recent = recent.slice(1);
  const turns: Turn[] = [...recent, { role: 'user', text: question }];
  turns[0] = { role: 'user', text: `${intro}\n\n${turns[0].text}` };
  const a = await coach.text(`${coachFor(src.input.profile.level)}\n\n${CHAT}`, turns, { ...options, effort: 'normal', tools: chatTools(src, seen) });
  const known = new Set(seen.flatMap(movesIn));
  return { text: a.value, doubtful: unknownMoves(a.value, known), usage: a.usage, cut: a.cut ?? false };
}
