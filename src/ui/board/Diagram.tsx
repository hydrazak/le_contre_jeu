import { useLayoutEffect, useRef } from 'react';
import { parseSquare } from 'chessops/util';
import type { Side } from '../../lib/types';
import { posFromFen } from '../../lib/chess/position';
import { Ink } from './Ink';
import { cell, type Mark } from './marks';

const NONE: readonly Mark[] = [];

/** Diagramme fixe : même dessin que le plateau jouable, sans en charger le code d'interaction. */
export function Diagram({
  fen,
  side,
  last = null,
  marks = NONE,
  coords = false,
  label,
}: {
  fen: string;
  side: Side;
  last?: string | null;
  marks?: readonly Mark[];
  coords?: boolean;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const board = document.createElement('cg-board');
    const place = (tag: string, className: string, square: number): void => {
      const el = document.createElement(tag);
      const { x, y } = cell(square, side);
      el.className = className;
      el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
      board.append(el);
    };
    if (last) for (const name of [last.slice(0, 2), last.slice(2, 4)]) place('square', 'last-move', parseSquare(name) ?? 0);
    for (const [square, piece] of posFromFen(fen).board) place('piece', `${piece.color} ${piece.role}`, square);
    host.current?.replaceChildren(board);
  }, [fen, side, last]);
  return (
    <div className="board" role="img" aria-label={label}>
      <div className="cg-wrap" ref={host} />
      <Ink side={side} marks={marks} coords={coords} />
    </div>
  );
}
