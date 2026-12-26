/** Position affichée pendant un exercice, et enchaînement de coups. */
import { fenOf, movesOf, playUci, posAt, posFromFen, type Notation, numberedLine, numberedMove } from '../../lib/chess/position';
import type { RepeatedMistake } from '../../lib/stats/profile';
import type { Game } from '../../lib/types';

export interface Spot {
  fen: string;
  last: string | null;
}

export function playOn(spot: Spot, uci: string): Spot {
  const pos = posFromFen(spot.fen);
  playUci(pos, uci);
  return { fen: fenOf(pos), last: uci };
}

/** Position d'une partie avant le demi-coup `ply`. */
export const spotAt = (g: Game, ply: number): Spot => ({
  fen: fenOf(posAt(g.moves, ply)),
  last: ply > 0 ? movesOf(g.moves)[ply - 1] : null,
});

export const moveText = (fen: string, uci: string, notation: Notation): string => numberedMove(posFromFen(fen), uci, notation);

/** Position d'ouverture où le joueur répète la même erreur. */
export const openingSpot = (m: RepeatedMistake): Spot => ({
  fen: fenOf(posAt(m.path.join(' '), m.path.length)),
  last: m.path.at(-1) ?? null,
});

/** « Après 1.e4 d5 » tant que les coups tiennent sur une ligne, sinon le nom de l'ouverture. */
export const openingText = (m: RepeatedMistake, notation: Notation): string =>
  m.path.length && m.path.length <= 6 ? `Après ${numberedLine(posAt('', 0), m.path, notation)}` : m.family;

export const turnText = (fen: string): string => (posFromFen(fen).turn === 'white' ? 'Trait aux blancs' : 'Trait aux noirs');
