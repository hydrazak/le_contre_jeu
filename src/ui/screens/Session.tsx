import { useEffect, useMemo, useState } from 'react';
import { newGamesSince, setFilter } from '../../lib/store/app';
import { dateLong, num, plural } from '../../lib/format';
import { inReach } from '../../lib/stats/level';
import { DRILLS } from '../../lib/training/drills';
import { planIsStale } from '../../lib/training/plan';
import { PUZZLE_THEMES } from '../../lib/training/puzzles';
import { THEME_PLURAL } from '../../lib/training/labels';
import { dueCards } from '../../lib/training/session';
import { whyError } from '../../lib/training/why';
import type { ErrorRec, Game, Theme } from '../../lib/types';
import { blockText, makeBlocks, previewOf, useBlocks, usePuzzles } from '../blocks';
import { Diagram } from '../board/Diagram';
import { Piece } from '../board/Board';
import { IconCheck, IconNext } from '../Icons';
import { Button, Section } from '../kit';
import { goTab, open, useNav } from '../nav';
import { SortRow } from '../slips';
import { Status } from '../Status';
import { spotAt } from '../train/spot';
import { useApp } from '../useApp';
import { FilterPicker, ScreenHead } from './Head';

const nowS = (): number => Math.floor(Date.now() / 1000);

export function SessionScreen() {
  const state = useApp((s) => s.plan);
  const profile = useApp((s) => s.profile);
  const notation = useApp((s) => s.settings.notation);
  const minutes = useApp((s) => s.settings.minutes);
  const puzzles = usePuzzles();
  const { paused } = useNav();
  const [picked, setPicked] = useState<number | null>(null);
  const done = state?.done ?? {};
  const finished = Object.keys(done).length;
  // Séance terminée ou nouveau programme : on présente la suivante.
  useEffect(() => setPicked(null), [finished, state?.plan.id]);
  const count = state?.plan.seances.length ?? 0;
  const following = state ? state.plan.seances.findIndex((_, i) => !done[i]) : -1;
  const index = picked !== null && picked < count ? picked : Math.max(0, following);
  const blocks = useBlocks(index, puzzles);

  if (!state) return <Waiting />;
  const { plan } = state;
  const session = plan.seances[index];
  const complete = following < 0;
  const first = blocks?.[0]?.exercises[0];
  const view = first && previewOf(first, notation);
  const length = session.blocs.reduce((s, b) => s + b.minutes, 0);
  const fresh = newGamesSince(plan.lastGame).length;
  const aside = profile?.aside.n ?? 0;
  const stale = planIsStale(plan, fresh, finished, nowS(), aside);
  const resume = paused && paused.index === index ? paused : null;
  const start = (): void => {
    if (resume) open({ view: 'entrainement', run: resume });
    else if (blocks) open({ view: 'entrainement', run: { titre: `Séance ${index + 1}`, blocks, index } });
  };

  return (
    <main className="screen session">
      <ScreenHead title={`Séance ${index + 1} sur ${count}`} />
      <Status />
      <div className="session-grid">
        <button type="button" className="session-board" onClick={start} disabled={!blocks && !resume} aria-label={`Commencer : ${view?.text ?? session.titre}`}>
          {view ? (
            <Diagram fen={view.fen} side={view.side} last={view.last} marks={view.marks} coords label={view.text} />
          ) : (
            <div className="board board-empty" />
          )}
        </button>
        <div className="session-main">
          <h2 className="title">{session.titre}</h2>
          <p>{view?.text ?? 'Je prépare les exercices…'}</p>
          <Button onClick={start} disabled={!blocks && !resume} className="wide">
            {resume ? `Reprendre à l’exercice ${resume.resume!.at + 1}` : done[index] ? 'Refaire la séance' : `Commencer, ${num(length)} min`}
          </Button>
          <ul className="block-list">
            {(blocks ?? []).map((b, i) => (
              <li key={i}>
                <span>{blockText(b)}</span>
                <span className="muted">{session.blocs[i]?.minutes ?? minutes} min</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {(stale || complete) && (
        <div className="callout">
          <p>
            {complete
              ? 'Tu as terminé ce programme.'
              : fresh >= 5
                ? `Tu as joué ${plural(fresh, 'partie')} depuis ce programme.`
                : 'Ton tri a changé le bilan depuis ce programme.'}{' '}
            Un nouveau diagnostic dira ce qui a changé.
          </p>
          <Button kind="secondary" onClick={() => goTab('bilan')}>
            Voir le bilan
          </Button>
        </div>
      )}

      <Section title="Ton programme">
        <ol className="rank" aria-label="Séances du programme">
          {plan.seances.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                className={`${i === index ? 'on' : ''} ${done[i] ? 'done' : ''}`}
                aria-current={i === index ? 'step' : undefined}
                aria-label={`Séance ${i + 1} : ${s.titre}${done[i] ? `, terminée, ${done[i].ok} sur ${done[i].n}` : ''}`}
                onClick={() => setPicked(i)}
              >
                {done[i] ? <IconCheck /> : i === following ? <Piece role="pawn" color="white" /> : <span>{i + 1}</span>}
              </button>
            </li>
          ))}
          <li>
            <button type="button" className={complete ? 'on' : ''} aria-label="Nouveau diagnostic" onClick={() => goTab('bilan')}>
              <Piece role="queen" color="white" />
            </button>
          </li>
        </ol>
        <p className="muted">
          {finished === 0
            ? 'Sept séances, à ton rythme. La dame : un nouveau diagnostic.'
            : `${plural(finished, 'séance terminée', 'séances terminées')}. Au bout, un nouveau diagnostic.`}
        </p>
        <div className="rule-box">
          <h3>La règle à tenir en partie</h3>
          <p className="rule">{plan.regle}</p>
        </div>
      </Section>

      <FreeTraining ready={puzzles !== null} start={(titre, theme, type) => {
        const list = makeBlocks({ titre, blocs: [{ type, theme, minutes: 10, consigne: type === 'puzzles' ? 'Calcule toute la suite avant de jouer.' : 'Prends le temps de chercher.' }] }, puzzles ?? [], `libre:${Date.now()}`);
        if (list.length) open({ view: 'entrainement', run: { titre, blocks: list, index: null } });
      }} />
      {profile && <p className="muted small">Programme établi sur {plural(plan.analysed, 'partie analysée', 'parties analysées')}.</p>}
    </main>
  );
}

function FreeTraining({ start, ready }: { ready: boolean; start: (titre: string, theme: Theme | null, type: 'puzzles' | 'revision' | 'gaffe') => void }) {
  const cards = useApp((s) => s.cards);
  const profile = useApp((s) => s.profile);
  const work = useApp((s) => s.work);
  const due = dueCards({ cards, analyses: work, now: nowS() }).length;
  const weak = (profile?.themes ?? []).filter((t) => PUZZLE_THEMES.includes(t.theme) && t.theme !== 'calcul').slice(0, 4);
  return (
    <Section title="En plus du programme">
      <ul className="link-list">
        <li>
          <SortRow />
        </li>
        <li>
          <button type="button" disabled={!ready} onClick={() => start('Révisions', null, 'revision')}>
            <span>
              Rejouer mes erreurs
              <small>{due ? `${plural(due, 'position')} à revoir aujourd’hui` : 'Aucune révision en retard : de nouvelles positions'}</small>
            </span>
            <IconNext />
          </button>
        </li>
        <li>
          <button type="button" disabled={!ready} onClick={() => start('Sûr ou gaffe ?', null, 'gaffe')}>
            <span>
              Sûr ou gaffe ?<small>Juger un coup avant de le jouer</small>
            </span>
            <IconNext />
          </button>
        </li>
        <li>
          <button type="button" onClick={() => open({ view: 'finales' })}>
            <span>
              Finales à connaître<small>{num(DRILLS.length)} positions contre Stockfish</small>
            </span>
            <IconNext />
          </button>
        </li>
      </ul>
      <h3>Exercices par motif</h3>
      <div className="chips">
        {weak.map((t) => (
          <button key={t.theme} type="button" disabled={!ready} onClick={() => start(THEME_PLURAL[t.theme], t.theme, 'puzzles')}>
            {THEME_PLURAL[t.theme]}
          </button>
        ))}
        <button type="button" disabled={!ready} onClick={() => start('Exercices variés', null, 'puzzles')}>
          Tous les motifs
        </button>
      </div>
    </Section>
  );
}

/** La plus grosse erreur trouvée jusqu'ici : montre tout de suite à quoi sert l'analyse. */
function useWorst(): { g: Game; e: ErrorRec } | null {
  const games = useApp((s) => s.games);
  const work = useApp((s) => s.work);
  const level = useApp((s) => s.profile?.level ?? 'avance');
  return useMemo(() => {
    let worst: { g: Game; e: ErrorRec } | null = null;
    for (const g of games) {
      for (const e of work.get(g.id)?.errs ?? []) {
        if (e.side === g.side && e.best !== e.played && (!worst || e.drop > worst.e.drop) && inReach(level, g, e)) worst = { g, e };
      }
    }
    return worst;
  }, [games, work, level]);
}

/** Pas encore assez de parties analysées pour un programme. */
function Waiting() {
  const profile = useApp((s) => s.profile);
  const filter = useApp((s) => s.filter);
  const games = useApp((s) => s.games.length);
  const notation = useApp((s) => s.settings.notation);
  const worst = useWorst();
  const few = profile !== null && profile.games < 10;
  const analysed = profile?.analysed ?? 0;
  const spot = worst && spotAt(worst.g, worst.e.ply);
  return (
    <main className="screen session">
      <ScreenHead title="Ta première séance" />
      <Status />
      <h2 className="title">{few ? 'Il faut dix parties pour un programme' : 'Je lis tes parties'}</h2>
      {few ? (
        <>
          <p>
            Tu en as {num(profile.games)} dans cette cadence{filter !== 'toutes' && games > profile.games ? `, ${num(games)} toutes cadences confondues` : ''}.
          </p>
          {filter !== 'toutes' && games >= 10 && <Button onClick={() => setFilter('toutes')}>Étudier toutes les cadences</Button>}
        </>
      ) : (
        <p>Le programme arrive à la dixième partie analysée : {num(Math.min(10, analysed))} sur 10. Les plus récentes passent d’abord.</p>
      )}
      <FilterPicker />
      {worst && spot && (
        <Section title="Ta plus grosse erreur, pour l’instant">
          <div className="session-grid">
            <button type="button" className="session-board" onClick={() => open({ view: 'partie', id: worst.g.id, ply: worst.e.ply })}>
              <Diagram
                key={`${worst.g.id}:${worst.e.ply}`}
                {...spot}
                side={worst.g.side}
                coords
                marks={[
                  { kind: 'arrow', uci: worst.e.best, tone: 'blue' },
                  { kind: 'arrow', uci: worst.e.played, tone: 'red' },
                ]}
                label={whyError(worst.g, worst.e, notation).bad.text}
              />
            </button>
            <div className="session-main">
              <p>{whyError(worst.g, worst.e, notation).bad.text}</p>
              <p className="muted">
                En rouge, ton coup. En bleu, le meilleur. Partie du {dateLong(worst.g.t)}
                {worst.g.opp > 0 && ` contre ${num(worst.g.opp)}`}.
              </p>
            </div>
          </div>
        </Section>
      )}
      {profile && games > 0 && <Warmup />}
    </main>
  );
}

/** De quoi s'occuper en attendant : des exercices qui ne dépendent pas de l'analyse. */
function Warmup() {
  const puzzles = usePuzzles();
  const start = (): void => {
    const list = makeBlocks(
      { titre: 'Échauffement', blocs: [{ type: 'puzzles', theme: null, minutes: 10, consigne: 'Calcule toute la suite avant de jouer.' }] },
      puzzles ?? [],
      `echauffement:${Date.now()}`,
    );
    if (list.length) open({ view: 'entrainement', run: { titre: 'Échauffement', blocks: list, index: null } });
  };
  return (
    <Section title="En attendant" intro="L’analyse continue pendant que tu t’entraînes.">
      <Button kind="secondary" disabled={!puzzles} onClick={start}>
        T’échauffer sur dix exercices
      </Button>
    </Section>
  );
}
