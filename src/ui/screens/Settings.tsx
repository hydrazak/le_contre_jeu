import { useEffect, useState } from 'react';
import { canSync, connect, exportProgress, getState, importProgress, leaveDemo, sync, updateSettings, wipe } from '../../lib/store/app';
import { MODELS } from '../../lib/coach/models';
import { ago, plural } from '../../lib/format';
import { inClaude } from '../../lib/platform';
import type { Notation } from '../../lib/chess/position';
import type { EngineLevel } from '../../lib/store/schema';
import { estimateText } from '../diagnosis';
import { Button, Note, Page, Section, Segmented } from '../kit';
import { IconNext } from '../Icons';
import { back, open } from '../nav';
import { SortRow } from '../slips';
import { useApp } from '../useApp';

const MINUTES: readonly (readonly [number, string])[] = [
  [10, '10 min'],
  [20, '20 min'],
  [30, '30 min'],
  [45, '45 min'],
];
const NOTATIONS: readonly (readonly [Notation, string])[] = [
  ['fr', 'Cf3'],
  ['en', 'Nf3'],
  ['fig', '♘f3'],
];
const ENGINES: readonly (readonly [EngineLevel, string])[] = [
  ['rapide', 'Rapide'],
  ['approfondie', 'Approfondie'],
];

export function SettingsPage() {
  const s = useApp((x) => x.settings);
  const demo = useApp((x) => x.demo);
  return (
    <Page title="Réglages">
      <div className="page-body">
        {demo ? (
          <Section title="Parties d’exemple">
            <p>Tu explores l’app avec des parties d’exemple.</p>
            <Button onClick={() => void leaveDemo().then(back)}>Utiliser mes parties</Button>
          </Section>
        ) : (
          <Account />
        )}
        {!inClaude() && <ClaudeKey />}
        <Section title="Entraînement">
          <h3>Durée d’une séance</h3>
          <Segmented label="Durée d’une séance" options={MINUTES} value={s.minutes} onChange={(minutes) => updateSettings({ minutes })} />
          <p className="muted">Vaut pour le prochain programme.</p>
          <h3>Notation des coups</h3>
          <Segmented label="Notation des coups" options={NOTATIONS} value={s.notation} onChange={(notation) => updateSettings({ notation })} />
        </Section>
        <Section title="Fautes d’inattention">
          <ul className="link-list">
            <li>
              <SortRow />
            </li>
            <li>
              <button type="button" onClick={() => open({ view: 'bouton' })}>
                <span>
                  Bouton pendant la partie<small>Marquer la faute au moment où tu la fais</small>
                </span>
                <IconNext />
              </button>
            </li>
          </ul>
        </Section>
        <Section title="Analyse Stockfish">
          <Segmented label="Profondeur de l’analyse" options={ENGINES} value={s.engine} onChange={(engine) => updateSettings({ engine })} />
          <p className="muted">
            {s.engine === 'rapide'
              ? 'Repère toutes les gaffes et presque toutes les erreurs, en quelques secondes par partie.'
              : 'Plus fine sur les petites erreurs, environ deux fois plus longue. Vaut pour les parties pas encore analysées.'}
          </p>
        </Section>
        {!demo && <Transfer />}
        {!demo && <Erase />}
        <Credits />
      </div>
    </Page>
  );
}

function Account() {
  const user = useApp((s) => s.settings.user);
  const at = useApp((s) => s.sync.at);
  const count = useApp((s) => s.games.length);
  const importing = useApp((s) => s.importing);
  const [draft, setDraft] = useState(user ?? '');
  const changed = draft.trim() !== '' && draft.trim().toLowerCase() !== (user ?? '').toLowerCase();
  return (
    <Section title="Tes parties">
      {!inClaude() && (
        <form
          className="connect"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed) void connect(draft.trim());
          }}
        >
          <label className="input">
            <span>Pseudo chess.com</span>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" />
          </label>
          {changed && user && <p className="muted">Changer de pseudo efface les parties et le programme de {user}.</p>}
          {changed && (
            <Button type="submit" disabled={importing.busy}>
              {user ? 'Changer de compte' : 'Importer mes parties'}
            </Button>
          )}
        </form>
      )}
      <p>
        {plural(count, 'partie')}
        {user && inClaude() && ` de ${user}`}
        {at > 0 && !inClaude() && `, vérifiées ${ago(at)}`}.
      </p>
      {importing.error && <Note tone="error">{importing.error}</Note>}
      {canSync() && !changed && (
        <Button kind="secondary" disabled={importing.busy} onClick={() => void sync()}>
          {importing.busy ? 'Recherche en cours…' : 'Chercher de nouvelles parties'}
        </Button>
      )}
      <Button kind="secondary" onClick={() => open({ view: 'import' })}>
        Ajouter des fichiers PGN
      </Button>
    </Section>
  );
}

function ClaudeKey() {
  const s = useApp((x) => x.settings);
  const [draft, setDraft] = useState('');
  const model = MODELS.find((m) => m.id === s.model) ?? MODELS[0];
  return (
    <Section title="Claude">
      {s.apiKey ? (
        <>
          <p>Claude est branché. Ta clé reste sur cet appareil et ne part que vers l’API de Claude.</p>
          <Button kind="secondary" onClick={() => updateSettings({ apiKey: null })}>
            Retirer la clé
          </Button>
        </>
      ) : (
        <form
          className="connect"
          onSubmit={(e) => {
            e.preventDefault();
            updateSettings({ apiKey: draft.trim() });
            setDraft('');
          }}
        >
          <p>
            Il faut une clé API, créée sur{' '}
            <a className="link" href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">
              platform.claude.com
            </a>
            . L’usage est facturé à part de l’abonnement Claude. Fixe une limite de dépense sur ton compte avant de commencer.
          </p>
          <label className="input">
            <span>Clé API</span>
            <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="sk-ant-…" autoComplete="off" spellCheck={false} />
          </label>
          <Button type="submit" disabled={!/^sk-ant-\S{10,}$/.test(draft.trim())}>
            Brancher Claude
          </Button>
          <p className="muted">La clé reste sur cet appareil et ne part que vers l’API de Claude.</p>
        </form>
      )}
      <h3>Modèle</h3>
      <Segmented label="Modèle de Claude" options={MODELS.map((m) => [m.id, m.label] as const)} value={s.model} onChange={(id) => updateSettings({ model: id })} />
      <p className="muted">
        {model.hint}. Un diagnostic coûte {estimateText(model.id)}, une explication beaucoup moins.
        {model.fallback && ' Si ce modèle refuse une demande, un autre modèle de Claude prend le relais.'}
      </p>
    </Section>
  );
}

const IMPORTED = {
  illisible: 'Ce texte n’est pas une progression complète. Recopie-le en entier.',
  autre: 'Cette progression appartient à un autre pseudo.',
};

/** Emporter sa progression vers l'autre version de l'app, ou vers un autre appareil. */
function Transfer() {
  // Prête d'avance : le presse-papiers n'accepte qu'une copie faite pendant le toucher.
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const progress = useApp((s) => s.log);
  useEffect(() => {
    let on = true;
    void exportProgress().then((c) => on && setCode(c));
    return () => {
      on = false;
    };
  }, [progress]);
  const copy = (): void => {
    navigator.clipboard.writeText(code).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  const take = async (): Promise<void> => {
    const res = await importProgress(text);
    if (res !== 'ok') return setMessage({ ok: false, text: IMPORTED[res] });
    const { plan, log } = getState();
    const sessions = plural(Object.keys(plan?.done ?? {}).length, 'séance terminée', 'séances terminées');
    setText('');
    setMessage({ ok: true, text: `Progression reprise : ${sessions} dans ton programme, ${plural(log.length, 'exercice fait', 'exercices faits')}.` });
  };
  return (
    <Section title="Emporter ta progression" intro="La page claude.ai et l’app installée gardent chacune la leur. Copie-la d’un côté, colle-la de l’autre : les deux s’ajoutent, et le programme le plus avancé continue.">
      <Button kind="secondary" disabled={!code} onClick={copy}>
        Copier ma progression
      </Button>
      {copied && <Note>Copiée. Ouvre l’autre version, puis colle-la ici même, dans ses réglages.</Note>}
      {copied === false && (
        <label className="input">
          <span>Copie bloquée : sélectionne tout ce texte et copie-le</span>
          <textarea rows={4} readOnly value={code} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <label className="input">
        <span>Progression copiée ailleurs</span>
        <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="CONTREJEU1.…" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      </label>
      <Button kind="secondary" disabled={!text.trim()} onClick={() => void take()}>
        Ajouter cette progression
      </Button>
      {message && <Note tone={message.ok ? 'info' : 'error'}>{message.text}</Note>}
    </Section>
  );
}

function Erase() {
  const [sure, setSure] = useState(false);
  return (
    <Section title="Effacer">
      {sure ? (
        <>
          <p>Parties, analyses, programme et progression seront effacés de {inClaude() ? 'ton compte' : 'cet appareil'}. Tes parties restent sur chess.com.</p>
          <div className="row">
            <Button kind="danger" onClick={() => void wipe().then(back)}>
              Tout effacer
            </Button>
            <Button kind="secondary" onClick={() => setSure(false)}>
              Garder
            </Button>
          </div>
        </>
      ) : (
        <Button kind="secondary" onClick={() => setSure(true)}>
          Effacer mes données
        </Button>
      )}
    </Section>
  );
}

function Credits() {
  return (
    <Section title="À propos">
      <p className="muted">
        Contre-jeu est un logiciel libre (GPL 3.0 ou ultérieure), sans lien avec chess.com ni Lichess. Analyse : Stockfish 19. Exercices : base libre de{' '}
        <a className="link" href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">
          Lichess
        </a>
        . Plateau et règles : chessground et chessops. Pièces : Colin M. L. Burnett.
      </p>
    </Section>
  );
}
