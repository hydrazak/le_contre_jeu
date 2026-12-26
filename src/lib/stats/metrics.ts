/** Indicateurs suivis dans le temps. Chacun s'additionne partie par partie : valeur = Σ num / Σ den. */
import type { ErrorRec, Game, GameAnalysis, Phase, Side, Theme } from '../types';
import { DROP } from '../types';
import { winPct } from '../chess/score';
import { wasInZeitnot } from './base';
import { depthOf } from './level';

export const TACTICS: readonly Theme[] = [
  'pieceEnPrise',
  'fourchette',
  'clouage',
  'enfilade',
  'decouverte',
  'defenseur',
  'piege',
  'mat',
  'couloir',
  'calcul',
];

export type MetricId =
  | 'precision'
  | 'gaffes'
  | 'fautes'
  | 'piecesEnPrise'
  | 'tactiquesSubies'
  | 'tactiquesRatees'
  | 'matsRates'
  | 'conversion'
  | 'precisionOuverture'
  | 'precisionMilieu'
  | 'precisionFinale'
  | 'fautesPrecipitees'
  | 'zeitnot'
  | 'defaitesTemps'
  | 'score'
  | 'scoreBlancs'
  | 'scoreNoirs'
  | 'inattention';

type Part = [num: number, den: number] | null;

export interface MetricDef {
  id: MetricId;
  label: string;
  /** Ce que mesure l'indicateur, en une phrase. */
  help: string;
  unit: '%' | '/partie';
  better: 'haut' | 'bas';
  /** A besoin de l'analyse Stockfish. */
  deep: boolean;
  part: (g: Game, a: GameAnalysis | undefined, who: 0 | 1) => Part;
  /** L'adversaire dans les mêmes parties sert de repère (même niveau, même réglage du moteur). */
  hasRef: boolean;
}

const sideOfWho = (g: Game, who: 0 | 1): Side => ((g.side === 'w') === (who === 0) ? 'w' : 'b');

export const errorsOf = (g: Game, a: GameAnalysis, who: 0 | 1): ErrorRec[] => {
  const side = sideOfWho(g, who);
  return a.errs.filter((e) => e.side === side);
};

/** Avec les erreurs mises de côté : pour décrire ce qui s'est passé, pas pour choisir quoi travailler. */
export const everyError = (g: Game, a: GameAnalysis, who: 0 | 1): ErrorRec[] =>
  who === 0 && a.aside?.length ? [...errorsOf(g, a, 0), ...a.aside] : errorsOf(g, a, who);

const serious = (e: ErrorRec): boolean => e.drop >= DROP.erreur;

const countErrors =
  (keep: (e: ErrorRec) => boolean) =>
  (g: Game, a: GameAnalysis | undefined, who: 0 | 1): Part =>
    a ? [errorsOf(g, a, who).filter(keep).length, 1] : null;

const phaseAccuracy =
  (phase: Phase) =>
  (_g: Game, a: GameAnalysis | undefined, who: 0 | 1): Part => {
    const v = a?.phases[phase][who];
    return v === null || v === undefined ? null : [v, 1];
  };

/** Position gagnante : au moins 80 % de chances de gain, deux positions de suite. */
const WINNING = 80;

export function hadWinning(g: Game, a: GameAnalysis, who: 0 | 1): boolean {
  const white = sideOfWho(g, who) === 'w';
  let run = 0;
  for (const cp of a.ev) {
    const w = winPct(cp);
    run = (white ? w : 100 - w) >= WINNING ? run + 1 : 0;
    if (run >= 2) return true;
  }
  return false;
}

/** Seuil d'un coup « joué trop vite », en secondes : dépend de la cadence. */
export const hasteLimit = (g: Game): number => (g.base >= 600 ? 5 : g.base >= 180 ? 2 : 1);

/** Faute jouée très vite alors qu'il restait plus du quart du temps. */
export const isHasty = (g: Game, e: ErrorRec): boolean =>
  e.spent !== null && e.left !== null && g.base > 0 && e.spent < hasteLimit(g) && e.left > g.base / 4;

const pct = (x: number): number => 100 * x;
const scoreOf = (g: Game, who: 0 | 1): number => (who === 0 ? g.score : 1 - g.score);

export const METRICS: readonly MetricDef[] = [
  {
    id: 'precision',
    label: 'Précision',
    help: 'Qualité moyenne de tes coups selon Stockfish, sur 100.',
    unit: '%',
    better: 'haut',
    deep: true,
    hasRef: true,
    part: (_g, a, who) => (a && a.acc[who] !== null ? [a.acc[who]!, 1] : null),
  },
  {
    id: 'gaffes',
    label: 'Gaffes',
    help: 'Coups qui te coûtent au moins 15 points de chances de gain.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: (_g, a, who) => (a ? [a.counts.gaffe[who], 1] : null),
  },
  {
    id: 'fautes',
    label: 'Erreurs et gaffes',
    help: 'Coups qui te coûtent au moins 10 points de chances de gain.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: (_g, a, who) => (a ? [a.counts.gaffe[who] + a.counts.erreur[who], 1] : null),
  },
  {
    id: 'piecesEnPrise',
    label: 'Pièces laissées en prise',
    help: 'Pièces que l’adversaire pouvait prendre gratuitement après ton coup.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: countErrors((e) => serious(e) && e.theme === 'pieceEnPrise' && e.way === 'subi'),
  },
  {
    id: 'tactiquesSubies',
    label: 'Tactiques subies',
    help: 'Fourchettes, clouages, mats… que ton coup a permis à l’adversaire (hors pièces en prise).',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: countErrors((e) => serious(e) && e.way === 'subi' && e.theme !== 'pieceEnPrise' && TACTICS.includes(e.theme)),
  },
  {
    id: 'tactiquesRatees',
    label: 'Tactiques manquées',
    help: 'Gains de matériel ou mats que tu avais et que tu n’as pas joués.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: countErrors((e) => serious(e) && e.way === 'rate' && TACTICS.includes(e.theme)),
  },
  {
    id: 'matsRates',
    label: 'Mats manqués',
    help: 'Mats en 3 coups ou moins que tu avais et que tu n’as pas joués.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: true,
    part: (g, a, who) =>
      a
        ? [errorsOf(g, a, who).filter((e) => e.way === 'rate' && (e.theme === 'mat' || e.theme === 'couloir') && (depthOf(g, e) ?? 9) <= 3).length, 1]
        : null,
  },
  {
    id: 'conversion',
    label: 'Positions gagnantes converties',
    help: 'Points marqués quand tu as eu au moins 80 % de chances de gain.',
    unit: '%',
    better: 'haut',
    deep: true,
    hasRef: true,
    part: (g, a, who) => (a && hadWinning(g, a, who) ? [pct(scoreOf(g, who)), 1] : null),
  },
  {
    id: 'precisionOuverture',
    label: 'Précision dans l’ouverture',
    help: 'Tes 12 premiers coups.',
    unit: '%',
    better: 'haut',
    deep: true,
    hasRef: true,
    part: phaseAccuracy('ouverture'),
  },
  {
    id: 'precisionMilieu',
    label: 'Précision en milieu de partie',
    help: 'Après le 12e coup, tant qu’il reste plus de 6 pièces.',
    unit: '%',
    better: 'haut',
    deep: true,
    hasRef: true,
    part: phaseAccuracy('milieu'),
  },
  {
    id: 'precisionFinale',
    label: 'Précision en finale',
    help: 'Quand il reste 6 pièces ou moins, sans compter rois et pions.',
    unit: '%',
    better: 'haut',
    deep: true,
    hasRef: true,
    part: phaseAccuracy('finale'),
  },
  {
    id: 'fautesPrecipitees',
    label: 'Fautes jouées trop vite',
    help: 'Erreurs jouées en quelques secondes alors qu’il te restait plus du quart de ton temps.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: false,
    part: (g, a, who) => (a && g.clk && g.base ? [errorsOf(g, a, who).filter((e) => serious(e) && isHasty(g, e)).length, 1] : null),
  },
  {
    id: 'zeitnot',
    label: 'Parties en manque de temps',
    help: 'Parties où tu passes sous 10 % de ton temps de départ.',
    unit: '%',
    better: 'bas',
    deep: false,
    hasRef: false,
    part: (g, _a, who) => (who === 0 && g.clk && g.base ? [wasInZeitnot(g) ? 100 : 0, 1] : null),
  },
  {
    id: 'defaitesTemps',
    label: 'Parties perdues au temps',
    help: 'Part de toutes tes parties perdues à la pendule.',
    unit: '%',
    better: 'bas',
    deep: false,
    hasRef: true,
    part: (g, _a, who) => (g.base ? [g.end === 'temps' && scoreOf(g, who) === 0 ? 100 : 0, 1] : null),
  },
  {
    id: 'score',
    label: 'Points marqués',
    help: 'Une victoire vaut 100, une nulle 50.',
    unit: '%',
    better: 'haut',
    deep: false,
    hasRef: false,
    part: (g, _a, who) => [pct(scoreOf(g, who)), 1],
  },
  {
    id: 'scoreBlancs',
    label: 'Points avec les blancs',
    help: 'Une victoire vaut 100, une nulle 50.',
    unit: '%',
    better: 'haut',
    deep: false,
    hasRef: false,
    part: (g, _a, who) => (g.side === 'w' ? [pct(scoreOf(g, who)), 1] : null),
  },
  {
    id: 'scoreNoirs',
    label: 'Points avec les noirs',
    help: 'Une victoire vaut 100, une nulle 50.',
    unit: '%',
    better: 'haut',
    deep: false,
    hasRef: false,
    part: (g, _a, who) => (g.side === 'b' ? [pct(scoreOf(g, who)), 1] : null),
  },
  {
    id: 'inattention',
    label: 'Erreurs d’inattention',
    help: 'Erreurs que tu as mises de côté, dans les parties que tu as triées.',
    unit: '/partie',
    better: 'bas',
    deep: true,
    hasRef: false,
    part: (_g, a, who) => (who === 0 && a?.aside ? [a.aside.filter(serious).length, 1] : null),
  },
];

export const metricDef = (id: MetricId): MetricDef => METRICS.find((m) => m.id === id)!;

export interface Played {
  g: Game;
  a: GameAnalysis | undefined;
}

export interface Trend {
  /** Valeur sur les K dernières parties, puis sur les K précédentes. */
  recent: number;
  previous: number;
  k: number;
  /** Variation orientée : positif = progrès. */
  progress: number;
  /** L'écart dépasse-t-il le bruit attendu ? */
  solid: boolean;
}

export interface MetricValue {
  id: MetricId;
  value: number | null;
  ref: number | null;
  n: number;
  trend: Trend | null;
}

interface Sum {
  v: number | null;
  n: number;
  sd: number;
}

function sum(rows: readonly Played[], def: MetricDef, who: 0 | 1): Sum {
  const parts: number[] = [];
  let num = 0;
  let den = 0;
  for (const { g, a } of rows) {
    const p = def.part(g, a, who);
    if (!p) continue;
    num += p[0];
    den += p[1];
    parts.push(p[0] / p[1]);
  }
  if (!den) return { v: null, n: 0, sd: 0 };
  const v = num / den;
  const sd = Math.sqrt(parts.reduce((s, x) => s + (x - v) ** 2, 0) / parts.length);
  return { v, n: parts.length, sd };
}

/** `rows` doit être trié du plus ancien au plus récent. */
export function computeMetric(rows: readonly Played[], id: MetricId): MetricValue {
  const def = metricDef(id);
  const all = sum(rows, def, 0);
  const usable = rows.filter(({ g, a }) => def.part(g, a, 0) !== null);
  const k = Math.min(30, Math.floor(usable.length / 2));
  let trend: Trend | null = null;
  if (k >= 8) {
    const r = sum(usable.slice(-k), def, 0);
    const p = sum(usable.slice(-2 * k, -k), def, 0);
    const diff = r.v! - p.v!;
    // Écart comparé à l'erreur type de la différence entre les deux moyennes.
    const noise = Math.sqrt((r.sd ** 2 + p.sd ** 2) / k);
    trend = {
      recent: r.v!,
      previous: p.v!,
      k,
      progress: def.better === 'haut' ? diff : -diff,
      solid: noise > 0 ? Math.abs(diff) > 1.5 * noise : diff !== 0,
    };
  }
  return { id, value: all.v, ref: def.hasRef ? sum(rows, def, 1).v : null, n: all.n, trend };
}

export interface SeriesPoint {
  /** Date de la dernière partie de la fenêtre. */
  t: number;
  v: number;
  n: number;
}

/** Moyenne glissante sur `window` parties : montre la progression sans le bruit d'une partie isolée. */
export function rollingSeries(rows: readonly Played[], id: MetricId, window = 20): SeriesPoint[] {
  const def = metricDef(id);
  const parts = rows
    .map(({ g, a }) => ({ t: g.t, p: def.part(g, a, 0) }))
    .filter((x): x is { t: number; p: [number, number] } => x.p !== null);
  const w = Math.min(window, Math.max(5, Math.floor(parts.length / 3)));
  const out: SeriesPoint[] = [];
  let num = 0;
  let den = 0;
  parts.forEach(({ t, p }, i) => {
    num += p[0];
    den += p[1];
    if (i >= w) {
      num -= parts[i - w].p[0];
      den -= parts[i - w].p[1];
    }
    if (i >= w - 1 && den) out.push({ t, v: num / den, n: w });
  });
  return out;
}

