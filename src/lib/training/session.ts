/** Transforme une séance du programme en exercices concrets, tirés des parties du joueur. */
import type { Chess } from 'chessops/chess';
import { DROP, type ErrorRec, type Game, type GameAnalysis, type Phase, type Theme } from '../types';
import { attackersOf } from '../chess/motifs';
import { legalMove, movesOf, otherSide, colorOf, posAt, sideAt } from '../chess/position';
import { mateIn, winPct } from '../chess/score';
import { inReach, type Level } from '../stats/level';
import { errorsOf, hadWinning } from '../stats/metrics';
import { AXIS_THEMES, axisOf, filterGames, type Profile, type RepeatedMistake } from '../stats/profile';
import { DRILLS, type Drill } from './drills';
import { guideFor } from './library';
import { PUZZLE_THEMES, pickPuzzles, startSkill, type Puzzle, type Skill } from './puzzles';
import { parseRef, refId, type BlockType, type Plan, type PlanBlock, type PlanSession } from './plan';
import { isDue, type Card } from './srs';

export type Exercise =
  | { kind: 'revision'; gameId: string; ply: number; theme: Theme }
  | { kind: 'puzzles'; puzzle: Puzzle; theme: Theme | null }
  | { kind: 'gaffe'; gameId: string; ply: number; blunder: boolean; theme: Theme | null }
  | { kind: 'ouverture'; mistake: RepeatedMistake }
  | { kind: 'finale'; drill: Drill }
  | { kind: 'conversion'; gameId: string; ply: number }
  | { kind: 'partie'; minutes: number };

export interface Block {
  type: BlockType;
  theme: Theme | null;
  consigne: string;
  /** Durée prévue par le programme. */
  minutes?: number;
  exercises: Exercise[];
}

export interface SessionContext {
  /** Profil des parties dont s'occupe le programme. */
  profile: Profile;
  /** Début de ces parties, quand ce ne sont pas toutes : leurs erreurs passent avant les plus anciennes. */
  since?: number;
  /** Mauvais coups d'ouverture répétés sur tout l'historique, pour compléter ceux de `profile`. */
  habits?: readonly RepeatedMistake[];
  games: readonly Game[];
  /** Sans les erreurs d'inattention mises de côté. */
  analyses: ReadonlyMap<string, GameAnalysis>;
  cards: Readonly<Record<string, Card>>;
  skills: Partial<Record<Theme, Skill>>;
  seen: readonly string[];
  puzzles: readonly Puzzle[];
  rating: number;
  now: number;
  /** Positions citées par le programme : elles passent en premier. */
  cited: ReadonlySet<string>;
  random: () => number;
}

/** Durée moyenne d'un exercice, explication comprise, en minutes. */
const MINUTES: Record<Exclude<BlockType, 'partie'>, number> = {
  revision: 1.2,
  puzzles: 1,
  gaffe: 0.6,
  ouverture: 1,
  finale: 5,
  conversion: 7,
};

export const citedBy = (plan: Plan | null): Set<string> => new Set(plan?.axes.flatMap((a) => a.exemples) ?? []);

/** Générateur aléatoire reproductible : l'aperçu de l'accueil montre le vrai premier exercice. */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

type Deep = { g: Game; a: GameAnalysis };

const deepGames = (ctx: SessionContext): Deep[] =>
  filterGames(ctx.games, ctx.profile.filter).flatMap((g) => {
    const a = ctx.analyses.get(g.id);
    return a ? [{ g, a }] : [];
  });

/** Mat en un ou deux coups que le joueur n'a pas vu : la distance, sinon null. */
export function missedMate(e: ErrorRec): number | null {
  const m = e.way === 'rate' ? mateIn(e.before) : null;
  return m !== null && m > 0 && m <= 2 ? m : null;
}

/**
 * Une erreur fait un bon exercice s'il y a encore quelque chose à sauver et peu de bons coups. Au début, voir la menace
 * compte plus que trouver le seul bon coup : on en accepte trois. Un mat court manqué sert toujours.
 */
export const teaches = (e: ErrorRec, level: Level): boolean =>
  missedMate(e) !== null ||
  (e.drop >= DROP.erreur &&
    e.good !== null &&
    e.good.length > 0 &&
    e.good.length <= (level === 'debutant' ? 3 : 2) &&
    winPct(e.before) >= 20 &&
    e.ply >= 4);

const priority = (ctx: SessionContext, g: Game): number => (ctx.since && g.t >= ctx.since ? 2 : 1);

const affinity = (theme: Theme, wanted: Theme | null): number =>
  !wanted ? 1 : theme === wanted ? 3 : AXIS_THEMES[axisOf(wanted)].includes(theme) ? 1.5 : 0.4;

/** Mes erreurs à rejouer. `phase` : seulement celles de ce moment de la partie, quel que soit leur motif. */
function revisions(ctx: SessionContext, theme: Theme | null, count: number, used: Set<string>, phase: Phase | null = null): Exercise[] {
  if (count <= 0) return [];
  const due: { x: Exercise; w: number }[] = [];
  const fresh: { x: Exercise; w: number }[] = [];
  for (const { g, a } of deepGames(ctx)) {
    const age = (ctx.now - g.t) / 86400;
    for (const e of errorsOf(g, a, 0)) {
      const id = refId({ gameId: g.id, ply: e.ply });
      if (used.has(id) || (phase && e.phase !== phase) || !teaches(e, ctx.profile.level)) continue;
      const x: Exercise = { kind: 'revision', gameId: g.id, ply: e.ply, theme: e.theme };
      const card = ctx.cards[id];
      if (card) {
        if (isDue(card, ctx.now)) due.push({ x, w: ctx.now - card.due + 86400 * affinity(e.theme, theme) });
        continue;
      }
      if (!inReach(ctx.profile.level, g, e)) continue;
      const recent = 0.5 + 0.5 * Math.exp(-Math.max(0, age) / 60);
      // Mat manqué dans une partie restée gagnée : la perte est faible, l'exercice excellent.
      const worth = missedMate(e) ? Math.max(e.drop, 20) : e.drop;
      fresh.push({ x, w: worth * recent * priority(ctx, g) * (phase ? 1 : affinity(e.theme, theme)) * (ctx.cited.has(id) ? 1.5 : 1) });
    }
  }
  const byWeight = (p: { w: number }, q: { w: number }) => q.w - p.w;
  // Au plus deux tiers de révisions dues : il reste toujours du neuf.
  const dueMax = fresh.length ? Math.ceil(count * 0.66) : count;
  const picked: Exercise[] = [];
  const perGame = new Map<string, number>();
  const take = (list: { x: Exercise }[], max: number): void => {
    for (const { x } of list) {
      if (picked.length >= max) return;
      if (x.kind !== 'revision' || picked.includes(x)) continue;
      const n = perGame.get(x.gameId) ?? 0;
      if (n >= 1 && list.length > max) continue;
      perGame.set(x.gameId, n + 1);
      picked.push(x);
    }
  };
  take(due.sort(byWeight), dueMax);
  take(fresh.sort(byWeight), count);
  take(due, count);
  for (const x of picked) if (x.kind === 'revision') used.add(refId(x));
  return picked;
}

/** Un coup sûr mais qui en a l'air risqué : une prise, un échec, ou une pièce posée sur une case attaquée. */
function looksRisky(pos: Chess, uci: string): boolean {
  const move = legalMove(pos, uci);
  if (!move) return false;
  if (pos.board.occupied.has(move.to)) return true;
  const after = pos.clone();
  after.play(move);
  return after.isCheck() || attackersOf(after, move.to, after.turn).nonEmpty();
}

function blunderCheck(ctx: SessionContext, theme: Theme | null, count: number, used: Set<string>): Exercise[] {
  const deep = shuffle(deepGames(ctx), ctx.random);
  const traps: { x: Exercise; w: number }[] = [];
  const safe: Exercise[] = [];
  const maybe: Exercise[] = [];
  const wantSafe = Math.floor(count / 2);
  for (const { g, a } of deep) {
    for (const e of errorsOf(g, a, 0)) {
      const id = refId({ gameId: g.id, ply: e.ply });
      if (e.way !== 'subi' || e.drop < DROP.gaffe || used.has(id) || winPct(e.before) < 25 || !inReach(ctx.profile.level, g, e)) continue;
      const x: Exercise = { kind: 'gaffe', gameId: g.id, ply: e.ply, blunder: true, theme: e.theme };
      traps.push({ x, w: priority(ctx, g) * affinity(e.theme, theme) * (0.6 + ctx.random()) });
    }
    if (safe.length >= wantSafe) continue;
    const moves = movesOf(g.moves);
    const plies = moves.map((_, k) => k).filter((k) => k >= 10 && sideAt(k) === g.side && Math.abs(a.ev[k]) < 400);
    // Un seul coup sûr par partie, pour varier les positions.
    for (const k of shuffle(plies, ctx.random).slice(0, 8)) {
      const sign = g.side === 'w' ? 1 : -1;
      if (winPct(sign * a.ev[k]) - winPct(sign * a.ev[k + 1]) > 2) continue;
      const x: Exercise = { kind: 'gaffe', gameId: g.id, ply: k, blunder: false, theme: null };
      if (looksRisky(posAt(g.moves, k), moves[k])) {
        safe.push(x);
        break;
      }
      if (maybe.length < count) maybe.push(x);
    }
  }
  const good = [...safe, ...maybe].slice(0, wantSafe);
  const bad = traps
    .sort((p, q) => q.w - p.w)
    .slice(0, count - good.length)
    .map((t) => t.x);
  for (const x of bad) if (x.kind === 'gaffe') used.add(refId(x));
  return shuffle([...good, ...bad], ctx.random);
}

export const drillCard = (d: Drill): string => `finale:${d.id}`;
export const conversionCard = (x: { gameId: string; ply: number }): string => `conversion:${refId(x)}`;
export const openingCard = (m: RepeatedMistake): string => `ouverture:${m.path.join('')}${m.played}`;

/** À faire d'abord : ce qui est dû, puis ce qui n'a jamais été vu, puis le reste. */
const urgency = (card: Card | undefined, now: number): number => (card ? (isDue(card, now) ? 0 : 2 + card.due / 1e11) : 1);

function finales(ctx: SessionContext, count: number): Exercise[] {
  // Au début, les mats et les pions simples d'abord, revus autant qu'il faut : le reste attend.
  const first = ctx.profile.level === 'debutant';
  const weak = new Set(
    ctx.profile.finales
      .filter((f) => !first && f.n >= 3)
      .sort((a, b) => a.score - a.entry - (b.score - b.entry))
      .slice(0, 2)
      .map((f) => f.kind),
  );
  return DRILLS.map((drill) => ({
    drill,
    w: urgency(ctx.cards[drillCard(drill)], ctx.now) * 10 + (first ? (drill.level - 1) * 40 : drill.level * 2) - (weak.has(drill.kind) ? 3 : 0),
  }))
    .sort((a, b) => a.w - b.w)
    .slice(0, count)
    .map(({ drill }) => ({ kind: 'finale', drill }));
}

/** Positions gagnantes non gagnées : juste avant l'erreur qui a fait basculer la partie. */
function conversions(ctx: SessionContext, count: number): Exercise[] {
  const list: { x: Exercise & { kind: 'conversion' }; w: number }[] = [];
  for (const { g, a } of deepGames(ctx)) {
    if (g.score === 1 || !hadWinning(g, a, 0)) continue;
    const turn = errorsOf(g, a, 0).find((e) => e.drop >= DROP.erreur && winPct(e.before) >= 80);
    if (!turn) continue;
    const x = { kind: 'conversion' as const, gameId: g.id, ply: turn.ply };
    list.push({ x, w: urgency(ctx.cards[conversionCard(x)], ctx.now) * 1000 + (ctx.now - g.t) / 86400 });
  }
  return list
    .sort((a, b) => a.w - b.w)
    .slice(0, count)
    .map(({ x }) => x);
}

function openings(ctx: SessionContext, count: number, used: Set<string>): Exercise[] {
  const ranked = (list: readonly RepeatedMistake[]): RepeatedMistake[] => {
    const w = (m: RepeatedMistake): number => urgency(ctx.cards[openingCard(m)], ctx.now) * 100 - m.n * m.drop;
    return [...list].sort((a, b) => w(a) - w(b));
  };
  const now = new Set(ctx.profile.repeated.map(openingCard));
  const habits = [...ranked(ctx.profile.repeated), ...ranked((ctx.habits ?? []).filter((m) => !now.has(openingCard(m))))]
    .slice(0, count)
    .map((mistake): Exercise => ({ kind: 'ouverture', mistake }));
  return [...habits, ...revisions(ctx, null, count - habits.length, used, 'ouverture')];
}

function tactics(ctx: SessionContext, theme: Theme | null, count: number, used: Set<string>): Exercise[] {
  const wanted = theme === 'pion' ? 'pieceEnPrise' : theme;
  const t = wanted && PUZZLE_THEMES.includes(wanted) ? wanted : null;
  const skill = ctx.skills[t ?? 'calcul'] ?? startSkill(ctx.rating);
  const seen = new Set([...ctx.seen, ...used]);
  const list = pickPuzzles(ctx.puzzles, t, skill.r, seen, count, ctx.random);
  for (const p of list) used.add(p.id);
  return list.map((puzzle) => ({ kind: 'puzzles', puzzle, theme: t }));
}

function fill(ctx: SessionContext, b: PlanBlock, used: Set<string>): Exercise[] {
  if (b.type === 'partie') return [{ kind: 'partie', minutes: b.minutes }];
  const count = Math.max(b.type === 'finale' || b.type === 'conversion' ? 1 : 3, Math.round(b.minutes / MINUTES[b.type]));
  switch (b.type) {
    case 'revision':
      return revisions(ctx, b.theme, count, used);
    case 'puzzles':
      return tactics(ctx, b.theme, count, used);
    case 'gaffe':
      return blunderCheck(ctx, b.theme, count, used);
    case 'ouverture':
      return openings(ctx, count, used);
    case 'finale':
      return finales(ctx, count);
    case 'conversion':
      return conversions(ctx, count);
  }
}

/** Consigne d'un exercice : celle du bloc, sauf quand l'erreur à rejouer relève d'un autre chantier. */
export function hintFor(b: Pick<Block, 'type' | 'theme' | 'consigne'>, x: Exercise, level: Level): string {
  if (x.kind !== 'revision') return b.consigne;
  const aim = b.type === 'ouverture' ? 'ouverture' : b.theme && axisOf(b.theme);
  const own = axisOf(x.theme);
  return !aim || own === aim ? b.consigne : guideFor(level)[own].consigne;
}

/** Exercices de chaque bloc. Un bloc sans matière (pas assez de parties) devient des exercices sur le même motif. */
export function buildBlocks(session: PlanSession, ctx: SessionContext): Block[] {
  const used = new Set<string>();
  return session.blocs.map((b) => {
    const { type, theme, consigne, minutes } = b;
    const exercises = fill(ctx, b, used);
    if (exercises.length) return { type, theme, consigne, minutes, exercises };
    return { type: 'puzzles', theme, consigne, minutes, exercises: tactics(ctx, theme, Math.max(3, Math.round(minutes)), used) };
  });
}

/** Révisions dues aujourd'hui, hors programme. */
export function dueCards(ctx: Pick<SessionContext, 'cards' | 'analyses' | 'now'>): string[] {
  return Object.values(ctx.cards)
    .filter((c) => isDue(c, ctx.now) && !c.id.startsWith('finale:') && !c.id.startsWith('conversion:') && !c.id.startsWith('ouverture:'))
    .filter((c) => {
      const { gameId, ply } = parseRef(c.id);
      return ctx.analyses.get(gameId)?.errs.some((e) => e.ply === ply);
    })
    .map((c) => c.id);
}

/** Camp qui doit jouer dans un exercice de finale : le plus fort pour gagner, le plus faible pour annuler. */
export function drillSide(d: Drill, pos: Chess): 'w' | 'b' {
  const value = (side: 'w' | 'b'): number => {
    const c = colorOf(side);
    const { board } = pos;
    return (
      board.pieces(c, 'pawn').size() +
      3 * board.pieces(c, 'knight').size() +
      3 * board.pieces(c, 'bishop').size() +
      5 * board.pieces(c, 'rook').size() +
      9 * board.pieces(c, 'queen').size()
    );
  };
  const strong = value('w') >= value('b') ? 'w' : 'b';
  return d.goal === 'gagner' ? strong : otherSide(strong);
}
