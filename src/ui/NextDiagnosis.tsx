/** Lancer le diagnostic suivant, en disant d'abord sur quelles parties il portera. */
import { useMemo } from 'react';
import { planByRules, setAnalysing, upcoming } from '../lib/store/app';
import { num, plural } from '../lib/format';
import { inClaude } from '../lib/platform';
import { scopeText, type Scope } from '../lib/training/scope';
import { askDiagnosis, DIAGNOSIS_JOB, estimateText } from './diagnosis';
import { clearJob, useJob } from './jobs';
import { Button } from './kit';
import { goTab, open } from './nav';
import { useApp } from './useApp';

/** `subject` : dans le Bilan, la phrase suit celle qui parle du diagnostic en cours. */
function coverText(scope: Scope | null, analysed: number, subject: string): string {
  if (!scope) return `${subject} portera sur toutes tes parties : ${plural(analysed, 'analysée')}.`;
  if (scope.kind === 'nouvelles') return `${subject} portera sur ${scopeText(scope)}.`;
  if (scope.fresh) return `${subject} portera sur ${scopeText(scope)}, dont ${plural(scope.fresh, 'nouvelle')}.`;
  return inClaude()
    ? `Aucune nouvelle partie n’est arrivée ici depuis ce programme : il portera sur ${scopeText(scope)}.`
    : `Aucune nouvelle partie depuis ce programme : il portera sur ${scopeText(scope)}. Joue d’abord un peu, il mesurera tes progrès.`;
}

const toTop = (): void => window.scrollTo({ top: 0, behavior: 'smooth' });

/** Nouveau programme sans Claude, tout de suite. */
export function restartByRules(): void {
  clearJob(DIAGNOSIS_JOB);
  planByRules();
  goTab('bilan');
  toTop();
}

export function NextDiagnosis({ field = false }: { field?: boolean }) {
  const coach = useApp((s) => s.coach);
  const model = useApp((s) => s.settings.model);
  const state = useApp((s) => s.plan);
  const history = useApp((s) => s.history);
  const games = useApp((s) => s.games);
  const analyses = useApp((s) => s.analyses);
  const filter = useApp((s) => s.filter);
  const running = useApp((s) => s.queue.running);
  const analysed = useApp((s) => s.profile?.analysed ?? 0);
  const job = useJob(DIAGNOSIS_JOB);
  const { scope, left } = useMemo(
    () => upcoming(coach ? 'claude' : 'regles'),
    // Tout ce dont dépend la période : le reste de l'état ne la change pas.
    [coach, state, history, games, analyses, filter, running],
  );
  const kind = field ? 'on-field' : '';
  if (job.busy) {
    return (
      <>
        <p>Claude prépare ton nouveau programme.</p>
        <Button className={kind} onClick={() => goTab('bilan')}>
          Voir où il en est
        </Button>
      </>
    );
  }
  const start = (): void => {
    if (!coach) return restartByRules();
    goTab('bilan');
    toTop();
    void askDiagnosis().then((ok) => ok && toTop());
  };
  return (
    <>
      <p>{coverText(scope, analysed, field ? 'Un nouveau diagnostic' : 'Il')}</p>
      {scope && left > 0 ? (
        <>
          <p aria-live="polite">
            Stockfish doit d’abord finir de les lire : {num(scope.n - left)} sur {num(scope.n)}.
          </p>
          {!running && (
            <Button className={kind} onClick={() => setAnalysing(true)}>
              Reprendre l’analyse
            </Button>
          )}
        </>
      ) : (
        <Button className={kind} onClick={start}>
          {!coach ? 'Nouveau diagnostic' : state?.plan.source === 'claude' ? 'Refaire le diagnostic avec Claude' : 'Demander le diagnostic à Claude'}
        </Button>
      )}
      {coach && <p className="small">{coach.kind === 'cle' ? `Coût estimé : ${estimateText(model)}.` : 'Compté dans l’utilisation de ton compte Claude.'}</p>}
      {inClaude() && scope?.fresh === 0 && (
        <button type="button" className={field ? 'on-field-link' : 'inline-btn'} onClick={() => open({ view: 'import' })}>
          Ajouter mes nouvelles parties
        </button>
      )}
    </>
  );
}
