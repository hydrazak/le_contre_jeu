/** Petites briques autour de chessops : positions, coups, notation. */
import { Chess, castlingSide, normalizeMove } from 'chessops/chess';
import { makeFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import type { Board } from 'chessops/board';
import type { Color, Move, NormalMove, Role } from 'chessops/types';
import { isNormal } from 'chessops/types';
import { kingCastlesTo, makeUci, parseUci } from 'chessops/util';
import type { Phase, Side } from '../types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 99 };

export const colorOf = (side: Side): Color => (side === 'w' ? 'white' : 'black');
export const sideOf = (color: Color): Side => (color === 'white' ? 'w' : 'b');
export const otherSide = (side: Side): Side => (side === 'w' ? 'b' : 'w');
/** Camp au trait avant le demi-coup `ply`. */
export const sideAt = (ply: number): Side => (ply % 2 === 0 ? 'w' : 'b');

export function posFromFen(fen: string): Chess {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export const fenOf = (pos: Chess): string => makeFen(pos.toSetup());
export const epdOf = (pos: Chess): string => makeFen(pos.toSetup(), { epd: true });

/** UCI standard : le petit roque blanc s'écrit e1g1 (chessops écrit e1h1). */
export function uciOf(pos: Chess, move: Move): string {
  const side = castlingSide(pos, move);
  if (side && isNormal(move)) return makeUci({ from: move.from, to: kingCastlesTo(pos.turn, side) });
  return makeUci(move);
}

/** Lit un coup UCI et vérifie sa légalité. */
export function legalMove(pos: Chess, uci: string): NormalMove | null {
  const raw = parseUci(uci);
  if (!raw || !isNormal(raw)) return null;
  const move = normalizeMove(pos, raw) as NormalMove;
  return pos.isLegal(move) ? move : null;
}

/** Joue un coup UCI sur `pos` (modifiée en place). */
export function playUci(pos: Chess, uci: string): NormalMove {
  const move = legalMove(pos, uci);
  if (!move) throw new Error(`coup illégal ${uci} dans ${fenOf(pos)}`);
  pos.play(move);
  return move;
}

/** Rejoue un coup d'une partie importée : sa légalité est déjà vérifiée, et la revérifier coûte dix fois plus cher. */
export function replay(pos: Chess, uci: string): void {
  pos.play(normalizeMove(pos, parseUci(uci)!));
}

/** Position atteinte après `n` demi-coups d'une partie. */
export function posAt(moves: string, n: number): Chess {
  const pos = Chess.default();
  if (n > 0) for (const uci of moves.split(' ').slice(0, n)) playUci(pos, uci);
  return pos;
}

export const movesOf = (moves: string): string[] => (moves ? moves.split(' ') : []);

/** Convertit une ligne UCI en SAN international ; s'arrête au premier coup illégal. */
export function lineToSan(pos: Chess, ucis: readonly string[]): string[] {
  const p = pos.clone();
  const out: string[] = [];
  for (const uci of ucis) {
    const move = legalMove(p, uci);
    if (!move) break;
    out.push(makeSanAndPlay(p, move));
  }
  return out;
}

export type Notation = 'fr' | 'en' | 'fig';

const FR: Record<string, string> = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C' };
const FIG: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };

/** Nf3 → Cf3 (français) ou ♘f3 (figurines). Les roques et les pions ne changent pas. */
export function localSan(san: string, notation: Notation): string {
  if (notation === 'en') return san;
  const map = notation === 'fr' ? FR : FIG;
  return san.replace(/[KQRBN]/g, (c) => map[c] ?? c);
}

/** « 14.Cxe5 dxe5 15.Dh5 » ou « 14…Cxe5 15.dxe5 » selon le camp au trait. */
export const numberedLine = (pos: Chess, ucis: readonly string[], notation: Notation): string => numberedMoves(pos, ucis, notation).join(' ');

/** La même, coup par coup. */
export function numberedMoves(pos: Chess, ucis: readonly string[], notation: Notation): string[] {
  let n = pos.fullmoves;
  let white = pos.turn === 'white';
  const parts: string[] = [];
  lineToSan(pos, ucis).forEach((san, i) => {
    const s = localSan(san, notation);
    if (white) parts.push(`${n}.${s}`);
    else {
      parts.push(i === 0 ? `${n}…${s}` : s);
      n++;
    }
    white = !white;
  });
  return parts;
}

/** Un seul coup numéroté : « 14.Cxe5 » ou « 14…Cxe5 ». */
export const numberedMove = (pos: Chess, uci: string, notation: Notation): string =>
  numberedLine(pos, [uci], notation);

export function material(board: Board, color: Color): number {
  return (
    board.pieces(color, 'pawn').size() +
    3 * (board.pieces(color, 'knight').size() + board.pieces(color, 'bishop').size()) +
    5 * board.pieces(color, 'rook').size() +
    9 * board.pieces(color, 'queen').size()
  );
}

const OPENING_PLIES = 24;

/** Ouverture : 12 premiers coups. Finale : au plus 6 pièces hors rois et pions (définition de Lichess). */
export function phaseOf(pos: Chess, ply: number): Phase {
  const pieces = pos.board.occupied.size() - pos.board.pawn.size() - pos.board.king.size();
  if (pieces <= 6) return 'finale';
  return ply < OPENING_PLIES ? 'ouverture' : 'milieu';
}

export type FinaleKind = 'pions' | 'tours' | 'legeres' | 'dames' | 'mixte';

/** Nature d'une finale, pour savoir laquelle travailler. */
export function finaleKind(board: Board): FinaleKind {
  const q = board.queen.nonEmpty();
  const r = board.rook.nonEmpty();
  const m = board.knight.union(board.bishop).nonEmpty();
  if (!q && !r && !m) return 'pions';
  if (r && !q && !m) return 'tours';
  if (m && !q && !r) return 'legeres';
  if (q && !r && !m) return 'dames';
  return 'mixte';
}
