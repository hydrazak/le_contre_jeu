/** Où sont gardées les données : sur l'appareil, dans le compte claude.ai, ou nulle part (démo). */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Db, DocQuery, DocSnapshot } from '../platform';
import type { Game, GameAnalysis } from '../types';
import type { Kv } from './schema';

export interface Saved {
  games: Game[];
  analyses: GameAnalysis[];
  kv: Partial<Kv>;
}

export interface Repo {
  kind: 'appareil' | 'compte' | 'memoire';
  load(): Promise<Saved>;
  putGames(games: readonly Game[]): Promise<void>;
  putAnalyses(list: readonly GameAnalysis[]): Promise<void>;
  putKv<K extends keyof Kv>(key: K, value: Kv[K]): Promise<void>;
  /** Relit réglages et progression, qu'un autre appareil a pu changer. `null` : rien de sûr à relire pour l'instant. */
  reload?(): Promise<Partial<Kv> | null>;
  /** Écrit tout de suite ce qui attend (l'app passe en arrière-plan). */
  flush(): Promise<void>;
  clear(): Promise<void>;
}

export const memoryRepo = (saved: Saved): Repo => ({
  kind: 'memoire',
  load: async () => saved,
  putGames: async () => undefined,
  putAnalyses: async () => undefined,
  putKv: async () => undefined,
  flush: async () => undefined,
  clear: async () => undefined,
});

interface Schema extends DBSchema {
  games: { key: string; value: Game };
  analyses: { key: string; value: GameAnalysis };
  kv: { key: string; value: unknown };
}

export function deviceRepo(name = 'contre-jeu'): Repo {
  let opened: Promise<IDBPDatabase<Schema>> | null = null;
  const open = () =>
    (opened ??= openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('games', { keyPath: 'id' });
        db.createObjectStore('analyses', { keyPath: 'id' });
        db.createObjectStore('kv');
      },
    }));
  return {
    kind: 'appareil',
    async load() {
      const db = await open();
      const tx = db.transaction(['games', 'analyses', 'kv']);
      const [games, analyses, keys, values] = await Promise.all([
        tx.objectStore('games').getAll(),
        tx.objectStore('analyses').getAll(),
        tx.objectStore('kv').getAllKeys(),
        tx.objectStore('kv').getAll(),
      ]);
      return { games, analyses, kv: Object.fromEntries(keys.map((k, i) => [k, values[i]])) as Partial<Kv> };
    },
    async putGames(list) {
      const tx = (await open()).transaction('games', 'readwrite');
      for (const g of list) void tx.store.put(g);
      await tx.done;
    },
    async putAnalyses(list) {
      const tx = (await open()).transaction('analyses', 'readwrite');
      for (const a of list) void tx.store.put(a);
      await tx.done;
    },
    async putKv(key, value) {
      await (await open()).put('kv', value, key);
    },
    flush: async () => undefined,
    async clear() {
      const tx = (await open()).transaction(['games', 'analyses', 'kv'], 'readwrite');
      await Promise.all([tx.objectStore('games').clear(), tx.objectStore('analyses').clear(), tx.objectStore('kv').clear(), tx.done]);
    },
  };
}

/** Taille visée d'un lot : loin sous la limite de 256 Ko par document. */
const BATCH_CHARS = 120_000;
const PAGE = 12;

/** Regroupe des éléments en lots dont le JSON ne dépasse pas la taille visée. */
export function batches<T>(items: readonly T[], max = BATCH_CHARS): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const item of items) {
    const n = JSON.stringify(item).length;
    if (!out.length || size + n > max) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(item);
    size += n;
  }
  return out;
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Lecture sûre. Une page vide tirée du cache ne prouve pas que rien n'est enregistré : on redemande, puis on échoue.
 * `fresh` : une page pleine peut dater d'une visite passée, on redemande aussi.
 */
async function read(query: DocQuery, fresh = false): Promise<DocSnapshot[]> {
  for (let wait = 500; ; wait *= 2) {
    const { docs, metadata } = await query.get();
    const last = wait > 2000;
    if (!metadata.fromCache || (docs.length > 0 && (last || !fresh))) return docs;
    if (last) throw new Error('sauvegarde injoignable');
    await pause(wait);
  }
}

/** Un second essai quand claude.ai est momentanément indisponible. */
async function persevere(job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch (e) {
    if ((e as { code?: string } | null)?.code !== 'unavailable') throw e;
    await pause(400 + 800 * Math.random());
    await job();
  }
}

/**
 * Compte claude.ai. Parties et analyses sont ajoutées par lots jamais réécrits : deux appareils
 * peuvent écrire en même temps sans se gêner. À la lecture, le lot le plus récent l'emporte.
 */
export function accountRepo(db: Db, uid: string): Repo {
  const root = `data/users/${uid}`;
  const store = (name: string): string => `${root}/jeux/${name}`;
  let serial = 0;
  const key = (): string => `${Date.now().toString(36).padStart(9, '0')}-${(serial++).toString(36).padStart(3, '0')}`;

  const append = async (name: string, items: readonly (Game | GameAnalysis)[]): Promise<void> => {
    for (const list of batches(items)) {
      const k = key();
      await persevere(() => db.doc(`${store(name)}/${k}`).set({ k, list }));
    }
  };

  const readAll = async <T extends { id: string }>(name: string): Promise<{ items: T[]; docs: string[] }> => {
    const byId = new Map<string, T>();
    const docs: string[] = [];
    let last = '';
    for (;;) {
      const page = await read(db.collection(store(name)).where('k', '>', last).orderBy('k').limit(PAGE));
      for (const d of page) {
        const body = d.data() as { k: string; list: T[] } | undefined;
        if (!body) continue;
        docs.push(d.id);
        last = body.k;
        for (const item of body.list) byId.set(item.id, item);
      }
      if (page.length < PAGE) return { items: [...byId.values()], docs };
    }
  };

  // Analyses en attente : une écriture toutes les dix parties, ou quand l'app passe en arrière-plan.
  let waiting: GameAnalysis[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();
  const flushAnalyses = (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    const list = waiting;
    waiting = [];
    if (list.length) {
      chain = chain.then(() => append('analyses', list)).catch((e: unknown) => {
        waiting = [...list, ...waiting];
        throw e;
      });
    }
    return chain;
  };

  // Une écriture à la fois par document ; la dernière valeur l'emporte.
  const pending = new Map<string, unknown>();
  const writing = new Map<string, Promise<void>>();
  const drain = async (k: string): Promise<void> => {
    while (pending.has(k)) {
      const value = pending.get(k);
      pending.delete(k);
      try {
        await persevere(() => db.doc(`${root}/${k}`).set({ v: value }));
      } catch (e) {
        // Repart avec l'enregistrement suivant, sauf si une valeur plus récente attend déjà.
        if (!pending.has(k)) pending.set(k, value);
        throw e;
      }
    }
  };
  const write = (k: string): Promise<void> => {
    const running = writing.get(k);
    if (running) return running;
    const job = drain(k).finally(() => writing.delete(k));
    writing.set(k, job);
    return job;
  };

  const kvDocs = db.collection(root).limit(50);
  const kvOf = (docs: readonly DocSnapshot[]): Partial<Kv> =>
    structuredClone(Object.fromEntries(docs.map((d) => [d.id, d.data()?.v]))) as Partial<Kv>;

  return {
    kind: 'compte',
    async load() {
      const [kv, games, analyses] = await Promise.all([read(kvDocs, true), readAll<Game>('parties'), readAll<GameAnalysis>('analyses')]);
      return { games: structuredClone(games.items), analyses: structuredClone(analyses.items), kv: kvOf(kv) };
    },
    async reload() {
      if (pending.size || writing.size) return null;
      const { docs, metadata } = await kvDocs.get();
      return metadata.fromCache ? null : kvOf(docs);
    },
    putGames: (list) => append('parties', list),
    async putAnalyses(list) {
      waiting.push(...list);
      if (waiting.length >= 10) await flushAnalyses();
      else timer ??= setTimeout(() => void flushAnalyses().catch(() => undefined), 30_000);
    },
    async putKv(k, value) {
      pending.set(k, value);
      await Promise.all([...pending.keys()].map(write));
    },
    async flush() {
      await Promise.all([flushAnalyses(), ...[...pending.keys()].map(write), ...writing.values()]);
    },
    async clear() {
      waiting = [];
      pending.clear();
      for (const name of ['parties', 'analyses']) {
        const { docs } = await readAll<Game>(name);
        for (const id of docs) await db.doc(`${store(name)}/${id}`).delete();
      }
      const kvPage = await kvDocs.get();
      for (const d of kvPage.docs) await db.doc(`${root}/${d.id}`).delete();
    },
  };
}
