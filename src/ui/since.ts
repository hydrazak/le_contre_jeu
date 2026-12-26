/** Indicateurs mesurés depuis le début d'un programme. */
import type { Game, GameAnalysis } from '../lib/types';
import { computeMetric, type MetricId, type MetricValue } from '../lib/stats/metrics';
import { filterGames } from '../lib/stats/profile';
import type { Plan } from '../lib/training/plan';

export function metricSince(plan: Plan, id: MetricId, games: readonly Game[], analyses: ReadonlyMap<string, GameAnalysis>): MetricValue {
  const rows = filterGames(games, plan.filter)
    .filter((g) => g.t > plan.lastGame)
    .map((g) => ({ g, a: analyses.get(g.id) }));
  return computeMetric(rows, id);
}
