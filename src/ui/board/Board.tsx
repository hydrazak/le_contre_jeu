import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import { chessgroundDests } from 'chessops/compat';
import type { Side } from '../../lib/types';
import { colorOf, posFromFen, uciOf } from '../../lib/chess/position';
import { parseSquare } from 'chessops/util';
import { Ink } from './Ink';
import { cell, type Mark } from './marks';

const NONE: readonly Mark[] = [];
const ROLES = [
  ['q', 'queen', 'Dame'],
  ['r', 'rook', 'Tour'],
  ['b', 'bishop', 'Fou'],
  ['n', 'knight', 'Cavalier'],
] as const;

const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plateau jouable. `onMove` reçoit le coup en UCI ; sans lui, le plateau est en lecture seule. */
export function Board({
  fen,
  side,
  last = null,
  marks = NONE,
  onMove,
  label,
}: {
  fen: string;
  side: Side;
  last?: string | null;
  marks?: readonly Mark[];
  onMove?: (uci: string) => void;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const cg = useRef<Api | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  // Change après chaque coup : remet la position voulue même si `fen` n'a pas bougé (coup refusé).
  const [tick, setTick] = useState(0);
  const send = useRef(onMove);
  useLayoutEffect(() => {
    send.current = onMove;
  });

  useLayoutEffect(() => {
    const api = Chessground(host.current!, {
      fen,
      orientation: colorOf(side),
      coordinates: false,
      disableContextMenu: true,
      blockTouchScroll: true,
      animation: { enabled: !calm(), duration: 220 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      drawable: { enabled: false, visible: false },
      draggable: { showGhost: true },
      movable: { free: false, showDests: true },
    });
    cg.current = api;
    const redraw = new ResizeObserver(() => api.redrawAll());
    redraw.observe(host.current!);
    return () => {
      redraw.disconnect();
      api.destroy();
    };
    // Une seule création : la position est mise à jour par l'effet suivant.
  }, []);

  const playable = !!onMove && !promotion;
  useLayoutEffect(() => {
    const pos = posFromFen(fen);
    const played = (from: Key, to: Key): void => {
      const piece = pos.board.get(parseSquare(from)!);
      const lastRank = to[1] === '8' || to[1] === '1';
      if (piece?.role === 'pawn' && lastRank) {
        setPromotion({ from, to });
        return;
      }
      // Roque : le plateau indique la tour ou la case d'arrivée du roi, l'app garde la case du roi.
      send.current?.(uciOf(pos, { from: parseSquare(from)!, to: parseSquare(to)! }));
      setTick((t) => t + 1);
    };
    cg.current!.set({
      fen: fen.split(' ')[0],
      orientation: colorOf(side),
      turnColor: pos.turn,
      check: pos.isCheck() ? pos.turn : false,
      lastMove: last ? [last.slice(0, 2) as Key, last.slice(2, 4) as Key] : undefined,
      movable: playable
        ? { color: pos.turn, dests: chessgroundDests(pos), events: { after: played } }
        : { color: undefined, dests: new Map() },
    });
    if (!playable) cg.current!.selectSquare(null);
  }, [fen, side, last, playable, tick]);

  useEffect(() => setPromotion(null), [fen]);

  const choose = (role: string | null): void => {
    const p = promotion!;
    setPromotion(null);
    setTick((t) => t + 1);
    if (role) send.current?.(`${p.from}${p.to}${role}`);
  };

  return (
    <div className="board" role="group" aria-label={label}>
      <div className="cg-wrap" ref={host} />
      <Ink side={side} marks={marks} coords />
      {promotion && (
        <div className="promotion" onClick={() => choose(null)}>
          <div
            className="promotion-choice cg-wrap"
            style={{ left: `${cell(parseSquare(promotion.to)! & 7, side).x * 12.5}%`, [promotesUp(promotion.to, side) ? 'top' : 'bottom']: 0 }}
          >
            {ROLES.map(([code, role, name]) => (
              <button key={code} type="button" aria-label={name} onClick={() => choose(code)}>
                <Piece role={role} color={promotion.to[1] === '8' ? 'white' : 'black'} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const promotesUp = (to: string, side: Side): boolean => (to[1] === '8') === (side === 'w');

/** Pièce seule, dessinée avec la même feuille de style que le plateau. */
export function Piece({ role, color }: { role: string; color: 'white' | 'black' }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = document.createElement('piece');
    el.className = `${color} ${role}`;
    host.current?.replaceChildren(el);
  }, [role, color]);
  return <span className="piece-box cg-wrap" ref={host} aria-hidden="true" />;
}
