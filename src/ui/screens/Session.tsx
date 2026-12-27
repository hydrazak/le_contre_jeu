import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { getState, newGamesSince, setFilter } from '../../lib/store/app';
import { dateLong, num, plural } from '../../lib/format';
import { inReach } from '../../lib/stats/level';
import { DRILLS } from '../../lib/training/drills';
import { planIsStale } from '../../lib/training/plan';
import { PUZZLE_THEMES } from '../../lib/training/puzzles';
import { answered, exercisesOf, nextSession, reviveRun, type OpenRun } from '../../lib/training/run';
import { THEME_PLURAL } from '../../lib/training/labels';
import { dueCards, type Block } from '../../lib/training/session';
import { whyError } from '../../lib/training/why';
import type { ErrorRec, Game, Theme } from '../../lib/types';
import { blockText, makeBlocks, previewOf, useBlocks, usePuzzles } from '../blocks';
import { Diagram } from '../board/Diagram';
import { Piece } from '../board/Board';
import { IconCheck, IconNext } from '../Icons';
import { Button, Meter, Section } from '../kit';
import { goTab, open } from '../nav';
import { NextDiagnosis } from '../NextDiagnosis';
import { SortRow } from '../slips';
import { Status } from '../Status';
import { playOn, spotAt } from '../train/spot';
import { useApp } from '../useApp';
import { FilterPicker, ScreenHead } from './Head';

const nowS = (): number => Math.floor(Date.now() / 1000);

/** La séance laissée en cours à ce rang du programme, prête à reprendre. */
function useStarted(index: number): OpenRun | null {
  const plan = useApp((s) => s.plan?.plan.id);
  const saved = useApp((s) => s.runs[index]);
  const games = useApp((s) => s.games);
  const work = useApp((s) => s.work);
  return useMemo(() => {
    if (!saved || saved.plan !== plan) return null;
    const run = reviveRun(saved, games, work);
    return run.blocks.length ? run : null;
  }, [plan, saved, games, work]);
}

export function SessionScreen() {
  const state = useApp((s) => s.plan);
  const runs = useApp((s) => s.runs);
  const aside = useApp((s) => s.basis?.aside.n ?? 0);
  const notation = useApp((s) => s.settings.notation);
  const puzzles = usePuzzles();
  const [picked, setPicked] = useState<number | null>(null);
  const done = state?.done ?? {};
  const finished = Object.keys(done).length;
  // Séance terminée ou nouveau programme : on présente la suivante.
  useEffect(() => setPicked(null), [finished, state?.plan.id]);
  const count = state?.plan.seances.length ?? 0;
  const following = state ? nextSession(state.plan, done, runs) : -1;
  const index = picked !== null && picked < count ? picked : Math.max(0, following);
  const run = useStarted(index);
  const prepared = useBlocks(run ? null : index, puzzles);

  if (!state) return <Waiting />;
  const { plan } = state;
  const session = plan.seances[index];
  const complete = following < 0;
  const blocks = run?.blocks ?? prepared;
  const items = exercisesOf(blocks ?? []);
  const at = run ? answered(run.results) : 0;
  const view = items[at] && previewOf(items[at], notation);
  // Une position contre Stockfish se montre où on l'a laissée.
  const spot = view && (run?.game?.moves ?? []).reduce(playOn, { fen: view.fen, last: view.last });
  const length = session.blocs.reduce((s, b) => s + b.minutes, 0);
  const fresh = newGamesSince(plan.lastGame).length;
  const stale = planIsStale(plan, fresh, finished, nowS(), aside);
  const launch = (list: Block[], resume?: OpenRun): void =>
    open({ view: 'entrainement', run: { titre: `Séance ${index + 1}`, blocks: list, session: { plan: plan.id, index }, resume } });
  const start = (): void => {
    if (blocks) launch(blocks, run ?? undefined);
  };
  const label = run
    ? at < items.length
      ? `Reprendre à l’exercice ${at + 1}`
      : 'Voir le résultat'
    : done[index]
      ? 'Refaire la séance'
      : `Commencer, ${num(length)} min`;

  return (
    <main className="screen session">
      <ScreenHead title={`Séance ${index + 1} sur ${count}`} />
      <Status />
      {complete && (
        <div className="callout">
          <h2 className="title">Programme terminé</h2>
          <p>Un nouveau diagnostic fera le point sur ton niveau actuel et préparera la suite.</p>
          <NextDiagnosis />
        </div>
      )}
      <div className="session-grid">
        <button type="button" className="session-board" onClick={start} disabled={!blocks} aria-label={`${label}. ${view?.text ?? session.titre}`}>
          {view && spot ? (
            <Diagram fen={spot.fen} side={view.side} last={spot.last} marks={view.marks} coords label={view.text} />
          ) : (
            <div className="board board-empty" />
          )}
        </button>
        <div className="session-main">
          <h2 className="title">{session.titre}</h2>
          {run && (
            <div className="progress">
              <Meter value={at} max={items.length} label="Séance en cours" />
              <p className="muted small">
                {at > 0
                  ? `${plural(at, 'exercice fait', 'exercices faits')} sur ${num(items.length)}, ${at > 1 ? 'enregistrés' : 'enregistré'}`
                  : 'Partie en cours contre Stockfish, enregistrée'}
              </p>
            </div>
          )}
          <p>{view?.text ?? (run ? 'Il ne reste plus d’exercice dans cette séance.' : 'Je prépare les exercices…')}</p>
          <Button onClick={start} disabled={!blocks} className="wide">
            {label}
          </Button>
          <ul className="block-list">
            {(blocks ?? []).map((b, i, list) => (
              <li key={i}>
                <span>{blockText(b)}</span>
                <span className="muted">{blockState(b, at - exercisesOf(list.slice(0, i)).length)}</span>
              </li>
            ))}
          </ul>
          {run && at > 0 && at < items.length && (
            <Button kind="plain" onClick={() => launch(reviveRun({ ...run, results: {}, game: undefined }, getState().games, getState().work).blocks)}>
              Recommencer au début
            </Button>
          )}
        </div>
      </div>

      {stale && !complete && (
        <div className="callout">
          <p>
            {fresh >= 5 ? `Tu as joué ${plural(fresh, 'partie')} depuis ce programme.` : 'Ton tri a changé le bilan depuis ce programme.'} Un nouveau
            diagnostic dira ce qui a changé.
          </p>
          <Button kind="secondary" onClick={() => goTab('bilan')}>
            Voir le bilan
          </Button>
        </div>
      )}

      <Section title="Ton programme">
        <ol className="rank" aria-label="Séances du programme">
          {plan.seances.map((s, i) => {
            const open = !done[i] && runs[i]?.plan === plan.id ? runs[i] : null;
            const [made, all] = open ? [answered(open.results), exercisesOf(open.blocks).length] : [0, 1];
            const where = done[i] ? `, terminée, ${done[i].ok} sur ${done[i].n}` : open ? `, commencée, ${plural(made, 'exercice')} sur ${all}` : '';
            return (
              <li key={i}>
                <button
                  type="button"
                  className={`${i === index ? 'on' : ''} ${done[i] ? 'done' : ''} ${open ? 'started' : ''}`}
                  style={open ? ({ '--part': made / all } as CSSProperties) : undefined}
                  aria-current={i === index ? 'step' : undefined}
                  aria-label={`Séance ${i + 1} : ${s.titre}${where}`}
                  onClick={() => setPicked(i)}
                >
                  {done[i] ? <IconCheck /> : i === following ? <Piece role="pawn" color="white" /> : <span>{i + 1}</span>}
                </button>
              </li>
            );
          })}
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
        if (list.length) open({ view: 'entrainement', run: { titre, blocks: list } });
      }} />
      <p className="muted small">
        Programme établi sur {plan.scope ? plural(plan.analysed, 'partie récente', 'parties récentes') : plural(plan.analysed, 'partie analysée', 'parties analysées')}.
      </p>
    </main>
  );
}

/** Où en est un bloc : `made` exercices faits depuis son début. */
function blockState(b: Block, made: number): string {
  const n = b.exercises.length;
  return made >= n ? 'fait' : made > 0 ? `${made} sur ${n}` : `${b.minutes} min`;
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
    if (list.length) open({ view: 'entrainement', run: { titre: 'Échauffement', blocks: list } });
  };
  return (
    <Section title="En attendant" intro="L’analyse continue pendant que tu t’entraînes.">
      <Button kind="secondary" disabled={!puzzles} onClick={start}>
        T’échauffer sur dix exercices
      </Button>
    </Section>
  );
}
