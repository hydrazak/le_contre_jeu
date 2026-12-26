import { useMemo, useState } from 'react';
import { movesOf } from '../../lib/chess/position';
import { winPct } from '../../lib/chess/score';
import { pct } from '../../lib/format';
import { whyError } from '../../lib/training/why';
import type { Game, GameAnalysis } from '../../lib/types';
import { Board } from '../board/Board';
import type { Mark } from '../board/marks';
import { ExplainError } from '../Claude';
import { Button } from '../kit';
import { Reasons } from '../Reasons';
import { SlipButton } from '../slips';
import { useApp, useLater } from '../useApp';
import { LineBar } from './LineBar';
import { moveText, playOn, spotAt } from './spot';
import { Stage, Verdict } from './Stage';
import { errorLines, useLines } from './useLines';

/** « Sûr ou gaffe ? » : juger un coup avant de le jouer, sur mes propres parties. */
export function BlunderPlayer({
  game,
  analysis,
  ply,
  blunder,
  consigne,
  onResult,
  onNext,
}: {
  game: Game;
  analysis: GameAnalysis;
  ply: number;
  blunder: boolean;
  consigne: string;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}) {
  const notation = useApp((s) => s.settings.notation);
  const later = useLater();
  const start = useMemo(() => spotAt(game, ply), [game, ply]);
  const uci = movesOf(game.moves)[ply];
  const error = blunder ? analysis.errs.find((e) => e.ply === ply) : undefined;
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [spot, setSpot] = useState(start);
  const suite = useLines(start, answer !== null && error ? errorLines(uci, error.refute, error.best, error.line) : []);

  const say = (safe: boolean): void => {
    setAnswer(safe);
    onResult(safe === !blunder);
    if (error?.refute.length) {
      suite.pick('mien', 0);
      later(250, () => suite.advance('mien', 0, 1));
      later(1000, () => suite.advance('mien', 1, 2));
      return;
    }
    later(250, () => setSpot(playOn(start, uci)));
  };

  const marks: Mark[] = answer === null ? [{ kind: 'arrow', uci, tone: 'ink' }] : [];
  const view = suite.view;
  const sign = game.side === 'w' ? 1 : -1;
  const text = moveText(start.fen, uci, notation);
  const why = error && whyError(game, error, notation);
  return (
    <Stage
      board={
        <>
          <Board
            fen={(view ?? spot).fen}
            last={(view ?? spot).last}
            side={game.side}
            marks={view?.marks ?? marks}
            label={view?.label ?? `Échiquier. Coup envisagé : ${text}. Est-il sûr ?`}
          />
          <LineBar s={suite} notation={notation} />
        </>
      }
      actions={
        answer === null ? (
          <>
            <Button onClick={() => say(true)}>Sûr</Button>
            <Button kind="danger" onClick={() => say(false)}>
              Gaffe
            </Button>
          </>
        ) : (
          <Button onClick={onNext}>Continuer</Button>
        )
      }
    >
      {answer === null ? (
        <>
          <h2>Tu envisages {text}</h2>
          <p>Sûr ou gaffe ? Cherche ce que l’adversaire peut répondre.</p>
          <p className="muted">{consigne}</p>
        </>
      ) : (
        <>
          <Verdict ok={answer === !blunder}>
            {answer === !blunder ? (blunder ? 'Oui, c’est une gaffe' : 'Oui, le coup est sûr') : blunder ? 'Non, c’est une gaffe' : 'Non, le coup est sûr'}
          </Verdict>
          {why ? (
            <>
              <Reasons why={why} />
              <SlipButton gameId={game.id} ply={ply} />
              <ExplainError gameId={game.id} ply={ply} />
            </>
          ) : (
            <p>
              Stockfish ne trouve rien contre {text} : tes chances de gain restent à {pct(winPct(sign * analysis.ev[ply + 1]))}.
            </p>
          )}
        </>
      )}
    </Stage>
  );
}
