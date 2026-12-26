import { useEffect, useRef, useSyncExternalStore } from 'react';
import { inClaude } from '../lib/platform';
import { getState, subscribe, type State } from '../lib/store/app';

/** Lit une partie de l'état. Le sélecteur doit renvoyer une valeur stable, pas un nouvel objet. */
export function useApp<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(getState()));
}

/** Minuteries annulées quand le composant disparaît. */
export function useLater(): (ms: number, fn: () => void) => void {
  const ids = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const all = ids.current;
    return () => {
      for (const id of all) clearTimeout(id);
      all.clear();
    };
  }, []);
  return (ms, fn) => {
    const id = setTimeout(() => {
      ids.current.delete(id);
      fn();
    }, ms);
    ids.current.add(id);
  };
}

/** Vrai tant que le composant est affiché : à vérifier après une attente. */
export function useAlive(): { readonly current: boolean } {
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/** Garde l'écran allumé tant que `on` est vrai, quand l'appareil le permet. */
export function useWakeLock(on: boolean): void {
  useEffect(() => {
    // Sur claude.ai, le cadre de la page l'interdit : inutile de le demander.
    if (!on || inClaude() || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = (): void => {
      if (document.hidden) return;
      navigator.wakeLock.request('screen').then(
        (l) => {
          if (over) void l.release();
          else lock = l;
        },
        () => undefined,
      );
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => undefined);
    };
  }, [on]);
}
