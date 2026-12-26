/** Demandes à Claude, suivies hors des composants : elles continuent si on change d'écran. */
import { useSyncExternalStore } from 'react';
import { CoachError, type Usage } from '../lib/coach/types';

export interface Job {
  busy: boolean;
  /** Texte déjà écrit. */
  text: string;
  /** Ce que Claude est en train de faire. */
  label: string | null;
  error: string | null;
  usage: Usage | null;
}

export interface JobOptions {
  signal: AbortSignal;
  onText: (text: string) => void;
  onLabel: (label: string) => void;
}

const IDLE: Job = { busy: false, text: '', label: null, error: null, usage: null };
const jobs = new Map<string, Job>();
const stops = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function set(key: string, patch: Partial<Job>): void {
  jobs.set(key, { ...(jobs.get(key) ?? IDLE), ...patch });
  for (const l of listeners) l();
}

export async function runJob(key: string, ask: (o: JobOptions) => Promise<Usage | null>): Promise<boolean> {
  if (jobs.get(key)?.busy) return false;
  const ctl = new AbortController();
  stops.set(key, ctl);
  set(key, { ...IDLE, busy: true });
  try {
    const usage = await ask({
      signal: ctl.signal,
      onText: (text) => set(key, { text, label: null }),
      onLabel: (label) => set(key, { label }),
    });
    set(key, { ...IDLE, usage });
    return true;
  } catch (e) {
    const quiet = ctl.signal.aborted || (e instanceof CoachError && e.kind === 'annule');
    set(key, { ...IDLE, error: quiet ? null : e instanceof CoachError ? e.message : 'Claude a rencontré une erreur. Réessaie.' });
    return false;
  } finally {
    stops.delete(key);
  }
}

export const stopJob = (key: string): void => stops.get(key)?.abort();
export const clearJob = (key: string): void => set(key, IDLE);

export function useJob(key: string): Job {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => jobs.get(key) ?? IDLE,
  );
}
