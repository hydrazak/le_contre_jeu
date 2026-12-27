/** Demande de diagnostic à Claude, suivie d'un écran à l'autre. */
import { getState, planByClaude, upcoming } from '../lib/store/app';
import { modelInfo, type ModelInfo } from '../lib/coach/models';
import { num } from '../lib/format';
import { scopeText } from '../lib/training/scope';
import { runJob } from './jobs';

export const DIAGNOSIS_JOB = 'diagnostic';

export const askDiagnosis = (): Promise<boolean> =>
  runJob(DIAGNOSIS_JOB, (o) => {
    const { scope } = upcoming('claude');
    const parties = scope ? scopeText(scope) : `tes ${num(getState().profile?.analysed ?? 0)} parties`;
    return planByClaude({
      signal: o.signal,
      onStage: (stage) => o.onLabel(stage === 'lecture' ? `Claude lit l’analyse de ${parties}…` : 'Je fais corriger ce qui ne colle pas aux données…'),
    });
  });

/** Ordre de grandeur : 7 000 jetons lus, 7 000 écrits, réflexion comprise. */
export function estimateText(modelId: string): string {
  const m: ModelInfo = modelInfo(modelId);
  const cost = (7000 * m.input + 7000 * m.output) / 1e6;
  return cost < 0.01 ? `moins d’un centime de dollar avec ${m.label}` : `environ ${num(cost, 2)} $ avec ${m.label}`;
}
