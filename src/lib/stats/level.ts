/** Ce qu'on peut demander à un joueur selon son classement : à 500, inutile de faire calculer cinq coups. */
import { balance, lastingGain, pieceBalance, walk } from '../chess/motifs';
import { posAt } from '../chess/position';
import { mateIn } from '../chess/score';
import type { ErrorRec, Game } from '../types';

export type Level = 'debutant' | 'intermediaire' | 'avance';

/** Classements chess.com. Sans classement connu, rien n'est filtré. */
export const levelOf = (rating: number): Level => (rating <= 0 ? 'avance' : rating < 800 ? 'debutant' : rating < 1200 ? 'intermediaire' : 'avance');

/** Nombre de coups qu'on peut demander de voir d'avance. */
const REACH: Record<Level, number> = { debutant: 2, intermediaire: 3, avance: Infinity };

const known = new WeakMap<ErrorRec, number | null>();

function measure(g: Game, e: ErrorRec): number | null {
  if (!e.way) return null;
  const mine = e.way === 'rate';
  if (e.theme === 'mat' || e.theme === 'couloir') {
    const m = mateIn(mine ? e.before : e.after);
    return m === null ? null : Math.max(1, Math.abs(m));
  }
  if (e.theme === 'roi' || e.theme === 'promotion') return null;
  const before = posAt(g.moves, e.ply);
  const steps = mine ? walk(before, e.line) : walk(posAt(g.moves, e.ply + 1), e.refute);
  if (!steps.length) return null;
  const winner = steps[0].before.turn;
  const gain =
    lastingGain(steps, balance(before.board, winner), 8, e.theme === 'pion' ? 1 : 2) ??
    lastingGain(steps, pieceBalance(before.board, winner), 8, 2, pieceBalance);
  return gain ? gain.at / 2 + 1 : null;
}

/**
 * Nombre de coups à voir d'avance pour comprendre l'erreur : 1 quand la pièce se prend tout de suite, ou pour un mat
 * en un coup. null : rien de concret à voir (coup passif, attaque diffuse). Les analyses anciennes ne le donnent pas.
 */
export function depthOf(g: Game, e: ErrorRec): number | null {
  if (e.depth !== undefined) return e.depth;
  let d = known.get(e);
  if (d === undefined) known.set(e, (d = measure(g, e)));
  return d;
}

/** L'erreur vaut-elle un exercice à ce niveau ? */
export function inReach(level: Level, g: Game, e: ErrorRec): boolean {
  if (level === 'avance') return true;
  const d = depthOf(g, e);
  return d === null ? level === 'intermediaire' : d <= REACH[level];
}
