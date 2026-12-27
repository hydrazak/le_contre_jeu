/** Programme construit par règles, sans Claude : mêmes données, conseils de la bibliothèque intégrée. */
import { metricDef, type MetricId } from '../stats/metrics';
import type { AxisId, AxisStat, Profile } from '../stats/profile';
import { metricText, num, plural } from '../format';
import { AXIS_LABEL } from './labels';
import { GUIDE, guideFor, type AxisGuide } from './library';
import { axisFacts, colourGap, focusOf, strengths } from './evidence';
import { refId, type BlockType, type Plan, type PlanAxis, type PlanBlock, type PlanSession } from './plan';
import { scopeText, type Scope } from './scope';

/** Objectif atteignable en une semaine ou deux : une partie du chemin, pas la perfection. */
export function targetFor(p: Profile, id: MetricId): number {
  const m = p.metrics[id];
  const def = metricDef(id);
  const v = m.value ?? 0;
  if (def.better === 'bas') {
    const target = Math.max(0, m.ref !== null && m.ref < v ? v - Math.max((v - m.ref) / 2, v * 0.15) : v * 0.8);
    // « 0,2 → 0,2 » : un petit taux arrondi doit bouger à l'écran.
    return metricText(id, target) === metricText(id, v) ? v / 2 : target;
  }
  const step = m.ref !== null && m.ref > v ? Math.max((m.ref - v) / 2, 2) : 3;
  return Math.min(id === 'conversion' ? 95 : 97, v + step);
}

/** Indicateurs de repli, du plus parlant au plus général. */
const FALLBACK: readonly MetricId[] = ['fautes', 'precision', 'gaffes', 'score'];

/** Un indicateur inconnu ou déjà au mieux ne peut pas servir d'objectif : on en prend un autre qui peut encore bouger. */
export function measureFor(p: Profile, wanted: MetricId, used: readonly MetricId[] = []): MetricId {
  const open = (id: MetricId): boolean => {
    const v = p.metrics[id].value;
    return v !== null && !used.includes(id) && (metricDef(id).better === 'bas' ? v >= 0.05 : v < 95);
  };
  return [wanted, ...FALLBACK].find(open) ?? wanted;
}

const MIN_LOSS = 1.2;

export const planAxes = (p: Profile, max = 3): AxisStat[] => {
  const worth = p.axes.filter((a) => a.near >= MIN_LOSS);
  return (worth.length ? worth : p.axes).slice(0, max);
};

function axisPlan(p: Profile, a: AxisStat, used: readonly MetricId[]): PlanAxis {
  const g = guideFor(p.level)[a.id];
  const mesure = measureFor(p, g.mesure, used);
  return {
    axe: a.id,
    focus: focusOf(p, a.id),
    titre: g.titre,
    constat: axisFacts(p, a.id).join(' '),
    mecanisme: g.mecanisme,
    methode: g.methode,
    mesure,
    cible: targetFor(p, mesure),
    exemples: a.examples.slice(0, 4).map(refId),
  };
}

/** Répartit les minutes sur les blocs, par pas de 5, sans jamais descendre sous 5. */
function share(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => Math.max(5, Math.round((total * w) / sum / 5) * 5));
  out[0] = Math.max(5, out[0] + total - out.reduce((a, b) => a + b, 0));
  return out;
}

const NAMES: Record<BlockType, string> = {
  revision: 'Rejoue tes erreurs',
  puzzles: 'Exercices ciblés',
  gaffe: 'Repère les gaffes',
  ouverture: 'Corrige ton ouverture',
  finale: 'Finale contre Stockfish',
  conversion: 'Gagne la position gagnante',
  partie: 'Joue une partie',
};

/** Chantier dont la consigne convient au bloc : on ne mate pas un roi seul en « échangeant les pièces ». */
function aimOf(axis: AxisId, type: BlockType): AxisId {
  if (type === 'ouverture' || type === 'finale' || type === 'conversion') return type;
  // Dans un exercice, c'est au joueur de prendre la pièce laissée en prise.
  return type === 'puzzles' && axis === 'materiel' ? 'tactique' : axis;
}

/** `habits` : le joueur répète de mauvais coups d'ouverture, une séance y passe même si ce n'est pas un chantier. */
export function buildSessions(
  axes: readonly PlanAxis[],
  minutes: number,
  rule: string,
  guide: Record<AxisId, AxisGuide> = GUIDE,
  habits = false,
): PlanSession[] {
  const block = (axis: PlanAxis, type: BlockType, m: number): PlanBlock => ({
    type,
    theme: type === 'finale' || type === 'conversion' || type === 'partie' || type === 'ouverture' ? null : axis.focus,
    minutes: m,
    consigne: type === 'partie' ? rule : guide[aimOf(axis.axe, type)].consigne,
  });
  const at = (i: number): PlanAxis => axes[i % axes.length];
  const session = (axis: PlanAxis, types: BlockType[], weights: number[]): PlanSession => {
    const n = minutes <= 10 ? 2 : types.length;
    const parts = share(minutes, weights.slice(0, n));
    return { titre: NAMES[types[0]], blocs: types.slice(0, n).map((t, i) => block(axis, t, parts[i])) };
  };
  const kinds = (a: PlanAxis): BlockType[] => guide[a.axe].blocs.filter((b) => b !== 'partie');
  const a = at(0);
  const b = at(1);
  const c = at(2);
  const first = kinds(a);
  return [
    session(a, [first[0], first[1] ?? 'revision'], [3, 2]),
    session(b, [kinds(b)[0], 'revision'], [3, 2]),
    session(a, [first[1] ?? 'revision', first[2] ?? first[0], 'gaffe'].filter((x, i, l) => l.indexOf(x) === i) as BlockType[], [2, 2, 1]),
    habits && !axes.some((x) => x.axe === 'ouverture') ? session(a, ['ouverture', 'partie'], [1, 3]) : session(a, ['partie', 'revision'], [3, 1]),
    session(c, [kinds(c)[0], kinds(c)[1] ?? 'puzzles'], [3, 2]),
    session(b, [kinds(b)[1] ?? 'puzzles', kinds(b)[0]], [2, 2]),
    session(a, ['partie', first[0]], [3, 1]),
  ];
}

const HEAD: Record<AxisId, string> = {
  materiel: 'Tes parties se perdent sur des pièces laissées en prise',
  tactique: 'Les combinaisons décident de tes parties',
  mat: 'Ton roi, et le sien, décident de tes parties',
  ouverture: 'Tu pars trop souvent avec un handicap',
  strategie: 'Il te manque un plan quand la position est calme',
  finale: 'Tes finales te coûtent des points',
  conversion: 'Tu laisses filer des parties gagnées',
  temps: 'La pendule te coûte des parties',
};

/** Mêmes constats, sans mot du métier. */
const BEGINNER_HEAD: Record<AxisId, string> = {
  ...HEAD,
  materiel: 'Tes parties se perdent sur des pièces que tu laisses prendre',
  tactique: 'Tu passes à côté de pièces gratuites',
  mat: 'Des mats en un ou deux coups décident de tes parties',
  ouverture: 'Tu perds du terrain dès les premiers coups',
  conversion: 'Tu laisses filer des parties où tu as une pièce de plus',
};

/** Ce que coûte le premier chantier, et pourquoi il passe devant. */
function summary(p: Profile, main: AxisStat, others: readonly PlanAxis[], scope: Scope | null): string {
  const themed = p.axes.filter((a) => a.id !== 'conversion' && a.id !== 'temps');
  const total = themed.reduce((s, a) => s + a.loss, 0);
  const isTheme = themed.includes(main);
  const part = isTheme && total ? Math.min(100, (100 * main.loss) / total) : 0;
  const costliest = isTheme && themed.every((a) => a.loss <= main.loss);
  return [
    `Sur ${scope ? scopeText(scope) : plural(p.analysed, 'partie analysée', 'parties analysées')}, « ${AXIS_LABEL[main.id].toLowerCase()} » est le chantier ${
      costliest || !isTheme || p.level === 'avance' ? 'qui te coûte le plus' : 'le plus rentable à ton niveau'
    }${part >= 15 ? ` : ${num(part)} % du terrain perdu sur tes erreurs` : ''}.`,
    p.reach !== null &&
      p.reach >= 40 &&
      `${num(p.reach)} % du terrain que tu perds vient d’erreurs visibles en ${p.level === 'debutant' ? 'un ou deux' : 'trois'} coups${p.level === 'debutant' ? '' : ' au plus'} : le programme ne garde que celles-là.`,
    others.length > 0 && `Viennent ensuite : ${others.map((x) => AXIS_LABEL[x.axe].toLowerCase()).join(', ')}.`,
    colourGap(p),
  ]
    .filter(Boolean)
    .join(' ');
}

/** `scope` : parties sur lesquelles porte `p`. `suivi` : bilan du programme précédent. */
export function rulePlan(p: Profile, minutes: number, scope: Scope | null = null, suivi: string | null = null): Plan {
  const guide = guideFor(p.level);
  const stats = planAxes(p);
  const axes: PlanAxis[] = [];
  for (const a of stats) axes.push(axisPlan(p, a, axes.map((x) => x.mesure)));
  const main = stats[0];
  const depart: Plan['depart'] = {};
  for (const a of axes) if (p.metrics[a.mesure].value !== null) depart[a.mesure] = p.metrics[a.mesure].value!;
  const regle = guide[main?.id ?? 'materiel'].regle;
  return {
    id: `r${p.at}`,
    at: p.at,
    source: 'regles',
    model: null,
    filter: p.filter,
    ...(scope && { scope }),
    games: p.games,
    analysed: p.analysed,
    lastGame: p.to,
    aside: p.aside.n,
    titre: main ? (p.level === 'debutant' ? BEGINNER_HEAD : HEAD)[main.id] : 'Encore un peu de parties à analyser',
    resume: main ? summary(p, main, axes.slice(1), scope) : 'Il faut une dizaine de parties analysées pour dégager tes points à travailler.',
    forces: strengths(p),
    axes,
    seances: axes.length ? buildSessions(axes, minutes, regle, guide, p.repeated.length > 0) : [],
    regle,
    suivi,
    depart,
  };
}
