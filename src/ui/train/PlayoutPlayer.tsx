import { useEffect, useRef, useState, type ReactNode } from 'react';
import { uiEngine } from '../../lib/engine/browser';
import { fenOf } from '../../lib/chess/position';
import { num, plural } from '../../lib/format';
import { ENGINE_MIN, Playout, type Outcome, type PlayoutSetup } from '../../lib/training/playout';
import type { OpenGame } from '../../lib/training/run';
import { Board } from '../board/Board';
import type { Mark } from '../board/marks';
import { Button, Note } from '../kit';
import { useAlive, useApp } from '../useApp';
import { moveText, turnText } from './spot';
import { Stage, Verdict } from './Stage';

/** Finale ou position gagnante à jouer jusqu'au bout contre Stockfish. */
export function PlayoutPlayer({
  setup,
  title,
  idea,
  extra,
  saved,
  onProgress,
  onResult,
  onNext,
}: {
  setup: PlayoutSetup;
  title: string;
  idea: string;
  extra?: ReactNode;
  /** Partie laissée en cours, à reprendre. */
  saved?: OpenGame;
  /** À chaque coup, tant que l'exercice n'est ni réussi ni raté. */
  onProgress?: (game: OpenGame) => void;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}) {
  const notation = useApp((s) => s.settings.notation);
  const alive = useAlive();
  const game = useRef<Playout | null>(null);
  if (!game.current || game.current.setup !== setup) {
    game.current = new Playout(setup, uiEngine());
    if (saved) game.current.resume(saved.moves);
  }
  const p = game.current;
  const [, redraw] = useState(0);
  const [busy, setBusy] = useState(true);
  const [outcome, setOutcome] = useState<Outcome>({ state: 'encours' });
  const [hint, setHint] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const clean = useRef(saved?.clean ?? true);
  const answered = useRef(false);

  const result = (ok: boolean): void => {
    if (answered.current) return;
    answered.current = true;
    onResult(ok);
  };

  /** Une fois la réponse donnée, la partie n'est plus à reprendre. */
  const keep = (): void => {
    if (!answered.current) onProgress?.({ moves: [...p.moves], clean: clean.current });
  };

  const settle = (o: Outcome): void => {
    setOutcome(o);
    if (o.state === 'encours') keep();
    if (o.state === 'reussi') result(clean.current);
    if (o.state === 'rate') {
      clean.current = false;
      result(false);
    }
  };

  /** Laisse Stockfish répondre si c'est à lui, et note la position. */
  const advance = async (): Promise<void> => {
    setBusy(true);
    try {
      if (p.myTurn()) await p.ready();
      else {
        const { outcome: o } = await p.reply();
        if (!alive.current) return;
        settle(o);
      }
    } catch {
      if (alive.current) setBroken(true);
    }
    if (!alive.current) return;
    setBusy(false);
  };

  useEffect(() => {
    void advance();
    // Au montage seulement : la suite est déclenchée par les coups.
  }, []);

  const onMove = (uci: string): void => {
    setHint(null);
    const o = p.play(uci);
    redraw((n) => n + 1);
    if (o.state !== 'encours') return settle(o);
    void advance();
  };

  const rewind = (at: number): void => {
    p.rewind(at);
    setOutcome({ state: 'encours' });
    setHint(null);
    redraw((n) => n + 1);
    void advance();
  };

  const pos = p.position();
  const fen = fenOf(pos);
  const last = p.moves.at(-1) ?? null;
  const mine = Math.ceil(p.moves.length / 2);
  const playing = outcome.state === 'encours';
  const slip = outcome.state === 'rate' ? outcome : null;
  const marks: Mark[] = hint ? [{ kind: 'arrow', uci: hint, tone: 'blue' }] : [];
  return (
    <Stage
      board={
        <Board
          fen={fen}
          last={last}
          side={setup.side}
          marks={marks}
          onMove={playing && !busy && p.myTurn() ? onMove : undefined}
          label={`Échiquier. ${turnText(fen)}. ${setup.goal === 'gagner' ? 'Gagne la position.' : 'Tiens la nulle.'}`}
        />
      }
      actions={
        playing ? (
          <>
            <Button
              kind="secondary"
              disabled={busy || !p.hint() || !!hint}
              onClick={() => {
                clean.current = false;
                setHint(p.hint());
                keep();
              }}
            >
              Indice
            </Button>
            <Button
              kind="secondary"
              onClick={() => {
                result(false);
                onNext();
              }}
            >
              Passer
            </Button>
          </>
        ) : outcome.state === 'reussi' ? (
          <Button onClick={onNext}>Continuer</Button>
        ) : (
          <>
            <Button onClick={() => rewind(slip!.at)}>Reprendre avant l’erreur</Button>
            <Button kind="secondary" onClick={onNext}>
              Continuer
            </Button>
          </>
        )
      }
    >
      {broken && <Note tone="error">Stockfish n’a pas démarré. Passe à l’exercice suivant.</Note>}
      {playing ? (
        <>
          <h2>{title}</h2>
          <p>{idea}</p>
          {extra}
          <p className="muted">
            {setup.goal === 'gagner' ? 'Objectif : gagner' : 'Objectif : tenir la nulle pendant 15 coups'} contre Stockfish{' '}
            {setup.elo === null ? 'à pleine force' : setup.elo < ENGINE_MIN ? 'affaibli, à peu près de ton niveau' : `réglé à ${num(setup.elo)}`}.{busy && p.moves.length > 0 ? ' Il réfléchit…' : ''}
          </p>
        </>
      ) : (
        <>
          <Verdict ok={outcome.state === 'reussi'}>{outcome.reason}</Verdict>
          {slip?.best ? (
            <p>
              Le tournant : il fallait jouer {moveText(fenOf(p.position(slip.at)), slip.best, notation)}. Reprends la position à ce moment.
            </p>
          ) : (
            <p className="muted">{plural(mine, 'coup joué', 'coups joués')}.</p>
          )}
        </>
      )}
    </Stage>
  );
}
