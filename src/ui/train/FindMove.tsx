import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { uiEngine } from '../../lib/engine/browser';
import { plural } from '../../lib/format';
import { moveCost } from '../../lib/training/playout';
import type { Reason, Why } from '../../lib/training/why';
import type { Side } from '../../lib/types';
import { Board } from '../board/Board';
import type { Mark } from '../board/marks';
import { Button } from '../kit';
import { Reasons, ReasonText } from '../Reasons';
import { useAlive, useApp, useLater } from '../useApp';
import { LineBar } from './LineBar';
import { moveText, playOn, turnText, type Spot } from './spot';
import { Stage, Verdict } from './Stage';
import { errorLines, useLines, type Line } from './useLines';

type Phase = 'pose' | 'cherche' | 'verifie' | 'rate' | 'trouve' | 'solution';

/** Un coup qui coûte moins que ça vaut le meilleur : même seuil que l'imprécision. */
const CLOSE = 5;

/** « Trouve mieux que le coup joué en partie » : révisions et ouvertures. */
export function FindMove({
  before,
  start,
  side,
  played,
  good,
  best,
  refute,
  line,
  prompt,
  why,
  attempt,
  extra,
  onResult,
  onNext,
}: {
  /** Position précédente, pour voir arriver le coup adverse. */
  before: Spot | null;
  start: Spot;
  side: Side;
  played: string;
  good: readonly string[];
  best: string;
  /** Punition du coup joué, sans lui. */
  refute: readonly string[];
  /** Suite du meilleur coup, à partir de lui. */
  line: readonly string[];
  prompt: ReactNode;
  /** Les deux commentaires. Le premier est aussi montré quand le joueur rejoue la même erreur. */
  why: (Pick<Why, 'bad' | 'good' | 'odds'> & { plain?: string | null }) | null;
  /** Pourquoi un autre coup essayé ne va pas. */
  attempt: ((uci: string, reply: readonly string[], score: number, cost: number) => Reason) | null;
  /** Sous les commentaires, une fois la réponse connue. */
  extra?: ReactNode;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}) {
  const notation = useApp((s) => s.settings.notation);
  const later = useLater();
  const alive = useAlive();
  const [phase, setPhase] = useState<Phase>(before ? 'pose' : 'cherche');
  const [spot, setSpot] = useState<Spot>(before ?? start);
  /** Coup essayé et sa punition. */
  const [tried, setTried] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  /** Pourquoi le dernier coup essayé est mauvais. */
  const [fault, setFault] = useState<Reason | null>(null);
  const [hint, setHint] = useState(false);
  const [answered, setAnswered] = useState(false);

  const over = phase === 'trouve' || phase === 'solution';
  const lines: Line[] = over ? errorLines(played, refute, best, line) : phase === 'rate' ? [{ id: 'essai', name: '', tone: 'red', moves: tried }] : [];
  const suite = useLines(start, lines);

  useEffect(() => {
    if (!before) return;
    later(500, () => {
      setSpot(start);
      setPhase('cherche');
    });
    // Au montage seulement : chaque exercice a sa propre instance.
  }, []);

  const result = (ok: boolean): void => {
    if (answered) return;
    setAnswered(true);
    onResult(ok);
  };

  const found = (uci: string, text: string): void => {
    setMessage(text);
    setSpot(playOn(start, uci));
    setPhase('trouve');
    result(!hint);
    if (uci === best) suite.pick('mieux', 1);
  };

  const missed = (uci: string, text: string, reason: Reason | null, reply: readonly string[]): void => {
    setSpot(playOn(start, uci));
    setTried([uci, ...reply]);
    setMessage(text);
    setFault(reason);
    setPhase('rate');
    result(false);
    suite.pick('essai', 1);
    if (reply.length) later(600, () => suite.advance('essai', 1, 2));
  };

  const onMove = async (uci: string): Promise<void> => {
    const text = moveText(start.fen, uci, notation);
    if (good.includes(uci)) return found(uci, uci === best ? 'C’est le meilleur coup.' : 'Bon coup, aussi solide que le meilleur.');
    if (uci === played) return missed(uci, `Tu as déjà joué ${text} dans la partie.`, why?.bad ?? null, refute);
    setSpot(playOn(start, uci));
    setPhase('verifie');
    try {
      const r = await moveCost(uiEngine(), start.fen, uci);
      if (!alive.current) return;
      if (r.cost <= CLOSE) return found(uci, 'Stockfish confirme : ton coup vaut le meilleur.');
      const reply = r.reply.slice(0, 10);
      missed(uci, `Ce coup te coûte ${plural(Math.round(r.cost), 'point')} de chances de gain.`, attempt?.(uci, reply, r.score, r.cost) ?? null, reply);
    } catch {
      if (alive.current) missed(uci, `${text} ne fait pas partie des bons coups.`, null, []);
    }
  };

  const retry = (): void => {
    suite.clear();
    setSpot(start);
    setPhase('cherche');
  };
  const show = (): void => {
    result(false);
    setMessage('');
    setSpot(start);
    setPhase('solution');
    suite.pick('mieux', 0);
    later(500, () => suite.advance('mieux', 0, 1));
  };

  const marks = useMemo((): Mark[] => {
    if (phase === 'cherche') {
      const list: Mark[] = [{ kind: 'arrow', uci: played, tone: 'red' }];
      if (hint) list.push({ kind: 'ring', square: best.slice(0, 2), tone: 'blue' });
      return list;
    }
    if (phase === 'trouve' && spot.last) return [{ kind: 'ring', square: spot.last.slice(2, 4), tone: 'blue' }];
    return [];
  }, [phase, hint, played, best, spot.last]);

  const view = suite.view;
  return (
    <Stage
      board={
        <>
          <Board
            fen={(view ?? spot).fen}
            last={(view ?? spot).last}
            side={side}
            marks={view?.marks ?? marks}
            onMove={phase === 'cherche' ? (uci) => void onMove(uci) : undefined}
            label={view?.label ?? `Échiquier. ${turnText(start.fen)}. Trouve le meilleur coup.`}
          />
          <LineBar s={suite} notation={notation} />
        </>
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
            <Button kind="secondary" disabled={phase !== 'cherche' || hint} onClick={() => setHint(true)}>
              Indice
            </Button>
            <Button kind="secondary" disabled={phase !== 'cherche'} onClick={show}>
              Voir la solution
            </Button>
          </>
        )
      }
    >
      {phase === 'pose' || phase === 'cherche' ? (
        <>
          {prompt}
          {hint && <p className="muted">Joue la pièce entourée. Avec l’indice, la position reviendra demain.</p>}
        </>
      ) : phase === 'verifie' ? (
        <p className="muted writing">Stockfish vérifie ton coup…</p>
      ) : phase === 'rate' ? (
        <>
          <Verdict ok={false}>Pas ce coup-là</Verdict>
          {fault && <ReasonText reason={fault} tone="red" />}
          <p className={fault ? 'muted' : ''}>{message}</p>
        </>
      ) : (
        <>
          {phase === 'trouve' ? <Verdict ok>{message}</Verdict> : <h2>Il fallait jouer {moveText(start.fen, best, notation)}</h2>}
          {why && <Reasons why={why} />}
          {extra}
        </>
      )}
    </Stage>
  );
}
