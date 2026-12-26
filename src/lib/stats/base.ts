/** Statistiques sur TOUTES les parties importées, sans moteur. */
import type { EndKind, Game, Side, TimeClass } from '../types';
import { NO_OPENING, openingFamily } from '../chesscom/openings';

export interface Record3 {
  n: number;
  w: number;
  d: number;
  l: number;
  /** Points marqués, en % (victoire 100, nulle 50). */
  score: number;
  /** Points attendus d'après l'écart de classement, en %. */
  expected: number;
}

/** Points attendus (0 à 1) selon la formule Elo. */
export const eloExpected = (me: number, opp: number): number => 1 / (1 + 10 ** ((opp - me) / 400));

export function record(games: readonly Game[]): Record3 {
  let w = 0;
  let d = 0;
  let e = 0;
  for (const g of games) {
    if (g.score === 1) w++;
    else if (g.score === 0.5) d++;
    e += g.me && g.opp ? eloExpected(g.me, g.opp) : 0.5;
  }
  const n = games.length;
  return {
    n,
    w,
    d,
    l: n - w - d,
    score: n ? (100 * (w + d / 2)) / n : 0,
    expected: n ? (100 * e) / n : 0,
  };
}

export const byTime = (a: Game, b: Game): number => a.t - b.t;

export interface RatingPoint {
  t: number;
  r: number;
}

/** Classement après chaque partie classée d'une cadence, du plus ancien au plus récent. */
export const ratingSeries = (games: readonly Game[], cls: TimeClass): RatingPoint[] =>
  games
    .filter((g) => g.cls === cls && g.rated && g.me > 0)
    .sort(byTime)
    .map((g) => ({ t: g.t, r: g.me }));

export interface RatingSummary {
  cls: TimeClass;
  games: number;
  current: number;
  best: number;
  bestAt: number;
  /** Variation sur les 30 et 90 derniers jours (null si trop peu de recul). */
  d30: number | null;
  d90: number | null;
}

export function ratingSummary(series: readonly RatingPoint[], cls: TimeClass, now: number): RatingSummary | null {
  if (!series.length) return null;
  const last = series[series.length - 1];
  const best = series.reduce((a, p) => (p.r > a.r ? p : a));
  const since = (days: number): number | null => {
    const limit = now - days * 86400;
    if (last.t < limit) return null;
    let ref: RatingPoint | null = null;
    for (const p of series) if (p.t <= limit) ref = p;
    return ref ? last.r - ref.r : null;
  };
  return { cls, games: series.length, current: last.r, best: best.r, bestAt: best.t, d30: since(30), d90: since(90) };
}

export interface OpeningStat {
  family: string;
  side: Side;
  rec: Record3;
  /** Points gagnés ou perdus par rapport à l'attendu, ramenés à prudence quand il y a peu de parties. */
  gap: number;
  games: Game[];
}

export function openingStats(games: readonly Game[], side: Side): OpeningStat[] {
  const map = new Map<string, Game[]>();
  for (const g of games) {
    if (g.side !== side) continue;
    const f = openingFamily(g.opening);
    const list = map.get(f);
    if (list) list.push(g);
    else map.set(f, [g]);
  }
  return [...map]
    .map(([family, gs]) => {
      const rec = record(gs);
      // Écart rétréci : 5 parties ne prouvent presque rien, 40 beaucoup.
      const gap = ((rec.score - rec.expected) * gs.length) / (gs.length + 12);
      return { family, side, rec, gap, games: gs };
    })
    .sort((a, b) => b.rec.n - a.rec.n || (a.family === NO_OPENING ? 1 : 0));
}

export type EndCount = Partial<Record<EndKind, number>>;

export function endings(games: readonly Game[]): { wins: EndCount; losses: EndCount; draws: EndCount } {
  const out = { wins: {} as EndCount, losses: {} as EndCount, draws: {} as EndCount };
  for (const g of games) {
    const o = g.score === 1 ? out.wins : g.score === 0 ? out.losses : out.draws;
    o[g.end] = (o[g.end] ?? 0) + 1;
  }
  return out;
}

const SESSION_GAP = 3600;

export interface Rhythm {
  /** Parties jouées moins d'une heure après une défaite. */
  afterLoss: Record3;
  afterWin: Record3;
  /** Après au moins deux défaites d'affilée dans la même séance. */
  afterTwoLosses: Record3;
  /** Rang de la partie dans la séance : 1 à 3, 4 à 6, 7 et plus. */
  early: Record3;
  middle: Record3;
  late: Record3;
}

export function rhythm(games: readonly Game[]): Rhythm {
  const sorted = [...games].filter((g) => g.cls !== 'daily').sort(byTime);
  const afterLoss: Game[] = [];
  const afterWin: Game[] = [];
  const afterTwo: Game[] = [];
  const rank: [Game[], Game[], Game[]] = [[], [], []];
  let losses = 0;
  let nth = 0;
  sorted.forEach((g, i) => {
    const prev = sorted[i - 1];
    if (!prev || g.t - prev.t > SESSION_GAP) {
      losses = 0;
      nth = 0;
    } else {
      if (prev.score === 0) afterLoss.push(g);
      else if (prev.score === 1) afterWin.push(g);
      if (losses >= 2) afterTwo.push(g);
    }
    nth++;
    rank[nth <= 3 ? 0 : nth <= 6 ? 1 : 2].push(g);
    losses = g.score === 0 ? losses + 1 : 0;
  });
  return {
    afterLoss: record(afterLoss),
    afterWin: record(afterWin),
    afterTwoLosses: record(afterTwo),
    early: record(rank[0]),
    middle: record(rank[1]),
    late: record(rank[2]),
  };
}

export const DAY_PARTS = [
  { label: 'Nuit', from: 0, to: 6 },
  { label: 'Matin', from: 6, to: 12 },
  { label: 'Après-midi', from: 12, to: 18 },
  { label: 'Soir', from: 18, to: 24 },
] as const;

/** Résultats par moment de la journée, à l'heure de l'appareil. */
export const byDayPart = (games: readonly Game[]): { label: string; rec: Record3 }[] =>
  DAY_PARTS.map(({ label, from, to }) => ({
    label,
    rec: record(
      games.filter((g) => {
        const h = new Date(g.t * 1000).getHours();
        return g.cls !== 'daily' && h >= from && h < to;
      }),
    ),
  }));

/** Résultats selon la force de l'adversaire. */
export const byOpponent = (games: readonly Game[]): { stronger: Record3; similar: Record3; weaker: Record3 } => {
  const known = games.filter((g) => g.me && g.opp);
  return {
    stronger: record(known.filter((g) => g.opp - g.me > 50)),
    similar: record(known.filter((g) => Math.abs(g.opp - g.me) <= 50)),
    weaker: record(known.filter((g) => g.me - g.opp > 50)),
  };
};

export interface ClockStats {
  games: number;
  /** Temps restant moyen (en % du temps de départ) après 10, 20 et 30 coups : [moi, adversaire]. */
  left: { move: number; me: number; opp: number; n: number }[];
  /** Parties où je passe sous 10 % de mon temps, et leur score. */
  zeitnot: Record3;
  calm: Record3;
  /** Secondes par coup dans les 10 premiers coups, puis des coups 11 à 25 : [moi, adversaire]. */
  perMove: { opening: [number, number]; middle: [number, number] };
}

export const ZEITNOT = 0.1;

/** Mon horloge est-elle passée sous 10 % du temps de départ pendant la partie ? */
export function wasInZeitnot(g: Game): boolean {
  if (!g.clk || !g.base) return false;
  const limit = g.base * 10 * ZEITNOT;
  for (let k = g.side === 'w' ? 0 : 1; k < g.clk.length; k += 2) if (g.clk[k] < limit) return true;
  return false;
}

export function clockStats(games: readonly Game[]): ClockStats | null {
  const timed = games.filter((g) => g.clk && g.base > 0);
  if (timed.length < 5) return null;
  const mine = (g: Game, move: number, me: boolean): number | undefined => {
    const k = 2 * (move - 1) + ((g.side === 'w') === me ? 0 : 1);
    return g.clk![k];
  };
  const left = [10, 20, 30].map((move) => {
    const both = timed.filter((g) => mine(g, move, true) !== undefined && mine(g, move, false) !== undefined);
    const avg = (me: boolean) =>
      both.length ? (100 * both.reduce((a, g) => a + mine(g, move, me)! / (g.base * 10), 0)) / both.length : 0;
    return { move, me: avg(true), opp: avg(false), n: both.length };
  });
  const pace = (from: number, to: number, me: boolean): number => {
    let total = 0;
    let n = 0;
    for (const g of timed) {
      const a = from === 0 ? g.base * 10 : mine(g, from, me);
      const b = mine(g, to, me);
      if (a === undefined || b === undefined) continue;
      total += Math.max(0, a - b) / 10 / (to - from) + g.inc;
      n++;
    }
    return n ? total / n : 0;
  };
  const tight = timed.filter(wasInZeitnot);
  return {
    games: timed.length,
    left: left.filter((l) => l.n >= 5),
    zeitnot: record(tight),
    calm: record(timed.filter((g) => !tight.includes(g))),
    perMove: { opening: [pace(0, 10, true), pace(0, 10, false)], middle: [pace(10, 25, true), pace(10, 25, false)] },
  };
}
