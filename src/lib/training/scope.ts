/** Sur quelles parties porte un nouveau diagnostic : celles que le précédent n'a pas vues, ou les dernières s'il y en a trop peu. */
import { worthAnalysing } from '../analysis/analyse';
import { num } from '../format';
import type { Game } from '../types';
import type { ClassFilter } from '../stats/profile';
import type { Plan } from './plan';

/** En dessous, les nouvelles parties ne suffisent pas : on complète avec les précédentes. */
export const RECENT = 15;

export interface Scope {
  kind: 'nouvelles' | 'dernieres';
  /** Date de la plus ancienne partie étudiée. */
  from: number;
  /** Parties étudiées. */
  n: number;
  /** Dont celles jouées depuis le programme précédent. */
  fresh: number;
}

/** « tes 15 dernières parties », « tes 22 nouvelles parties ». */
export const scopeText = (s: Scope): string => `tes ${num(s.n)} ${s.kind === 'nouvelles' ? 'nouvelles' : 'dernières'} parties`;

export interface Followed {
  plan: Plan;
  done: Readonly<Record<number, unknown>>;
}

const count = ({ done }: Followed): number => Object.keys(done).length;

/** `games` : parties de la cadence étudiée. `null` : on les étudie toutes. */
export function scopeSince(games: readonly Game[], lastGame: number): Scope | null {
  const list = games.filter(worthAnalysing).sort((a, b) => a.t - b.t);
  const fresh = list.filter((g) => g.t > lastGame).length;
  const first = list.length - Math.max(RECENT, fresh);
  if (first <= 0) return null;
  const from = list[first].t;
  return { kind: fresh >= RECENT ? 'nouvelles' : 'dernieres', from, n: list.filter((g) => g.t >= from).length, fresh };
}

/** Du plus récent au plus ancien, les programmes de cette cadence dont le joueur a fait au moins une séance. */
export const followed = <T extends Followed>(current: T | null, history: readonly T[], filter: ClassFilter): T[] =>
  [...history, ...(current ? [current] : [])].reverse().filter((x) => x.plan.filter === filter && count(x) > 0);

/**
 * Programme dont le prochain prend la suite : le dernier terminé, ou commencé s'il vient de la même source. Un premier
 * diagnostic de Claude au milieu d'un programme automatique étudie donc tout : Claude n'a encore rien lu.
 */
export const predecessor = (list: readonly Followed[], source: Plan['source']): Plan | null =>
  list.find((x) => count(x) >= x.plan.seances.length || x.plan.source === source)?.plan ?? null;
