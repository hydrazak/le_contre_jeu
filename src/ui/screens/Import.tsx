import { useState } from 'react';
import { getState, importPgn } from '../../lib/store/app';
import { monthPgnUrl } from '../../lib/chesscom/api';
import { monthYear, plural } from '../../lib/format';
import { inClaude } from '../../lib/platform';
import { IconLink } from '../Icons';
import { Button, Note, Page } from '../kit';
import { back } from '../nav';

const lastMonths = (count: number): { key: string; label: string }[] => {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1, 12);
    return { key: `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}`, label: monthYear(d.getTime() / 1000) };
  });
};

/** Import manuel : fichiers mensuels de chess.com, ou texte PGN collé. */
export function ImportForm({ user: known, fixed, onDone }: { user: string | null; fixed?: boolean; onDone?: () => void }) {
  const [user, setUser] = useState(known ?? '');
  const [count, setCount] = useState(6);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const name = user.trim();
  const valid = /^[\w-]{2,}$/.test(name);

  const take = (texts: string[]): void => {
    const { added, found } = importPgn(texts, name || undefined);
    if (!found) {
      setMessage({
        ok: false,
        text: name
          ? `Aucune partie de ${name} dans ce fichier. Vérifie le pseudo et le format PGN.`
          : 'Aucune partie trouvée. Il faut un fichier PGN.',
      });
      return;
    }
    setText('');
    setMessage({ ok: true, text: added ? `${plural(added, 'partie ajoutée', 'parties ajoutées')}.` : 'Ces parties étaient déjà là.' });
    if (added) onDone?.();
  };

  const files = async (list: FileList | null): Promise<void> => {
    if (!list?.length) return;
    setBusy(true);
    try {
      take(await Promise.all([...list].map((f) => f.text())));
    } catch {
      setMessage({ ok: false, text: 'Fichier illisible. Réessaie avec un autre.' });
    }
    setBusy(false);
  };

  return (
    <div className="import">
      {!fixed && (
        <label className="input">
          <span>Ton pseudo chess.com</span>
          <input value={user} onChange={(e) => setUser(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" />
        </label>
      )}
      <h3>1. Télécharge tes parties</h3>
      <p className="muted">Un fichier par mois. Commence par les plus récents, tu pourras en ajouter d’autres.</p>
      {valid ? (
        <ul className="months">
          {lastMonths(count).map((m) => (
            <li key={m.key}>
              <a href={monthPgnUrl(name, m.key)} target="_blank" rel="noreferrer" download>
                {m.label} <IconLink size={18} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>Écris d’abord ton pseudo : les liens apparaîtront ici.</p>
      )}
      {valid && count < 36 && (
        <Button kind="plain" onClick={() => setCount(count + 12)}>
          Mois plus anciens
        </Button>
      )}
      <h3>2. Donne les fichiers à l’app</h3>
      <label className="btn btn-primary file">
        {busy ? 'Lecture…' : 'Choisir les fichiers PGN'}
        <input type="file" multiple disabled={busy} onChange={(e) => void files(e.target.files).then(() => (e.target.value = ''))} />
      </label>
      <details className="figures">
        <summary>Ou coller le texte des parties</summary>
        <label className="input">
          <span>Texte PGN</span>
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </label>
        <Button kind="secondary" disabled={!text.trim()} onClick={() => take([text])}>
          Importer ce texte
        </Button>
      </details>
      {message && <Note tone={message.ok ? 'info' : 'error'}>{message.text}</Note>}
    </div>
  );
}

export function ImportPage() {
  // Des parties sont déjà là : on n'ajoute que celles du même joueur.
  const { settings, games } = getState();
  const [fixed] = useState(settings.user !== null && games.length > 0);
  return (
    <Page title="Ajouter des parties">
      <div className="page-body">
        {inClaude() && (
          <p>Cette page ne peut pas joindre chess.com toute seule. Demande à Claude de charger tes nouvelles parties, dans la conversation où il a créé la page, ou ajoute tes fichiers ici.</p>
        )}
        {fixed && (
          <p>
            Parties de <strong>{settings.user}</strong>.
          </p>
        )}
        <ImportForm user={settings.user} fixed={fixed} />
        <Button kind="secondary" onClick={back}>
          Fermer
        </Button>
      </div>
    </Page>
  );
}
