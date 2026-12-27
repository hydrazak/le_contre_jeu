/** Le profil : ce que les parties disent du joueur, classé par ce que ça lui coûte. */
import { Chess } from 'chessops/chess';
import type { ErrorRec, Game, GameAnalysis, HangCause, Phase, Side, Theme, TimeClass } from '../types';
import { DROP } from '../types';
import { epdOf, finaleKind, legalMove, movesOf, phaseOf, posAt, replay, sideAt, type FinaleKind } from '../chess/position';
import { winPct } from '../chess/score';
import {
  byDayPart,
  byOpponent,
  byTime,
  clockStats,
  endings,
  openingStats,
  ratingSeries,
  ratingSummary,
  record,
  rhythm,
  ZEITNOT,
  type ClockStats,
  type OpeningStat,
  type RatingSummary,
  type Record3,
  type Rhythm,
} from './base';
import { inReach, levelOf, type Level } from './level';
import { METRICS, computeMetric, errorsOf, everyError, hadWinning, hasteLimit, type MetricId, type MetricValue, type Played } from './metrics';

export type ClassFilter = TimeClass | 'toutes';

/** Chantiers d'entraînement : regroupent les thèmes d'erreur qui se travaillent ensemble. */
export const AXES = ['materiel', 'tactique', 'mat', 'ouverture', 'strategie', 'finale', 'conversion', 'temps'] as const;
export type AxisId = (typeof AXES)[number];

export const AXIS_THEMES: Record<AxisId, readonly Theme[]> = {
  materiel: ['pieceEnPrise', 'pion'],
  tactique: ['fourchette', 'clouage', 'enfilade', 'decouverte', 'defenseur', 'piege', 'calcul'],
  mat: ['mat', 'couloir', 'roi'],
  ouverture: ['ouverture'],
  strategie: ['positionnel', 'echange'],
  finale: ['finale', 'promotion'],
  conversion: [],
  temps: [],
};

export const axisOf = (theme: Theme): AxisId => AXES.find((a) => AXIS_THEMES[a].includes(theme))!;

export interface ErrorRef {
  gameId: string;
  ply: number;
}

export interface ThemeStat {
  theme: Theme;
  /** Mes fautes : total, offertes à l'adversaire, occasions manquées. */
  n: number;
  subi: number;
  rate: number;
  perGame: number;
  oppPerGame: number;
  /** Points de chances de gain perdus par partie (100 = une partie entière). */
  loss: number;
  oppLoss: number;
}

export interface AxisStat {
  id: AxisId;
  /** Points de chances de gain perdus par partie, moi puis mes adversaires. */
  loss: number;
  oppLoss: number;
  /** La part de `loss` qui vient d'erreurs à la portée du joueur : la seule qu'un exercice peut rattraper. */
  near: number;
  /** Mes 30 dernières parties contre les 30 précédentes (null si trop peu de recul). */
  trend: { recent: number; previous: number; k: number } | null;
  /** Ordre de travail : coût × écart avec les adversaires × tendance. */
  priority: number;
  examples: ErrorRef[];
}

export interface OpeningDeep extends OpeningStat {
  /** Mes chances de gain moyennes à la sortie de l'ouverture (12e coup), parties analysées seulement. */
  after: number | null;
  analysed: number;
}

export interface RepeatedMistake {
  /** Coups menant à la position. */
  path: string[];
  side: Side;
  played: string;
  /** Le coup à retenir : le meilleur, ou pour un débutant un bon coup qui sort une pièce. */
  best: string;
  /** Coups aussi bons que le meilleur, à un rien près. */
  good: string[];
  n: number;
  drop: number;
  family: string;
  gameIds: string[];
  /** Points marqués dans ces parties, en %. */
  score: number;
}

export interface FinaleStat {
  kind: FinaleKind;
  n: number;
  /** Chances de gain moyennes à l'entrée de la finale, puis points réellement marqués. */
  entry: number;
  score: number;
}

export interface Pace {
  /** Part de mes coups joués très vite, puis part de mes fautes jouées très vite (en %). */
  hastyMoves: number;
  hastyErrors: number;
  /** Fautes pour 100 coups : temps confortable, puis sous 10 % du temps. */
  calmRate: number;
  zeitnotRate: number | null;
  /** Secondes moyennes par coup, puis sur les coups fautifs. */
  avgSpent: number;
  avgSpentOnErrors: number;
  errors: number;
}

/** Parties presque perdues : moins de 20 % de chances de gain, deux positions de suite. */
export interface Hopeless {
  n: number;
  resigned: number;
  /** Points marqués dans celles qui ont continué. */
  points: number;
}

export interface Profile {
  user: string;
  at: number;
  filter: ClassFilter;
  /** Classement dans la cadence étudiée, à défaut dans la plus jouée. 0 : inconnu. */
  rating: number;
  level: Level;
  /** Part du terrain perdu sur des erreurs que ce niveau peut voir venir, en %. null : pas de limite à ce niveau. */
  reach: number | null;
  games: number;
  analysed: number;
  from: number;
  to: number;
  record: Record3;
  white: Record3;
  black: Record3;
  ratings: RatingSummary[];
  metrics: Record<MetricId, MetricValue>;
  axes: AxisStat[];
  themes: ThemeStat[];
  causes: Partial<Record<HangCause, number>>;
  openings: { w: OpeningDeep[]; b: OpeningDeep[] };
  repeated: RepeatedMistake[];
  finales: FinaleStat[];
  phaseLoss: Record<Phase, { me: number; opp: number }>;
  pace: Pace | null;
  /** Erreurs d'inattention mises de côté : nombre, points perdus par partie, répartition par chantier. */
  aside: { n: number; loss: number; axes: Partial<Record<AxisId, number>> };
  hopeless: { me: Hopeless; opp: Hopeless };
  ends: ReturnType<typeof endings>;
  rhythm: Rhythm;
  clock: ClockStats | null;
  dayParts: { label: string; rec: Record3 }[];
  opponents: ReturnType<typeof byOpponent>;
}

const serious = (e: ErrorRec): boolean => e.drop >= DROP.erreur;
/** Erreur commise dans une position gagnante. */
const threwAway = (e: ErrorRec): boolean => serious(e) && winPct(e.before) >= 80;
const myWin = (g: Game, cp: number): number => (g.side === 'w' ? winPct(cp) : 100 - winPct(cp));
const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

type Deep = { g: Game; a: GameAnalysis };

/** Cadence la plus jouée récemment : c'est elle qu'on montre d'abord. */
export function mainClass(games: readonly Game[]): ClassFilter {
  if (!games.length) return 'toutes';
  const last = games.reduce((a, g) => Math.max(a, g.t), 0);
  const count = new Map<TimeClass, number>();
  for (const g of games) if (g.t > last - 120 * 86400) count.set(g.cls, (count.get(g.cls) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0][0];
}

export const filterGames = (games: readonly Game[], filter: ClassFilter): Game[] =>
  filter === 'toutes' ? [...games] : games.filter((g) => g.cls === filter);

function themeStats(deep: readonly Deep[]): ThemeStat[] {
  const map = new Map<Theme, ThemeStat>();
  const n = deep.length;
  const get = (theme: Theme): ThemeStat => {
    let s = map.get(theme);
    if (!s) map.set(theme, (s = { theme, n: 0, subi: 0, rate: 0, perGame: 0, oppPerGame: 0, loss: 0, oppLoss: 0 }));
    return s;
  };
  for (const { g, a } of deep) {
    for (const e of a.errs) {
      if (!serious(e)) continue;
      const s = get(e.theme);
      if (e.side === g.side) {
        s.n++;
        if (e.way === 'subi') s.subi++;
        else if (e.way === 'rate') s.rate++;
        s.perGame += 1 / n;
        s.loss += e.drop / n;
      } else {
        s.oppPerGame += 1 / n;
        s.oppLoss += e.drop / n;
      }
    }
  }
  return [...map.values()].sort((a, b) => b.loss - a.loss);
}

/** Perte d'une partie sur un chantier, en points de chances de gain. */
function axisLoss(axis: AxisId, { g, a }: Deep, who: 0 | 1): number {
  if (axis === 'conversion') {
    // Écart entre une position gagnante et le résultat obtenu.
    if (!hadWinning(g, a, who)) return 0;
    // La victoire n'a filé que par inattention : il n'y a rien à travailler ici.
    if (who === 0 && a.aside?.some(threwAway) && !errorsOf(g, a, 0).some(threwAway)) return 0;
    const score = who === 0 ? g.score : 1 - g.score;
    return Math.max(0, 90 - 100 * score);
  }
  if (axis === 'temps') {
    const lost = g.end === 'temps' && (who === 0 ? g.score === 0 : g.score === 1);
    if (!lost) return 0;
    const mine = myWin(g, a.ev[a.ev.length - 1]);
    return who === 0 ? mine : 100 - mine;
  }
  return errorsOf(g, a, who)
    .filter((e) => serious(e) && AXIS_THEMES[axis].includes(e.theme))
    .reduce((s, e) => s + e.drop, 0);
}

/** Positions les plus parlantes : coûteuses, récentes, et pas déjà jouées d'avance. */
function pickExamples(deep: readonly Deep[], keep: (e: ErrorRec, d: Deep) => boolean, max: number): ErrorRef[] {
  const last = deep.length ? deep[deep.length - 1].g.t : 0;
  const all: { ref: ErrorRef; w: number }[] = [];
  for (const d of deep) {
    const age = (last - d.g.t) / 86400;
    const fresh = 0.5 + 0.5 * Math.exp(-age / 45);
    for (const e of errorsOf(d.g, d.a, 0)) {
      if (!keep(e, d)) continue;
      const open = winPct(e.before) >= 25 ? 1 : 0.5;
      all.push({ ref: { gameId: d.g.id, ply: e.ply }, w: e.drop * fresh * open });
    }
  }
  // Une seule position par partie, pour varier.
  const seen = new Set<string>();
  return all
    .sort((x, y) => y.w - x.w)
    .filter((x) => !seen.has(x.ref.gameId) && seen.add(x.ref.gameId))
    .slice(0, max)
    .map((x) => x.ref);
}

/** Ce que coûtent, sur un chantier, les erreurs que le joueur peut voir venir. */
const nearLoss = (axis: AxisId, { g, a }: Deep, level: Level): number =>
  errorsOf(g, a, 0)
    .filter((e) => serious(e) && AXIS_THEMES[axis].includes(e.theme) && inReach(level, g, e))
    .reduce((s, e) => s + e.drop, 0);

function axisStats(deep: readonly Deep[], level: Level): AxisStat[] {
  if (!deep.length) return [];
  const mean = (axis: AxisId, rows: readonly Deep[], who: 0 | 1): number =>
    rows.reduce((s, d) => s + axisLoss(axis, d, who), 0) / rows.length;
  const k = Math.min(30, Math.floor(deep.length / 2));
  return AXES.map((id) => {
    const loss = mean(id, deep, 0);
    const oppLoss = mean(id, deep, 1);
    const near =
      level === 'avance' || !AXIS_THEMES[id].length ? loss : deep.reduce((s, d) => s + nearLoss(id, d, level), 0) / deep.length;
    const trend = k >= 8 ? { recent: mean(id, deep.slice(-k), 0), previous: mean(id, deep.slice(-2 * k, -k), 0), k } : null;
    // Un écart avec les adversaires ne pèse que s'il y a assez de parties pour y croire.
    const ratio = clamp((loss + 2) / (oppLoss + 2), 0.6, 1.8);
    const slope = trend ? clamp((trend.recent + 3) / (trend.previous + 3), 0.8, 1.25) : 1;
    // « Convertir » et « temps » recoupent les autres chantiers : on évite de compter deux fois.
    const overlap = id === 'conversion' ? 0.6 : 1;
    const kind = (e: ErrorRec, d: Deep): boolean =>
      id === 'conversion'
        ? threwAway(e) && d.g.score < 1
        : id === 'temps'
          ? serious(e) && d.g.base > 0 && e.left !== null && e.left < d.g.base * ZEITNOT
          : serious(e) && AXIS_THEMES[id].includes(e.theme);
    const examples = pickExamples(deep, (e, d) => kind(e, d) && inReach(level, d.g, e), 6);
    return { id, loss, oppLoss, near, trend, priority: near * ratio * slope * overlap, examples };
  }).sort((a, b) => b.priority - a.priority);
}

function reachShare(deep: readonly Deep[], level: Level): number | null {
  if (level === 'avance') return null;
  let near = 0;
  let all = 0;
  for (const { g, a } of deep) {
    for (const e of errorsOf(g, a, 0)) {
      if (!serious(e)) continue;
      all += e.drop;
      if (inReach(level, g, e)) near += e.drop;
    }
  }
  return all ? (100 * near) / all : null;
}

function asideStats(deep: readonly Deep[]): Profile['aside'] {
  const out: Profile['aside'] = { n: 0, loss: 0, axes: {} };
  for (const { a } of deep) {
    for (const e of a.aside ?? []) {
      if (!serious(e)) continue;
      const axis = axisOf(e.theme);
      out.n++;
      out.loss += e.drop / deep.length;
      out.axes[axis] = (out.axes[axis] ?? 0) + 1;
    }
  }
  return out;
}

/** Que deviennent les parties presque perdues ? Moi, puis mes adversaires. */
function hopelessStats(deep: readonly Deep[]): Profile['hopeless'] {
  const of = (who: 0 | 1): Hopeless => {
    const out: Hopeless = { n: 0, resigned: 0, points: 0 };
    for (const { g, a } of deep) {
      if (!hadWinning(g, a, who ? 0 : 1)) continue;
      const score = who ? 1 - g.score : g.score;
      out.n++;
      if (g.end === 'abandon' && score === 0) out.resigned++;
      else out.points += score;
    }
    return out;
  };
  return { me: of(0), opp: of(1) };
}

const OPENING_EXIT = 24;

function withDepth(stats: OpeningStat[], analyses: ReadonlyMap<string, GameAnalysis>): OpeningDeep[] {
  return stats.map((s) => {
    const exits: number[] = [];
    for (const g of s.games) {
      const a = analyses.get(g.id);
      if (a) exits.push(myWin(g, a.ev[Math.min(OPENING_EXIT, a.ev.length - 1)]));
    }
    return { ...s, after: exits.length >= 3 ? exits.reduce((x, y) => x + y, 0) / exits.length : null, analysed: exits.length };
  });
}

type Slip = { ply: number; drop: number; key: string };
const slips = new WeakMap<GameAnalysis, Slip[]>();

/** Mauvais coups du joueur dans les dix premiers coups, repérés par position. Une analyse ne change plus : calcul unique. */
function openingSlips(g: Game, a: GameAnalysis): Slip[] {
  let list = slips.get(a);
  if (!list) {
    list = [];
    const moves = movesOf(g.moves);
    const pos = Chess.default();
    for (let k = 0; k < Math.min(moves.length, 20); k++) {
      const uci = moves[k];
      if (sideAt(k) === g.side && a.best[k] && a.best[k] !== uci && !a.aside?.some((e) => e.ply === k)) {
        const drop = myWin(g, a.ev[k]) - myWin(g, a.ev[k + 1]);
        if (drop >= 6) list.push({ ply: k, drop, key: `${epdOf(pos)}|${uci}` });
      }
      replay(pos, uci);
    }
    slips.set(a, list);
  }
  return list;
}

/** Coup d'ouverture facile à comprendre : roque, cavalier ou fou qui quitte sa case de départ, puis pion central. */
function natural(pos: Chess, uci: string): number {
  const move = legalMove(pos, uci);
  const role = move && pos.board.get(move.from)?.role;
  if (!move || !role) return 0;
  // Un roque se lit « le roi prend sa tour ».
  if (role === 'king') return pos.board[pos.turn].has(move.to) ? 2 : 0;
  const rank = pos.turn === 'white' ? 0 : 7;
  if (role === 'knight' || role === 'bishop') return move.from >> 3 === rank ? 2 : 0;
  return role === 'pawn' && [3, 4].includes(move.from & 7) ? 1 : 0;
}

/** Mauvais coups rejoués dans la même position d'ouverture. */
export function repeatedMistakes(deep: readonly Deep[], families: (g: Game) => string, level: Level): RepeatedMistake[] {
  const map = new Map<string, RepeatedMistake & { sum: number; points: number }>();
  for (const { g, a } of deep) {
    for (const { ply, drop, key } of openingSlips(g, a)) {
      const m = map.get(key);
      const good = a.errs.find((e) => e.ply === ply)?.good ?? [];
      if (m) {
        m.good.push(...good);
        m.n++;
        m.sum += drop;
        m.points += g.score;
        m.gameIds.push(g.id);
        continue;
      }
      const moves = movesOf(g.moves);
      map.set(key, {
        path: moves.slice(0, ply),
        side: g.side,
        played: moves[ply],
        best: a.best[ply],
        good: [a.best[ply], ...good],
        n: 1,
        drop: 0,
        family: families(g),
        gameIds: [g.id],
        score: 0,
        sum: drop,
        points: g.score,
      });
    }
  }
  return [...map.values()]
    .filter((m) => m.n >= 2)
    .map(({ sum, points, ...m }) => {
      const good = [...new Set(m.good)];
      const pos = posAt(m.path.join(' '), m.path.length);
      const best = level === 'debutant' ? good.reduce((x, y) => (natural(pos, y) > natural(pos, x) ? y : x)) : m.best;
      return { ...m, good, best, drop: sum / m.n, score: (100 * points) / m.n };
    })
    .sort((a, b) => b.n * b.drop - a.n * a.drop)
    .slice(0, 12);
}

type FinaleEntry = { ply: number; kind: FinaleKind };
const entries = new WeakMap<Game, FinaleEntry | 'aucune'>();

/** Entrée en finale. Elle ne change jamais : on ne rejoue la partie qu'une fois. */
function finaleEntry(g: Game): FinaleEntry | 'aucune' {
  let entry = entries.get(g);
  if (!entry) {
    entry = 'aucune';
    const pos = Chess.default();
    const moves = movesOf(g.moves);
    for (let k = 0; k < moves.length; k++) {
      if (phaseOf(pos, k) === 'finale') {
        // Moins de 6 demi-coups de finale : la partie était déjà finie.
        if (moves.length - k >= 6) entry = { ply: k, kind: finaleKind(pos.board) };
        break;
      }
      replay(pos, moves[k]);
    }
    entries.set(g, entry);
  }
  return entry;
}

function finaleStats(deep: readonly Deep[]): FinaleStat[] {
  const map = new Map<FinaleKind, { n: number; entry: number; score: number }>();
  for (const { g, a } of deep) {
    const e = finaleEntry(g);
    if (e === 'aucune') continue;
    const s = map.get(e.kind) ?? { n: 0, entry: 0, score: 0 };
    s.n++;
    s.entry += myWin(g, a.ev[e.ply]);
    s.score += 100 * g.score;
    map.set(e.kind, s);
  }
  return [...map]
    .map(([kind, s]) => ({ kind, n: s.n, entry: s.entry / s.n, score: s.score / s.n }))
    .sort((a, b) => b.n - a.n);
}

function paceStats(deep: readonly Deep[]): Pace | null {
  let moves = 0;
  let hasty = 0;
  let spent = 0;
  let errs = 0;
  let hastyErrs = 0;
  let errSpent = 0;
  let tight = 0;
  let tightErrs = 0;
  for (const { g, a } of deep) {
    if (!g.clk || !g.base) continue;
    const wrong = new Set(everyError(g, a, 0).filter(serious).map((e) => e.ply));
    // Les 8 premiers coups sont de la théorie : les jouer vite est normal.
    for (let k = 16 + (g.side === 'w' ? 0 : 1); k < g.clk.length; k += 2) {
      const s = Math.max(0, (g.clk[k - 2] + g.inc * 10 - g.clk[k]) / 10);
      const left = g.clk[k] / 10;
      const err = wrong.has(k);
      const fast = s < hasteLimit(g) && left > g.base / 4;
      const low = left < g.base * ZEITNOT;
      moves++;
      spent += s;
      if (fast) hasty++;
      if (low) tight++;
      if (!err) continue;
      errs++;
      errSpent += s;
      if (fast) hastyErrs++;
      if (low) tightErrs++;
    }
  }
  if (errs < 10) return null;
  return {
    hastyMoves: (100 * hasty) / moves,
    hastyErrors: (100 * hastyErrs) / errs,
    calmRate: moves > tight ? (100 * (errs - tightErrs)) / (moves - tight) : 0,
    zeitnotRate: tight >= 40 ? (100 * tightErrs) / tight : null,
    avgSpent: spent / moves,
    avgSpentOnErrors: errSpent / errs,
    errors: errs,
  };
}

export function buildProfile(
  user: string,
  allGames: readonly Game[],
  analyses: ReadonlyMap<string, GameAnalysis>,
  filter: ClassFilter,
  now = Math.floor(Date.now() / 1000),
  /** Première partie étudiée. Le classement et le niveau, eux, suivent tout l'historique. */
  since = 0,
): Profile {
  const games = filterGames(allGames, filter)
    .filter((g) => g.t >= since)
    .sort(byTime);
  const played: Played[] = games.map((g) => ({ g, a: analyses.get(g.id) }));
  const deep = played.filter((p): p is Deep => p.a !== undefined);
  const ratings = (['rapid', 'blitz', 'bullet', 'daily'] as const)
    .map((c) => ratingSummary(ratingSeries(allGames, c), c, now))
    .filter((r): r is RatingSummary => r !== null)
    .sort((a, b) => b.games - a.games);
  const rating = (ratings.find((r) => r.cls === filter) ?? ratings[0])?.current ?? 0;
  const level = levelOf(rating);
  const phaseLoss = {} as Profile['phaseLoss'];
  for (const phase of ['ouverture', 'milieu', 'finale'] as const) {
    const total = (who: 0 | 1) =>
      deep.length
        ? deep.reduce(
            (s, { g, a }) => s + errorsOf(g, a, who).filter((e) => serious(e) && e.phase === phase).reduce((x, e) => x + e.drop, 0),
            0,
          ) / deep.length
        : 0;
    phaseLoss[phase] = { me: total(0), opp: total(1) };
  }
  const causes: Profile['causes'] = {};
  for (const { g, a } of deep) {
    for (const e of errorsOf(g, a, 0)) {
      if (serious(e) && e.cause && e.theme === 'pieceEnPrise') causes[e.cause] = (causes[e.cause] ?? 0) + 1;
    }
  }
  const white = openingStats(games, 'w');
  const black = openingStats(games, 'b');
  const familyOf = new Map<string, string>();
  for (const s of [...white, ...black]) for (const g of s.games) familyOf.set(g.id, s.family);

  return {
    user,
    at: now,
    filter,
    rating,
    level,
    reach: reachShare(deep, level),
    games: games.length,
    analysed: deep.length,
    from: games[0]?.t ?? 0,
    to: games[games.length - 1]?.t ?? 0,
    record: record(games),
    white: record(games.filter((g) => g.side === 'w')),
    black: record(games.filter((g) => g.side === 'b')),
    ratings,
    metrics: Object.fromEntries(METRICS.map((m) => [m.id, computeMetric(played, m.id)])) as Profile['metrics'],
    axes: axisStats(deep, level),
    themes: themeStats(deep),
    causes,
    openings: { w: withDepth(white, analyses), b: withDepth(black, analyses) },
    repeated: repeatedMistakes(deep, (g) => familyOf.get(g.id) ?? '', level),
    finales: finaleStats(deep),
    phaseLoss,
    pace: paceStats(deep),
    aside: asideStats(deep),
    hopeless: hopelessStats(deep),
    ends: endings(games),
    rhythm: rhythm(games),
    clock: clockStats(games),
    dayParts: byDayPart(games),
    opponents: byOpponent(games),
  };
}
