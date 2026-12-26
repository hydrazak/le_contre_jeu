/** Filtres de la liste des parties, partagés avec le bilan (« voir les parties de cette ouverture »). */
import { useSyncExternalStore } from 'react';
import type { Side } from '../lib/types';

export interface GamesFilter {
  result: 'toutes' | 'gagnees' | 'perdues' | 'nulles';
  opening: { family: string; side: Side } | null;
}

let value: GamesFilter = { result: 'toutes', opening: null };
const listeners = new Set<() => void>();

export function setGamesFilter(patch: Partial<GamesFilter>): void {
  value = { ...value, ...patch };
  for (const l of listeners) l();
}

export const useGamesFilter = (): GamesFilter =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => value,
  );
