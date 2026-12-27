import { openSaved, openWithoutSaving } from '../../lib/store/app';
import { inClaude } from '../../lib/platform';
import { Button } from '../kit';

/** La sauvegarde ne s'ouvre pas. Mieux vaut le dire que montrer une app vide, comme si tout était perdu. */
export function NoSave() {
  return (
    <main className="screen">
      <h1 className="title">Ta sauvegarde ne s’ouvre pas</h1>
      <p>
        {inClaude()
          ? 'claude.ai ne répond pas pour l’instant. Ta progression reste enregistrée sur ton compte : réessaie dans un moment.'
          : 'Ton navigateur bloque l’enregistrement, par exemple parce que la page est ouverte en navigation privée.'}
      </p>
      <Button onClick={() => void openSaved()}>Réessayer</Button>
      <Button kind="plain" onClick={() => void openWithoutSaving()}>
        Continuer sans sauvegarde
      </Button>
      <p className="muted small">Sans sauvegarde, l’app s’ouvre vide et ne garde rien de ce que tu fais.</p>
    </main>
  );
}
