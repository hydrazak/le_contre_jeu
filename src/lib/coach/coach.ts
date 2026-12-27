/** Ce que l'app demande à Claude : diagnostic, explication d'une erreur, récit d'une partie. */
import { z } from 'zod';
import type { ErrorRec, Game, GameAnalysis } from '../types';
import { THEMES } from '../types';
import { fenOf, lineToSan, localSan, movesOf, posAt } from '../chess/position';
import { formatScore } from '../chess/score';
import { levelOf, type Level } from '../stats/level';
import { METRICS, metricDef, type MetricId } from '../stats/metrics';
import { AXES, type Profile } from '../stats/profile';
import { CLASS_LABEL, END_LABEL } from '../training/labels';
import { BLOCK_TYPES, type Plan } from '../training/plan';
import { measureFor, planAxes, targetFor } from '../training/rules';
import { whyError } from '../training/why';
import { metricText, timeControlText } from '../format';
import { buildDigest, describeError, knownRef, type DigestInput } from './digest';
import { dropSentences, legalSans, movesIn, unknownMoves, unknownNumbers } from './guard';
import { DIAGNOSIS, EXPLAIN, REPAIR, REVIEW, coachFor } from './prompts';
import type { Answer, AskOptions, CoachProvider, Usage } from './types';

/** Les inattentions se suivent, elles ne s'entraînent pas : pas d'objectif là-dessus. */
const METRIC_IDS = METRICS.map((m) => m.id).filter((id) => id !== 'inattention') as [MetricId, ...MetricId[]];

const Diagnosis = z.object({
  titre: z.string(),
  resume: z.string(),
  forces: z.array(z.string()),
  axes: z.array(
    z.object({
      axe: z.enum(AXES),
      focus: z.enum(THEMES).nullable(),
      titre: z.string(),
      constat: z.string(),
      mecanisme: z.string(),
      methode: z.string(),
      mesure: z.enum(METRIC_IDS),
      cible: z.number(),
      exemples: z.array(z.string()),
    }),
  ),
  seances: z.array(
    z.object({
      titre: z.string(),
      blocs: z.array(
        z.object({
          type: z.enum(BLOCK_TYPES),
          theme: z.enum(THEMES).nullable(),
          minutes: z.number(),
          consigne: z.string(),
        }),
      ),
    }),
  ),
  regle: z.string(),
  suivi: z.string().nullable(),
});
type Diagnosis = z.infer<typeof Diagnosis>;

/** Textes libres du diagnostic, avec leur chemin, pour les vérifier un par un. */
function texts(d: Diagnosis): [string, string][] {
  return [
    ['titre', d.titre],
    ['resume', d.resume],
    ...d.forces.map((f, i): [string, string] => [`forces[${i}]`, f]),
    ...d.axes.flatMap((a, i): [string, string][] => [
      [`axes[${i}].titre`, a.titre],
      [`axes[${i}].constat`, a.constat],
      [`axes[${i}].mecanisme`, a.mecanisme],
      [`axes[${i}].methode`, a.methode],
    ]),
    ['regle', d.regle],
    ...(d.suivi ? [['suivi', d.suivi] as [string, string]] : []),
  ];
}

const badTokens = (text: string, digest: string, moves: ReadonlySet<string>): string[] => [
  ...unknownMoves(text, moves),
  ...unknownNumbers(text, digest),
];

function problems(d: Diagnosis, digest: string, moves: ReadonlySet<string>, input: DigestInput): string[] {
  const out: string[] = [];
  for (const [path, text] of texts(d)) {
    const bad = badTokens(text, digest, moves);
    if (bad.length) out.push(`${path} : ${bad.join(', ')} ne figure pas dans les données.`);
  }
  d.axes.forEach((a, i) => {
    const wrong = a.exemples.filter((id) => !knownRef(id, input.analyses));
    if (wrong.length) out.push(`axes[${i}].exemples : identifiants inconnus ${wrong.join(', ')}.`);
  });
  if (d.seances.length !== 7) out.push(`seances : il en faut 7, tu en donnes ${d.seances.length}.`);
  if (!d.axes.length) out.push('axes : il en faut au moins un.');
  return out;
}

/** Remet un objectif dans le bon sens s'il n'améliore pas l'indicateur, même après arrondi. */
function saneTarget(p: Profile, id: MetricId, target: number): number {
  const now = p.metrics[id].value;
  if (now === null) return target;
  const better = metricDef(id).better === 'haut' ? target > now && target <= 100 : target < now && target >= 0;
  return better && metricText(id, target) !== metricText(id, now) ? target : targetFor(p, id);
}

const addUsage = (a: Usage | null, b: Usage | null): Usage | null =>
  a && b ? { input: a.input + b.input, output: a.output + b.output, cost: (a.cost ?? 0) + (b.cost ?? 0) } : (a ?? b);

export interface DiagnosisResult {
  plan: Plan;
  usage: Usage | null;
}

export async function diagnose(
  coach: CoachProvider,
  input: DigestInput,
  minutes: number,
  options: { signal?: AbortSignal; onStage?: (stage: 'lecture' | 'verification') => void },
): Promise<DiagnosisResult> {
  const p = input.profile;
  const digest = buildDigest(input);
  const moves = new Set(movesIn(digest));
  const system = coachFor(p.level);
  const prompt = `<donnees>\n${digest}\n</donnees>\n\n${DIAGNOSIS.replace('{minutes}', String(minutes))}`;
  const ask: AskOptions = { effort: 'profond', signal: options.signal };

  options.onStage?.('lecture');
  let answer: Answer<Diagnosis> = await coach.json(system, prompt, Diagnosis, ask);
  let usage = answer.usage;
  let issues = problems(answer.value, digest, moves, input);
  if (issues.length) {
    // Une seule relecture : au-delà, on retire simplement les phrases douteuses.
    options.onStage?.('verification');
    const again = `${prompt}\n\n<ta_reponse>\n${JSON.stringify(answer.value)}\n</ta_reponse>\n\n${REPAIR}\n${issues.map((x) => `- ${x}`).join('\n')}`;
    const second = await coach.json(system, again, Diagnosis, { ...ask, effort: 'normal' });
    usage = addUsage(usage, second.usage);
    const left = problems(second.value, digest, moves, input);
    if (left.length <= issues.length) {
      answer = { ...second, model: second.model ?? answer.model };
      issues = left;
    }
  }

  const d = answer.value;
  const clean = (text: string): string => dropSentences(text, badTokens(text, digest, moves));
  const axes = d.axes
    .filter((a, i, all) => all.findIndex((x) => x.axe === a.axe) === i)
    .slice(0, 3)
    .map((a) => {
      const refs = a.exemples.filter((id) => knownRef(id, input.analyses));
      const spare = p.axes.find((x) => x.id === a.axe)?.examples.map((r) => `${r.gameId}:${r.ply}`) ?? [];
      const mesure = measureFor(p, a.mesure);
      return {
        ...a,
        mesure,
        constat: clean(a.constat),
        mecanisme: clean(a.mecanisme),
        methode: clean(a.methode),
        cible: mesure === a.mesure ? saneTarget(p, mesure, a.cible) : targetFor(p, mesure),
        exemples: (refs.length ? refs : spare).slice(0, 4),
      };
    });
  const depart: Plan['depart'] = {};
  for (const a of axes) if (p.metrics[a.mesure].value !== null) depart[a.mesure] = p.metrics[a.mesure].value!;
  const seances = d.seances
    .slice(0, 7)
    .map((s) => ({
      titre: s.titre,
      blocs: s.blocs.slice(0, 3).map((b) => ({ ...b, minutes: Math.max(5, Math.min(60, Math.round(b.minutes))) })),
    }))
    .filter((s) => s.blocs.length);

  return {
    usage,
    plan: {
      id: `c${p.at}`,
      at: p.at,
      source: 'claude',
      model: answer.model,
      filter: p.filter,
      ...(input.scope && { scope: input.scope }),
      games: p.games,
      analysed: p.analysed,
      lastGame: p.to,
      aside: p.aside.n,
      titre: clean(d.titre) || d.titre,
      resume: clean(d.resume),
      forces: d.forces.map(clean).filter(Boolean).slice(0, 3),
      axes,
      seances,
      regle: d.regle,
      suivi: d.suivi ? clean(d.suivi) || null : null,
      depart,
    },
  };
}

/** Assez de matière pour un diagnostic utile. */
export const enoughForDiagnosis = (p: Profile): boolean => p.analysed >= 10 && planAxes(p).length > 0;

export interface Checked {
  text: string;
  /** Coups cités par Claude que ni le moteur ni la position ne confirment. */
  doubtful: string[];
  usage: Usage | null;
  cut: boolean;
}

const checked = (a: Answer<string>, known: ReadonlySet<string>): Checked => ({
  text: a.value,
  doubtful: unknownMoves(a.value, known),
  usage: a.usage,
  cut: a.cut ?? false,
});

/** Coups d'une erreur que Claude a le droit de citer. */
function movesAround(g: Game, e: ErrorRec): Set<string> {
  const pos = posAt(g.moves, e.ply);
  const next = posAt(g.moves, e.ply + 1);
  const known = new Set([...legalSans(pos), ...legalSans(next)]);
  for (const san of [...lineToSan(pos, e.line), ...lineToSan(next, e.refute)]) known.add(localSan(san, 'fr').replace(/[+#]/g, ''));
  return known;
}

export async function explainError(coach: CoachProvider, g: Game, e: ErrorRec, o: Omit<AskOptions, 'effort'>): Promise<Checked> {
  const color = e.side === 'w' ? 'blancs' : 'noirs';
  const { bad, good } = whyError(g, e, 'fr');
  const prompt = `<position>
Le joueur a les ${color} (classement ${g.me}, partie ${CLASS_LABEL[g.cls].toLowerCase()} ${timeControlText(g.tc)}).
FEN avant son coup : ${fenOf(posAt(g.moves, e.ply))}
${describeError(g, e)}
</position>

<commentaires>
${bad.head} : ${bad.text}
${good.head} : ${good.text}
</commentaires>

${EXPLAIN}`;
  const a = await coach.text(coachFor(levelOf(g.me)), [{ role: 'user', text: prompt }], { ...o, effort: 'rapide' });
  return checked(a, movesAround(g, e));
}

/** Toutes les erreurs d'une partie, dans l'ordre, y compris celles mises de côté. */
const allErrors = (a: GameAnalysis | undefined): ErrorRec[] =>
  a?.aside?.length ? [...a.errs, ...a.aside].sort((x, y) => x.ply - y.ply) : (a?.errs ?? []);

/** Partie complète en texte : tous les coups, l'évaluation après chaque erreur. */
export function describeGame(g: Game, a: GameAnalysis | undefined): string {
  const start = posAt('', 0);
  const sans = lineToSan(start, movesOf(g.moves)).map((s) => localSan(s, 'fr'));
  const errs = allErrors(a);
  const marks = new Map(errs.map((e) => [e.ply, e]));
  const body = sans
    .map((s, k) => {
      const n = k % 2 === 0 ? `${k / 2 + 1}.` : '';
      const e = marks.get(k);
      return `${n}${s}${e && e.drop >= 10 ? ` {${formatScore(k % 2 === 0 ? e.before : -e.before)} → ${formatScore(k % 2 === 0 ? e.after : -e.after)}}` : ''}`;
    })
    .join(' ');
  const mine = errs.filter((e) => e.side === g.side && e.drop >= 10);
  return [
    `Le joueur a les ${g.side === 'w' ? 'blancs' : 'noirs'} (${g.me}) contre un adversaire classé ${g.opp}. ${CLASS_LABEL[g.cls]} ${timeControlText(g.tc)}. Résultat pour lui : ${g.score === 1 ? 'victoire' : g.score === 0 ? 'défaite' : 'nulle'} (${END_LABEL[g.end]}).`,
    `Coups, avec l'évaluation du point de vue des blancs avant et après chaque erreur : ${body}`,
    a?.acc[0] != null ? `Précision : ${a.acc[0]} pour lui, ${a.acc[1]} pour l'adversaire.` : '',
    ...mine.map((e) => `${describeError(g, e)}${a?.aside?.includes(e) ? ' Mise de côté par le joueur : inattention.' : ''}`),
  ]
    .filter(Boolean)
    .join('\n');
}

/** Coups réellement joués ou proposés par le moteur dans la partie. */
function movesOfGame(g: Game, a: GameAnalysis | undefined): Set<string> {
  const known = new Set<string>();
  for (const s of lineToSan(posAt('', 0), movesOf(g.moves))) known.add(localSan(s, 'fr').replace(/[+#]/g, ''));
  for (const e of allErrors(a)) {
    for (const m of movesAround(g, e)) known.add(m);
  }
  return known;
}

export async function reviewGame(
  coach: CoachProvider,
  g: Game,
  a: GameAnalysis,
  weak: string,
  level: Level,
  o: Omit<AskOptions, 'effort'>,
): Promise<Checked> {
  const prompt = `<partie>\n${describeGame(g, a)}\n</partie>\n\n<points_faibles_habituels>\n${weak}\n</points_faibles_habituels>\n\n${REVIEW}`;
  const r = await coach.text(coachFor(level), [{ role: 'user', text: prompt }], { ...o, effort: 'normal' });
  return checked(r, movesOfGame(g, a));
}

