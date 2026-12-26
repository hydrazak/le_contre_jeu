/**
 * Vérifie ce que Claude écrit. Il raisonne bien mais calcule mal les variantes : tout coup et tout
 * chiffre cité doit figurer dans les données que l'app lui a fournies.
 */
import type { Chess } from 'chessops/chess';
import { makeSan } from 'chessops/san';
import { localSan } from '../chess/position';

/** Coups de pièces et roques en notation française : Cf3, Dxd5+, Tfe1, O-O. Les coups de pion se confondent avec des cases. */
const PIECE_MOVE = /(?<![\p{L}\d])(?:[RDTFC][a-h]?[1-8]?x?[a-h][1-8](?:=[DTFC])?|O-O-O|O-O)[+#]?(?![\p{L}\d])/gu;

const bare = (san: string): string => san.replace(/[+#!?]/g, '');

export const movesIn = (text: string): string[] => [...text.matchAll(PIECE_MOVE)].map((m) => bare(m[0]));

/** Coups légaux des deux camps dans une position : on peut parler d'une menace sans la jouer. */
export function legalSans(pos: Chess): Set<string> {
  const out = new Set<string>();
  for (const turn of ['white', 'black'] as const) {
    const p = pos.clone();
    p.turn = turn;
    if (turn !== pos.turn) p.epSquare = undefined;
    for (const [from, dests] of p.allDests()) for (const to of dests) out.add(bare(localSan(makeSan(p, { from, to }), 'fr')));
  }
  return out;
}

export function unknownMoves(text: string, known: ReadonlySet<string>): string[] {
  return [...new Set(movesIn(text).filter((m) => !known.has(m)))];
}

const NUMBER = /(?<![\p{L}\d.,:])\d+(?:[.,]\d+)?(?![\p{L}\d:])/gu;
const parse = (s: string): number => Number(s.replace(',', '.'));
/** Identifiants de parties : leurs chiffres ne sont pas des mesures. */
const IDS = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;

/** Chiffres d'un texte qu'on ne retrouve pas dans les données (arrondis acceptés). */
export function unknownNumbers(text: string, data: string): string[] {
  const clean = (s: string) => s.replace(/(\d)[\u202f\u00a0](?=\d{3})/g, '$1');
  const known = [...clean(data.replace(IDS, ' ')).matchAll(NUMBER)].map((m) => parse(m[0]));
  const source = clean(text);
  const out: string[] = [];
  for (const m of source.matchAll(NUMBER)) {
    const raw = m[0];
    const v = parse(raw);
    const after = source.slice(m.index + raw.length, m.index + raw.length + 14);
    const share = /^[\s\u00a0\u202f]*%/.test(after);
    // Petits nombres, durées et consignes (« 3 coups », « 20 minutes ») : ce ne sont pas des mesures.
    if (!share && !/[.,]/.test(raw) && (v <= 12 || /^[\s\u00a0]*(min|s\b|sec|coup|jour|séance|position|exercice)/i.test(after))) continue;
    if (share && (v === 100 || v === 0)) continue;
    const digits = raw.split(/[.,]/)[1]?.length ?? 0;
    const tol = 0.5 * 10 ** -digits + 1e-9;
    if (!known.some((k) => Math.abs(k - v) <= tol)) out.push(raw);
  }
  return [...new Set(out)];
}

/** Retire les phrases qui contiennent un élément non vérifié. */
export function dropSentences(text: string, bad: readonly string[]): string {
  if (!bad.length) return text;
  // Coupe après une ponctuation finale suivie d'une majuscule : « 14.Cf3 » et « 0,8 » ne coupent pas.
  const sentences = text.split(/(?<=[.!?…»])\s+(?=[\p{Lu}«])/u);
  const kept = sentences.filter((s) => !bad.some((b) => s.includes(b)));
  return kept.join(' ').trim();
}
