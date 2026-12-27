/** Structure d'un programme : la même, qu'il vienne de Claude ou des règles intégrées. */
import type { Theme } from '../types';
import type { AxisId, ClassFilter } from '../stats/profile';
import type { MetricId } from '../stats/metrics';
import type { Scope } from './scope';

export const BLOCK_TYPES = ['revision', 'puzzles', 'gaffe', 'ouverture', 'finale', 'conversion', 'partie'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export interface PlanBlock {
  type: BlockType;
  /** Motif à travailler (exercices et révisions) ; null = au choix de l'app. */
  theme: Theme | null;
  minutes: number;
  consigne: string;
}

export interface PlanSession {
  titre: string;
  blocs: PlanBlock[];
}

export interface PlanAxis {
  axe: AxisId;
  /** Motif dominant à l'intérieur du chantier. */
  focus: Theme | null;
  titre: string;
  /** Ce que montrent les parties. */
  constat: string;
  /** Pourquoi ça arrive. */
  mecanisme: string;
  /** Quoi faire concrètement. */
  methode: string;
  mesure: MetricId;
  cible: number;
  /** Positions citées, « partie:demi-coup ». */
  exemples: string[];
}

export interface Plan {
  id: string;
  at: number;
  source: 'claude' | 'regles';
  model: string | null;
  filter: ClassFilter;
  /** Parties étudiées. Absent : tout l'historique de la cadence. */
  scope?: Scope;
  games: number;
  analysed: number;
  /** Date de la partie la plus récente prise en compte. */
  lastGame: number;
  /** Erreurs d'inattention mises de côté au moment du diagnostic. */
  aside?: number;
  titre: string;
  resume: string;
  forces: string[];
  axes: PlanAxis[];
  seances: PlanSession[];
  regle: string;
  /** Bilan du programme précédent, s'il y en a eu un. */
  suivi: string | null;
  /** Valeurs de départ des indicateurs visés, pour mesurer le chemin parcouru. */
  depart: Partial<Record<MetricId, number>>;
}

export const refId = (r: { gameId: string; ply: number }): string => `${r.gameId}:${r.ply}`;
export function parseRef(id: string): { gameId: string; ply: number } {
  const i = id.lastIndexOf(':');
  return { gameId: id.slice(0, i), ply: Number(id.slice(i + 1)) };
}

/** Un nouveau diagnostic vaut le coup après une semaine, une vingtaine de parties, ou un tri qui change la donne. */
export function planIsStale(plan: Plan, newGames: number, done: number, now: number, aside = 0): boolean {
  return newGames >= 20 || done >= plan.seances.length || (now - plan.at > 7 * 86400 && newGames >= 5) || Math.abs(aside - (plan.aside ?? 0)) >= 12;
}
