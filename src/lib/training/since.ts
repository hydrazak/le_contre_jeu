/** Ce qui a bougé depuis un programme, mesuré sur les parties jouées depuis. */
import type { Game, GameAnalysis } from '../types';
import { metricText, num, plural } from '../format';
import { byTime } from '../stats/base';
import { computeMetric, metricDef, type MetricId, type MetricValue } from '../stats/metrics';
import { filterGames } from '../stats/profile';
import type { Plan } from './plan';

type Analyses = ReadonlyMap<string, GameAnalysis>;

/** En dessous, une moyenne ne dit rien du progrès. */
export const ENOUGH = 5;

const gamesSince = (plan: Plan, games: readonly Game[]): Game[] => filterGames(games, plan.filter).filter((g) => g.t > plan.lastGame);

export const metricSince = (plan: Plan, id: MetricId, games: readonly Game[], analyses: Analyses): MetricValue =>
  computeMetric(
    gamesSince(plan, games).map((g) => ({ g, a: analyses.get(g.id) })),
    id,
  );

/** Bilan chiffré du programme précédent, sans interprétation. `null` : trop peu de parties depuis. */
export function followUp(plan: Plan, games: readonly Game[], analyses: Analyses): string | null {
  const since = gamesSince(plan, games).sort(byTime);
  if (since.length < ENOUGH) return null;
  const out: string[] = [];
  const before = filterGames(games, plan.filter).filter((g) => g.rated && g.t <= plan.lastGame).sort(byTime).at(-1);
  const last = since.filter((g) => g.rated).at(-1);
  if (plan.filter !== 'toutes' && before && last) out.push(`classement de ${num(before.me)} à ${num(last.me)}`);
  for (const { mesure } of plan.axes) {
    const from = plan.depart[mesure];
    const now = metricSince(plan, mesure, games, analyses);
    if (from === undefined || now.value === null || now.n < ENOUGH) continue;
    const def = metricDef(mesure);
    const label = def.label[0].toLowerCase() + def.label.slice(1);
    out.push(`${label} de ${metricText(mesure, from)} à ${metricText(mesure, now.value)}${def.unit === '%' ? '' : ' par partie'}`);
  }
  return out.length ? `Depuis ton programme précédent, en ${plural(since.length, 'partie')} : ${out.join(', ')}.` : null;
}
