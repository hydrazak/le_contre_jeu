import { useEffect, useMemo, useState } from 'react';
import type { Mark } from '../board/marks';
import { playOn, type Spot } from './spot';

/** Une suite de coups à parcourir sur l'échiquier de l'exercice. */
export interface Line {
  id: 'mien' | 'mieux' | 'essai';
  name: string;
  tone: 'red' | 'blue';
  moves: readonly string[];
}

/** Le coup joué et sa punition, puis le meilleur coup et sa suite. */
export const errorLines = (played: string, refute: readonly string[], best: string, line: readonly string[]): Line[] => [
  ...(refute.length ? [{ id: 'mien', name: 'Mon coup', tone: 'red', moves: [played, ...refute] } as const] : []),
  { id: 'mieux', name: 'Meilleur coup', tone: 'blue', moves: line[0] === best ? line : [best] },
];

/** Positions successives. Une suite illisible s'arrête au dernier coup valable. */
function walk(start: Spot, moves: readonly string[]): Spot[] {
  const out = [start];
  for (const uci of moves) {
    try {
      out.push(playOn(out[out.length - 1], uci));
    } catch {
      break;
    }
  }
  return out;
}

export type Lines = ReturnType<typeof useLines>;

/** Suite affichée et rang du coup montré (0 : position de départ). Les flèches du clavier avancent et reculent. */
export function useLines(start: Spot, lines: readonly Line[]) {
  const [at, setAt] = useState<{ id: Line['id']; n: number } | null>(null);
  const line = (at && lines.find((l) => l.id === at.id)) ?? null;
  const key = line?.moves.join(' ');
  const spots = useMemo(() => (line ? walk(start, line.moves) : null), [start, key]);
  const last = spots ? spots.length - 1 : 0;
  const n = at && spots ? Math.min(last, at.n) : 0;

  const step = (by: number): void => setAt((a) => a && { ...a, n: Math.max(0, Math.min(last, Math.min(last, a.n) + by)) });

  useEffect(() => {
    if (!line) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return {
    start,
    lines,
    line,
    n,
    last,
    step,
    pick: (id: Line['id'], to: number): void => setAt({ id, n: to }),
    /** Avance tout seul, sauf si le joueur a déjà bougé dans la suite. */
    advance: (id: Line['id'], from: number, to: number): void => setAt((a) => (a?.id === id && a.n === from ? { id, n: to } : a)),
    clear: (): void => setAt(null),
    /** Ce que l'échiquier doit montrer, ou null hors d'une suite. */
    view:
      line && spots
        ? { ...spots[n], marks: [{ kind: 'arrow', uci: line.moves[Math.max(0, n - 1)], tone: line.tone }] satisfies Mark[], label: `Échiquier, coup ${n} de la suite.` }
        : null,
  };
}
