/** Navigation : cinq onglets, et des écrans empilés par-dessus (partie, entraînement, réglages…). */
import { useSyncExternalStore } from 'react';
import { inClaude } from '../lib/platform';
import type { Block } from '../lib/training/session';

export type Tab = 'seance' | 'bilan' | 'parties' | 'progres' | 'coach';

export interface TrainingRun {
  titre: string;
  blocks: Block[];
  /** Rang de la séance dans le programme, null pour un entraînement libre. */
  index: number | null;
  /** Séance interrompue : exercice en cours et réponses déjà données. */
  resume?: { at: number; results: Record<number, boolean> };
}

export type Overlay =
  | { view: 'partie'; id: string; ply?: number }
  | { view: 'entrainement'; run: TrainingRun }
  | { view: 'finales' }
  | { view: 'tri' }
  | { view: 'bouton' }
  | { view: 'import' }
  | { view: 'reglages' };

interface Nav {
  tab: Tab;
  stack: readonly Overlay[];
  paused: TrainingRun | null;
}

let nav: Nav = { tab: 'seance', stack: [], paused: null };
const listeners = new Set<() => void>();
const set = (next: Nav): void => {
  nav = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useNav = (): Nav => useSyncExternalStore(subscribe, () => nav);

/** Le bouton retour du téléphone ferme l'écran du dessus (app installée seulement). */
const withHistory = (): boolean => !inClaude();

export function goTab(tab: Tab): void {
  const depth = nav.stack.length;
  set({ ...nav, tab, stack: [] });
  if (depth && withHistory()) history.go(-depth);
  window.scrollTo(0, 0);
}

export function open(overlay: Overlay): void {
  set({ ...nav, stack: [...nav.stack, overlay] });
  if (withHistory()) history.pushState({ depth: nav.stack.length }, '');
}

/** Remplace l'écran du dessus, sans ajouter d'étape au retour. */
export function swap(overlay: Overlay): void {
  set({ ...nav, stack: [...nav.stack.slice(0, -1), overlay] });
}

/** Garde une séance entamée, pour la reprendre plus tard. */
export function pause(run: TrainingRun | null): void {
  if (run !== nav.paused) set({ ...nav, paused: run });
}

export function back(): void {
  if (!nav.stack.length) return;
  if (withHistory()) history.back();
  else set({ ...nav, stack: nav.stack.slice(0, -1) });
}

export function startNav(): void {
  if (withHistory()) {
    history.replaceState({ depth: 0 }, '');
    window.addEventListener('popstate', (e) => {
      const depth = (e.state as { depth?: number } | null)?.depth ?? 0;
      if (depth < nav.stack.length) set({ ...nav, stack: nav.stack.slice(0, depth) });
    });
  }
  // Sur claude.ai, la page peut être rechargée par une mise à jour : on revient au même onglet.
  const hot = window.claude?.hot;
  hot?.snapshot(() => ({ tab: nav.tab }));
  hot?.ready((state) => {
    const tab = (state as { tab?: Tab } | null)?.tab;
    if (tab) set({ ...nav, tab, stack: [] });
  });
}
