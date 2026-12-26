/** Répétition espacée des positions ratées. */

export interface Card {
  /** « partie:demi-coup ». */
  id: string;
  /** Prochaine révision, secondes UNIX. */
  due: number;
  /** Palier atteint dans INTERVALS ; -1 tant que la carte n'a pas été réussie. */
  step: number;
  seen: number;
  ok: number;
  last: number;
}

/** Jours avant la révision suivante. Une erreur ramène au premier palier. */
export const INTERVALS = [1, 3, 7, 14, 30, 60] as const;
/** Une position réussie jusqu'au bout de l'échelle est acquise. */
export const MASTERED = INTERVALS.length - 1;

const DAY = 86400;
/** Une révision prévue « demain » est disponible dès le début de la journée suivante, pas 24 h après. */
const startOfDay = (t: number): number => {
  const d = new Date(t * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
};

export function reviewCard(card: Card | undefined, id: string, ok: boolean, now: number): Card {
  const c = card ?? { id, due: now, step: -1, seen: 0, ok: 0, last: 0 };
  const step = ok ? Math.min(MASTERED, c.step + 1) : -1;
  const days = INTERVALS[Math.max(0, step)];
  return { id, due: startOfDay(now) + days * DAY, step, seen: c.seen + 1, ok: c.ok + (ok ? 1 : 0), last: now };
}

export const isDue = (c: Card, now: number): boolean => c.due <= now;
export const isMastered = (c: Card): boolean => c.step >= MASTERED;
