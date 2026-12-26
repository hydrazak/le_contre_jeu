import { useState, type ReactNode } from 'react';
import { readMarks } from '../../lib/store/app';
import { plural } from '../../lib/format';
import { ErrorDiagram } from '../ErrorDiagram';
import { Button, Note, Page, Section, Segmented } from '../kit';
import { back, open } from '../nav';
import { SortRow } from '../slips';

type Phone = 'iphone' | 'android';

const FILE = 'inattention.txt';

/** Marques tapées pendant une partie : installation du bouton du téléphone, puis lecture de son fichier. */
export function TapsPage() {
  const [phone, setPhone] = useState<Phone>(/android/i.test(navigator.userAgent) ? 'android' : 'iphone');
  return (
    <Page title="Bouton pendant la partie">
      <div className="page-body">
        <p>
          Un bouton transparent, que tu déplaces par-dessus chess.com. Tu viens de faire une faute d’inattention : tu appuies, il note l’heure. Après
          la partie, Contre-jeu retrouve l’erreur et la met de côté.
        </p>
        <Section title="Sans rien installer" intro="Le tri après la partie donne le même résultat, et ne te coûte pas de temps de réflexion.">
          <ul className="link-list">
            <li>
              <SortRow />
            </li>
          </ul>
        </Section>
        <Section title="Installer le bouton">
          <p>Contre-jeu ne peut pas s’afficher par-dessus une autre app : c’est ton téléphone qui porte le bouton. Tu ne le règles qu’une fois.</p>
          <Segmented
            label="Téléphone"
            options={[
              ['iphone', 'iPhone'],
              ['android', 'Android'],
            ]}
            value={phone}
            onChange={setPhone}
          />
          {phone === 'iphone' ? <IPhone /> : <Android />}
          <p className="muted">Les noms changent un peu selon la version du téléphone. Fais un essai avant une vraie partie.</p>
        </Section>
        <Reader />
        <Section title="Et les règles de chess.com ?">
          <p>
            chess.com interdit tout ce qui analyse la position pendant une partie. Ce bouton ne lit pas l’échiquier et n’aide à rien : il note
            seulement l’heure. En cas de doute, pose la question à leur assistance avant de t’en servir.
          </p>
        </Section>
      </div>
    </Page>
  );
}

const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <li>
    <h3>{title}</h3>
    {children}
  </li>
);

function IPhone() {
  return (
    <ol className="steps">
      <Step title="Le raccourci qui note l’heure">
        <p>Dans l’app Raccourcis, crée un raccourci nommé « Inattention », avec trois actions dans cet ordre :</p>
        <ul>
          <li>« Date »</li>
          <li>« Formater la date », au format ISO 8601, avec l’heure</li>
          <li>« Ajouter au fichier texte », dans {FILE}</li>
        </ul>
        <p>Lance-le une fois : l’iPhone demande l’autorisation d’écrire dans le fichier.</p>
      </Step>
      <Step title="Le bouton transparent">
        <p>
          Réglages, Accessibilité, Toucher, AssistiveTouch : active-le. Pour « Toucher une fois », choisis le raccourci « Inattention ». Baisse
          ensuite l’opacité du bouton. Tu le déplaces en le faisant glisser.
        </p>
      </Step>
      <Step title="Seulement dans chess.com">
        <p>Dans Raccourcis, onglet Automatisation, crée deux automatisations « App » pour Chess, à exécuter immédiatement :</p>
        <ul>
          <li>à l’ouverture : « Régler AssistiveTouch », activé</li>
          <li>à la fermeture : « Régler AssistiveTouch », désactivé</li>
        </ul>
      </Step>
    </ol>
  );
}

function Android() {
  return (
    <ol className="steps">
      <Step title="L’app MacroDroid">
        <p>Installe MacroDroid depuis le Play Store et autorise-la à s’afficher par-dessus les autres apps. La version gratuite suffit.</p>
      </Step>
      <Step title="Le bouton qui note l’heure">
        <p>Crée une macro « Inattention » :</p>
        <ul>
          <li>déclencheur : bouton flottant (Floating Button), presque transparent</li>
          <li>
            action : écrire dans un fichier (Write to File), en mode ajout, dans {FILE}, avec le texte {'{datetime}'} suivi d’un retour à la ligne
          </li>
        </ul>
        <p>Tu déplaces le bouton en le faisant glisser.</p>
      </Step>
      <Step title="Seulement dans chess.com">
        <p>Crée deux autres macros, avec le déclencheur « application lancée ou fermée » pour Chess :</p>
        <ul>
          <li>au lancement : activer le bouton (Floating Button Configure)</li>
          <li>à la fermeture : le désactiver</li>
        </ul>
      </Step>
    </ol>
  );
}

type Report = NonNullable<ReturnType<typeof readMarks>>;

function Reader() {
  const [text, setText] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const take = (content: string): void => {
    const r = readMarks(content);
    setReport(r);
    setError(r ? null : 'Aucune heure lisible. Chaque marque doit donner la date et l’heure, avec les secondes.');
    if (r) setText('');
  };
  const file = async (f: File | undefined): Promise<void> => {
    if (!f) return;
    try {
      take(await f.text());
    } catch {
      setError('Fichier illisible. Colle plutôt son texte.');
    }
  };
  return (
    <Section title="Lire tes marques" intro="Une fois tes parties chargées et analysées. Redonne toujours le même fichier : les anciennes marques ne changent rien.">
      <div className="import">
        <label className="btn btn-primary file">
          Choisir {FILE}
          <input type="file" onChange={(e) => void file(e.target.files?.[0]).then(() => (e.target.value = ''))} />
        </label>
        <details className="figures">
          <summary>Ou coller le texte du fichier</summary>
          <label className="input">
            <span>Une marque par ligne</span>
            <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="2026-12-25T21:03:07+01:00" spellCheck={false} />
          </label>
          <Button kind="secondary" disabled={!text.trim()} onClick={() => take(text)}>
            Lire ces marques
          </Button>
        </details>
        {error && <Note tone="error">{error}</Note>}
        {report && <Result r={report} />}
      </div>
    </Section>
  );
}

function Result({ r }: { r: Report }) {
  const already = r.found.length - r.fresh.length;
  return (
    <div className="callout" role="status">
      <p>
        <strong>{r.fresh.length ? `${plural(r.fresh.length, 'erreur mise', 'erreurs mises')} de côté.` : 'Aucune nouvelle erreur à mettre de côté.'}</strong>
      </p>
      {already > 0 && <p>{plural(already, 'erreur était déjà triée', 'erreurs étaient déjà triées')}.</p>}
      {r.clean > 0 && <p>{plural(r.clean, 'marque ignorée', 'marques ignorées')} : pas de grosse erreur juste avant.</p>}
      {r.waiting > 0 && (
        <p>
          {plural(r.waiting, 'marque')} dans une partie pas encore analysée. Reviens quand l’analyse sera finie.
        </p>
      )}
      {r.unknown > 0 && (
        <>
          <p>{plural(r.unknown, 'marque')} en dehors des parties chargées. Ajoute d’abord ces parties.</p>
          <Button kind="plain" onClick={() => open({ view: 'import' })}>
            Ajouter des parties
          </Button>
        </>
      )}
      {r.fresh.length > 0 && (
        <>
          <p>Un doute ? Ouvre l’erreur pour la remettre.</p>
          <div className="examples">
            {r.fresh.slice(-4).map((id) => (
              <ErrorDiagram key={id} id={id} />
            ))}
          </div>
        </>
      )}
      <Button kind="secondary" onClick={back}>
        Terminer
      </Button>
    </div>
  );
}
