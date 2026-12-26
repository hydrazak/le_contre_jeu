import { useEffect, useMemo, useState } from 'react';
import { numberedLine, posFromFen, sideOf } from '../../lib/chess/position';
import { uiEngine } from '../../lib/engine/browser';
import { num, signed } from '../../lib/format';
import { THEME_LABEL } from '../../lib/training/labels';
import { moveCost } from '../../lib/training/playout';
import type { Puzzle } from '../../lib/training/puzzles';
import type { Theme } from '../../lib/types';
import { Board } from '../board/Board';
import type { Mark } from '../board/marks';
import { Button } from '../kit';
import { useAlive, useApp, useLater } from '../useApp';
import { moveText, playOn, turnText, type Spot } from './spot';
import { Stage, Verdict } from './Stage';

type Phase = 'pose' | 'cherche' | 'rate' | 'trouve' | 'solution' | 'demo';

export function PuzzlePlayer({
  puzzle,
  theme,
  consigne,
  onResult,
  onNext,
}: {
  puzzle: Puzzle;
  theme: Theme | null;
  consigne: string;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}) {
  const notation = useApp((s) => s.settings.notation);
  const skill = useApp((s) => s.skills[theme ?? 'calcul']?.r ?? null);
  const [levelBefore] = useState(skill);
  const later = useLater();
  const alive = useAlive();
  /** Positions après chaque coup de la solution. */
  const spots = useMemo(() => {
    const list: Spot[] = [{ fen: puzzle.fen, last: null }];
    for (const uci of puzzle.moves) list.push(playOn(list[list.length - 1], uci));
    return list;
  }, [puzzle]);
  const side = sideOf(posFromFen(spots[1].fen).turn);
  const [at, setAt] = useState(1);
  const [spot, setSpot] = useState(spots[0]);
  const [phase, setPhase] = useState<Phase>('pose');
  const [why, setWhy] = useState('');
  const [reply, setReply] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [answered, setAnswered] = useState(false);

  useEffect(() => {
    later(600, () => {
      setSpot(spots[1]);
      setPhase('cherche');
    });
  }, []);

  const result = (ok: boolean): void => {
    if (answered) return;
    setAnswered(true);
    onResult(ok);
  };

  const wrong = async (uci: string): Promise<void> => {
    const next = playOn(spots[at], uci);
    setSpot(next);
    setPhase('rate');
    setWhy('');
    setReply(null);
    result(false);
    try {
      const r = await moveCost(uiEngine(), spots[at].fen, uci);
      if (!alive.current || !r.reply.length) return;
      setWhy(`${moveText(spots[at].fen, uci, notation)} permet ${numberedLine(posFromFen(next.fen), r.reply.slice(0, 3), notation)}.`);
      setReply(r.reply[0]);
    } catch {
      // Sans moteur, l'exercice reste jouable : on ne montre simplement pas la réponse.
    }
  };

  const onMove = (uci: string): void => {
    const next = playOn(spots[at], uci);
    const mate = posFromFen(next.fen).isCheckmate();
    if (uci !== puzzle.moves[at] && !mate) return void wrong(uci);
    setSpot(next);
    setHint(false);
    if (mate || at + 1 >= puzzle.moves.length) {
      setPhase('trouve');
      result(true);
      return;
    }
    setPhase('pose');
    later(450, () => {
      setSpot(spots[at + 2]);
      setAt(at + 2);
      setPhase('cherche');
    });
  };

  const retry = (): void => {
    setReply(null);
    setSpot(spots[at]);
    setPhase('cherche');
  };

  const show = (): void => {
    result(false);
    setReply(null);
    setPhase('demo');
    setSpot(spots[at]);
    let k = at + 1;
    const step = (): void => {
      setSpot(spots[k]);
      k++;
      if (k < spots.length) later(800, step);
      else setPhase('solution');
    };
    later(500, step);
  };

  const askHint = (): void => {
    result(false);
    setHint(true);
  };

  const marks = useMemo((): Mark[] => {
    if (phase === 'cherche' && hint) return [{ kind: 'ring', square: puzzle.moves[at].slice(0, 2), tone: 'blue' }];
    if (phase === 'rate' && reply) return [{ kind: 'arrow', uci: reply, tone: 'red' }];
    if ((phase === 'trouve' || phase === 'solution') && spot.last) return [{ kind: 'ring', square: spot.last.slice(2, 4), tone: 'blue' }];
    return [];
  }, [phase, hint, reply, at, puzzle, spot.last]);

  const over = phase === 'trouve' || phase === 'solution';
  return (
    <Stage
      board={
        <Board
          fen={spot.fen}
          last={spot.last}
          side={side}
          marks={marks}
          onMove={phase === 'cherche' ? onMove : undefined}
          label={`Échiquier. ${turnText(spots[at].fen)}. Trouve le meilleur coup.`}
        />
      }
      actions={
        over ? (
          <Button onClick={onNext}>Continuer</Button>
        ) : phase === 'rate' ? (
          <>
            <Button onClick={retry}>Réessayer</Button>
            <Button kind="secondary" onClick={show}>
              Voir la solution
            </Button>
          </>
        ) : (
          <>
            <Button kind="secondary" disabled={phase !== 'cherche' || hint} onClick={askHint}>
              Indice
            </Button>
            <Button kind="secondary" disabled={phase !== 'cherche'} onClick={show}>
              Voir la solution
            </Button>
          </>
        )
      }
    >
      {phase === 'rate' ? (
        <>
          <Verdict ok={false}>Pas ce coup-là</Verdict>
          <p>{why || ' '}</p>
        </>
      ) : over ? (
        <>
          {phase === 'trouve' ? <Verdict ok>Trouvé</Verdict> : <h2>La solution</h2>}
          <p className="line">{numberedLine(posFromFen(spots[1].fen), puzzle.moves.slice(1), notation)}</p>
          <p className="muted">
            Exercice coté {num(puzzle.rating)}.
            {skill !== null && ` Ton niveau en ${theme ? `« ${THEME_LABEL[theme].toLowerCase()} »` : 'tactique'} : ${num(skill)}`}
            {skill !== null && levelBefore !== null && skill !== levelBefore && ` (${signed(skill - levelBefore)})`}
            {skill !== null && '.'}
          </p>
        </>
      ) : (
        <>
          <h2>{side === 'w' ? 'Les blancs jouent et gagnent' : 'Les noirs jouent et gagnent'}</h2>
          {at > 1 && phase === 'cherche' ? <p>Bon coup. Et maintenant ?</p> : <p className="muted">{consigne}</p>}
        </>
      )}
    </Stage>
  );
}
