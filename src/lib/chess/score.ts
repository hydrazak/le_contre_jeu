/** Évaluations : centipions, mats encodés, chances de gain et précision (formules publiques de Lichess). */

/** Les mats sont stockés dans la même échelle : ±(30000 − nombre de coups). */
const MATE = 30000;
const MATE_ZONE = 20000;

export const mateScore = (n: number): number => (n > 0 ? MATE - n : -MATE - n);
/** Position où le camp au trait est déjà mat. */
export const MATED = -MATE;

export const isMate = (s: number): boolean => Math.abs(s) > MATE_ZONE;
/** Nombre de coups avant le mat (positif : je mate), ou null. */
export const mateIn = (s: number): number | null => (isMate(s) ? (s > 0 ? MATE - s : -(MATE + s)) : null);

/** Chances de gain (0 à 100) pour le camp dont `cp` est le point de vue. */
export function winPct(cp: number): number {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

/** Précision d'un coup d'après les chances de gain avant et après. */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  return Math.max(0, Math.min(100, raw + 1));
}

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

function stddev(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
}

export interface MoveQuality {
  accuracy: number;
  /** Poids du coup : plus la position est instable, plus il compte. */
  weight: number;
}

/** Qualité de chaque demi-coup. `wins` : chances des blancs dans chaque position. */
export function moveQualities(wins: readonly number[]): MoveQuality[] {
  const n = wins.length - 1;
  if (n < 1) return [];
  const size = Math.max(2, Math.min(8, Math.floor(n / 10)));
  return Array.from({ length: n }, (_, i) => {
    const start = Math.max(0, Math.min(i + 2 - size, wins.length - size));
    const weight = Math.max(0.5, Math.min(12, stddev(wins.slice(start, start + size))));
    const white = i % 2 === 0;
    const before = white ? wins[i] : 100 - wins[i];
    const after = white ? wins[i + 1] : 100 - wins[i + 1];
    return { accuracy: moveAccuracy(before, after), weight };
  });
}

/** Précision d'un ensemble de coups : moyenne pondérée et moyenne harmonique, moyennées. */
export function accuracyOf(moves: readonly MoveQuality[]): number | null {
  if (!moves.length) return null;
  const total = moves.reduce((a, m) => a + m.weight, 0);
  const weighted = moves.reduce((a, m) => a + m.accuracy * m.weight, 0) / total;
  const harmonic = moves.length / moves.reduce((a, m) => a + 1 / Math.max(1, m.accuracy), 0);
  return (weighted + harmonic) / 2;
}

/** « +1,4 », « −0,3 », « Mat en 3 ». */
export function formatScore(s: number): string {
  const m = mateIn(s);
  if (m !== null) return m === 0 ? 'Mat' : `${m > 0 ? '' : '−'}M${Math.abs(m)}`;
  const v = s / 100;
  const txt = Math.abs(v).toFixed(1).replace('.', ',');
  return v > 0.049 ? `+${txt}` : v < -0.049 ? `−${txt}` : '0,0';
}
