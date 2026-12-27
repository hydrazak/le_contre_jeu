import { useEffect, useMemo, useRef, useState } from 'react';
import { uiEngine } from '../../lib/engine/browser';
import { canSync, getState, playerRating, recordAnswer, saveSession, setQuiet } from '../../lib/store/app';
import { posAt, posFromFen, fenOf } from '../../lib/chess/position';
import { dateLong, num, pct, plural } from '../../lib/format';
import { BLOCK_LABEL } from '../../lib/training/labels';
import { refId } from '../../lib/training/plan';
import { resignFacts } from '../../lib/training/evidence';
import { levelOf } from '../../lib/stats/level';
import { conversionCard, drillCard, drillSide, hintFor, openingCard, type Block, type Exercise } from '../../lib/training/session';
import type { PlayoutSetup } from '../../lib/training/playout';
import { answered, type OpenGame } from '../../lib/training/run';
import { whyAttempt, whyError, whyOpening, type FoundLines } from '../../lib/training/why';
import type { Theme } from '../../lib/types';
import { ExplainError } from '../Claude';
import { Button, Meter, Page } from '../kit';
import { back, type TrainingRun } from '../nav';
import { NextDiagnosis } from '../NextDiagnosis';
import { SlipButton } from '../slips';
import { useApp, useWakeLock } from '../useApp';
import { BlunderPlayer } from './BlunderPlayer';
import { FindMove } from './FindMove';
import { PlayoutPlayer } from './PlayoutPlayer';
import { PuzzlePlayer } from './PuzzlePlayer';
import { RealGame } from './RealGame';
import { moveText, openingSpot, openingText, spotAt, turnText } from './spot';

interface Item {
  block: Block;
  x: Exercise;
  /** Rang dans le bloc, à partir de 1. */
  rank: number;
}

const cardOf = (x: Exercise): string | undefined => {
  switch (x.kind) {
    case 'revision':
      return refId(x);
    case 'ouverture':
      return openingCard(x.mistake);
    case 'finale':
      return drillCard(x.drill);
    case 'conversion':
      return conversionCard(x);
    default:
      return undefined;
  }
};

const themeOf = (x: Exercise): Theme | null =>
  x.kind === 'revision' || x.kind === 'puzzles' || x.kind === 'gaffe' ? x.theme : x.kind === 'ouverture' ? 'ouverture' : null;

export function Trainer({ run }: { run: TrainingRun }) {
  const items = useMemo(
    () => run.blocks.flatMap((block): Item[] => block.exercises.map((x, i) => ({ block, x, rank: i + 1 }))),
    [run],
  );
  const [results, setResults] = useState<Record<number, boolean>>(run.resume?.results ?? {});
  /** Réponses à jour, même quand la réponse et le passage à la suite arrivent d'un même geste. */
  const answers = useRef(results);
  const [first] = useState(() => answered(results));
  const [at, setAt] = useState(first);
  const over = at >= items.length;
  useWakeLock(!over);

  useEffect(() => {
    setQuiet(true);
    return () => setQuiet(false);
  }, []);

  /** Enregistre la séance à chaque réponse : une fermeture ou une mise à jour de l'app ne fait rien perdre. */
  const keep = (game?: OpenGame): void => {
    if (run.session) saveSession(run.session, { blocks: run.blocks, results: answers.current, ...(game && { game }) });
  };

  useEffect(() => {
    // Les exercices qui restaient ont disparu entre-temps (erreurs mises de côté) : la séance est finie.
    if (over) keep();
    // À l'ouverture seulement.
  }, []);

  const record = (ok: boolean): void => {
    const { x } = items[at];
    answers.current = { ...answers.current, [at]: ok };
    setResults(answers.current);
    recordAnswer({ kind: x.kind, theme: themeOf(x), ok, card: cardOf(x), puzzle: x.kind === 'puzzles' ? x.puzzle : undefined });
    keep();
  };

  if (over) return <Summary run={run} items={items} results={results} />;
  const { block, x, rank } = items[at];
  return (
    <Page
      className="trainer"
      close
      title={BLOCK_LABEL[x.kind]}
      aside={
        <span className="count">
          {rank}/{block.exercises.length}
        </span>
      }
    >
      <Meter value={at} max={items.length} label={`Exercice ${at + 1} sur ${items.length}`} />
      <Player
        key={at}
        x={x}
        consigne={hintFor(block, x, levelOf(playerRating()))}
        saved={at === first ? run.resume?.game : undefined}
        onProgress={keep}
        onResult={record}
        onNext={() => setAt(at + 1)}
      />
    </Page>
  );
}

interface PlayerProps<X> {
  x: X;
  consigne: string;
  /** Partie contre Stockfish laissée en cours, et sa sauvegarde à chaque coup. */
  saved?: OpenGame;
  onProgress?: (game: OpenGame) => void;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}

function Player({ x, consigne, saved, onProgress, onResult, onNext }: PlayerProps<Exercise>) {
  const end = { onResult, onNext };
  switch (x.kind) {
    case 'revision':
      return <OwnError x={x} consigne={consigne} {...end} />;
    case 'puzzles':
      return <PuzzlePlayer puzzle={x.puzzle} theme={x.theme} consigne={consigne} {...end} />;
    case 'gaffe': {
      const { games, analyses } = getState();
      return (
        <BlunderPlayer
          game={games.find((g) => g.id === x.gameId)!}
          analysis={analyses.get(x.gameId)!}
          ply={x.ply}
          blunder={x.blunder}
          consigne={consigne}
          {...end}
        />
      );
    }
    case 'ouverture':
      return <OpeningError x={x} consigne={consigne} {...end} />;
    case 'finale':
      return <DrillGame x={x} consigne={consigne} saved={saved} onProgress={onProgress} {...end} />;
    case 'conversion':
      return <Conversion x={x} consigne={consigne} saved={saved} onProgress={onProgress} {...end} />;
    case 'partie': {
      const { plan, profile } = getState();
      return (
        <RealGame
          minutes={x.minutes}
          rule={plan?.plan.regle ?? consigne}
          noQuit={profile !== null && resignFacts(profile).length > 0}
          sync={canSync()}
          {...end}
        />
      );
    }
  }
}

function OwnError({ x, consigne, onResult, onNext }: PlayerProps<Extract<Exercise, { kind: 'revision' }>>) {
  const notation = useApp((s) => s.settings.notation);
  const { games, analyses } = getState();
  const g = games.find((y) => y.id === x.gameId)!;
  const e = analyses.get(x.gameId)!.errs.find((y) => y.ply === x.ply)!;
  const start = useMemo(() => spotAt(g, x.ply), [g, x.ply]);
  const before = useMemo(() => (x.ply > 0 ? spotAt(g, x.ply - 1) : null), [g, x.ply]);
  const why = whyError(g, e, notation);
  return (
    <FindMove
      before={before}
      start={start}
      side={g.side}
      played={e.played}
      good={e.good ?? [e.best]}
      best={e.best}
      refute={e.refute}
      line={e.line}
      onResult={onResult}
      onNext={onNext}
      prompt={
        <>
          <h2>Trouve mieux que {moveText(start.fen, e.played, notation)}</h2>
          <p>
            {turnText(start.fen)}. Tu as joué ce coup le {dateLong(g.t)} contre {g.opp ? `un joueur classé ${num(g.opp)}` : 'ton adversaire'}.
          </p>
          <p className="muted">{consigne}</p>
        </>
      }
      why={why}
      attempt={(uci, reply, score, cost) => whyAttempt(g, e, uci, reply, score, cost, notation)}
      extra={
        <>
          <SlipButton gameId={g.id} ply={e.ply} />
          <ExplainError gameId={g.id} ply={e.ply} />
        </>
      }
    />
  );
}

/** Adversaire des positions à conclure : un peu plus fort que le joueur, sans l'écraser. */
const sparring = (rating: number): number => (rating > 0 ? Math.round((rating + (rating < 1200 ? 100 : 200)) / 10) * 10 : 1320);

function OpeningError({ x, onResult, onNext }: PlayerProps<Extract<Exercise, { kind: 'ouverture' }>>) {
  const notation = useApp((s) => s.settings.notation);
  const m = x.mistake;
  const start = useMemo(() => openingSpot(m), [m]);
  const [found, setFound] = useState<FoundLines>({});
  const why = useMemo(() => whyOpening(m, getState().analyses, notation, found), [m, notation, found]);

  // Les parties ne gardent pas toujours la suite de ces coups : Stockfish la calcule pendant que le joueur cherche.
  useEffect(() => {
    let live = true;
    const follow = async (uci: string, keep: (reply: string[]) => FoundLines): Promise<void> => {
      try {
        const engine = uiEngine();
        await engine.setStrength(null);
        const [best] = await engine.search({ fen: start.fen, moves: [uci] }, { nodes: 200_000, movetime: 2000 });
        if (live && best?.moves.length) setFound((f) => ({ ...f, ...keep(best.moves.slice(0, 9)) }));
      } catch {
        // Sans moteur, les commentaires se contentent du coup lui-même.
      }
    };
    if ((why?.refute.length ?? 0) < 2) void follow(m.played, (refute) => ({ refute }));
    if ((why?.line.length ?? 0) < 2) void follow(m.best, (reply) => ({ line: [m.best, ...reply] }));
    return () => {
      live = false;
    };
    // Au montage seulement : chaque exercice a sa propre instance.
  }, []);

  const best = moveText(start.fen, m.best, notation);
  return (
    <FindMove
      before={null}
      start={start}
      side={m.side}
      played={m.played}
      good={m.good}
      best={m.best}
      refute={why?.refute ?? found.refute ?? []}
      line={why?.line ?? found.line ?? [m.best]}
      onResult={onResult}
      onNext={onNext}
      prompt={
        <>
          <h2>Trouve mieux que {moveText(start.fen, m.played, notation)}</h2>
          <p>
            {openingText(m, notation)}, tu as joué ce coup {num(m.n)} fois.
          </p>
        </>
      }
      why={why}
      attempt={why && why.attempt}
      extra={
        <p className="muted">
          {best} t’évite de perdre {num(m.drop)} points de chances de gain à chaque fois. Tu marques {pct(m.score)} des points dans ces{' '}
          {num(m.n)} parties.
        </p>
      }
    />
  );
}

function DrillGame({ x, saved, onProgress, onResult, onNext }: PlayerProps<Extract<Exercise, { kind: 'finale' }>>) {
  const d = x.drill;
  const setup = useMemo(
    (): PlayoutSetup => ({ fen: d.fen, side: drillSide(d, posFromFen(d.fen)), goal: d.goal, elo: null, until: d.until }),
    [d],
  );
  return (
    <PlayoutPlayer setup={setup} title={d.titre} idea={d.idee} saved={saved} onProgress={onProgress} onResult={onResult} onNext={onNext} />
  );
}

function Conversion({ x, saved, onProgress, onResult, onNext }: PlayerProps<Extract<Exercise, { kind: 'conversion' }>>) {
  const g = getState().games.find((y) => y.id === x.gameId)!;
  const setup = useMemo(
    (): PlayoutSetup => ({
      fen: fenOf(posAt(g.moves, x.ply)),
      side: g.side,
      goal: 'gagner',
      elo: sparring(playerRating()),
      until: 'avantage',
    }),
    [g, x.ply],
  );
  return (
    <PlayoutPlayer
      setup={setup}
      title="Cette fois, gagne-la"
      idea={`Tu avais une position gagnante le ${dateLong(g.t)}, et tu n’as pas gagné. Reprends-la : échange des pièces, garde ton roi à l’abri, ne te presse pas.`}
      saved={saved}
      onProgress={onProgress}
      onResult={onResult}
      onNext={onNext}
    />
  );
}

function Summary({ run, items, results }: { run: TrainingRun; items: readonly Item[]; results: Record<number, boolean> }) {
  const state = useApp((s) => s.plan);
  const flags = useApp((s) => s.flags);
  const ok = Object.values(results).filter(Boolean).length;
  const redo = items.filter(({ x }, i) => {
    const card = cardOf(x);
    // Mise de côté pendant la séance : elle ne reviendra pas.
    return results[i] === false && card !== undefined && !flags[card]?.i;
  }).length;
  // Un autre programme a pu prendre la suite pendant la séance.
  const current = state && run.session?.plan === state.plan.id ? state : null;
  const left = current ? current.plan.seances.filter((_, i) => !current.done[i]).length : 0;
  const finished = current !== null && left === 0;
  return (
    <Page title={run.titre} close>
      <div className="summary">
        <p className="hero-number">
          {ok}
          <small> sur {items.length}</small>
        </p>
        <p className="lead">{ok === items.length ? 'Tout trouvé du premier coup.' : 'réussis du premier coup.'}</p>
        <table className="plain-table">
          <tbody>
            {run.blocks.map((b, i) => {
              const from = run.blocks.slice(0, i).reduce((s, y) => s + y.exercises.length, 0);
              const good = b.exercises.filter((_, k) => results[from + k]).length;
              return (
                <tr key={i}>
                  <th scope="row">{BLOCK_LABEL[b.type]}</th>
                  <td>
                    {good} sur {b.exercises.length}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {redo > 0 && <p>{redo === 1 ? 'La position ratée revient demain.' : `Les ${plural(redo, 'position ratée', 'positions ratées')} reviennent demain.`}</p>}
        {finished ? (
          <>
            <h2 className="title">Programme terminé</h2>
            <p>Un nouveau diagnostic fera le point sur ton niveau actuel et préparera la suite.</p>
            <NextDiagnosis />
          </>
        ) : (
          current && <p className="muted">Il reste {plural(left, 'séance')} dans ce programme.</p>
        )}
        <Button kind={finished ? 'secondary' : 'primary'} onClick={back}>
          Terminer
        </Button>
      </div>
    </Page>
  );
}
