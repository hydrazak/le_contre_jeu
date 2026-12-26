/** Bandeaux d'état : import, analyse, démo, enregistrement. */
import { canSync, leaveDemo, setAnalysing, sync } from '../lib/store/app';
import { num, plural } from '../lib/format';
import { IconPause, IconPlay } from './Icons';
import { Button, Meter, Note } from './kit';
import { useApp } from './useApp';

const durationText = (s: number): string => {
  if (s < 90) return 'moins de 2 minutes';
  if (s < 3600) return `environ ${Math.round(s / 60)} minutes`;
  const h = s / 3600;
  return `environ ${num(h, h < 3 && h % 1 > 0.2 && h % 1 < 0.8 ? 1 : 0)} h`;
};

/** Un long historique s'analyse en plusieurs fois : inutile de laisser l'app ouverte une heure. */
const remaining = (eta: number | null): string => {
  if (eta === null) return 'Garde l’app ouverte.';
  if (eta < 900) return `Encore ${durationText(eta)}, garde l’app ouverte.`;
  return `Encore ${durationText(eta)}. Elle reprend quand tu rouvres l’app.`;
};

export function Status() {
  const importing = useApp((s) => s.importing);
  const queue = useApp((s) => s.queue);
  const demo = useApp((s) => s.demo);
  const saveError = useApp((s) => s.saveError);
  const mode = useApp((s) => s.mode);
  const analysed = useApp((s) => s.analyses.size);
  const total = analysed + queue.left;
  return (
    <>
      {demo && (
        <div className="status">
          <p>Parties d’exemple d’un joueur fictif. Rien n’est enregistré.</p>
          <Button kind="plain" onClick={() => void leaveDemo()}>
            Quitter l’exemple
          </Button>
        </div>
      )}
      {!demo && mode === 'memoire' && (
        <Note tone="error">L’enregistrement est indisponible ici : tout sera perdu en fermant la page.</Note>
      )}
      {saveError && <Note tone="error">{saveError}</Note>}
      {importing.busy && importing.total > 0 && (
        <div className="status">
          <p>
            Import : {importing.done} mois sur {importing.total}, {plural(importing.added, 'nouvelle partie', 'nouvelles parties')}
          </p>
          <Meter value={importing.done} max={importing.total} label="Import des parties" />
        </div>
      )}
      {importing.error && (
        <div className="status">
          <p role="alert">{importing.error}</p>
          {canSync() && (
            <Button kind="plain" onClick={() => void sync()}>
              Réessayer
            </Button>
          )}
        </div>
      )}
      {queue.error && <Note tone="error">L’analyse s’est arrêtée : {queue.error}. Relance l’app pour réessayer.</Note>}
      {queue.left > 0 && !queue.error && (
        <div className="status status-analysis">
          <p>
            {queue.running ? 'Analyse en cours' : 'Analyse en pause'} : {plural(analysed, 'partie')} sur {num(total)}
            {queue.running && `. ${remaining(queue.eta)}`}
          </p>
          <button
            type="button"
            className="icon-btn"
            aria-label={queue.running ? 'Mettre l’analyse en pause' : 'Reprendre l’analyse'}
            onClick={() => setAnalysing(!queue.running)}
          >
            {queue.running ? <IconPause /> : <IconPlay />}
          </button>
          <Meter value={analysed} max={total} label="Analyse des parties" />
        </div>
      )}
    </>
  );
}
