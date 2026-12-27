import { expect } from 'vitest';
import type { Db, DocSnapshot } from '../src/lib/platform';

/** Base claude.ai simulée : mêmes règles de chemins et de taille. */
export function fakeDb() {
  const docs = new Map<string, Record<string, unknown>>();
  let writing = 0;
  const log: string[] = [];
  /** `cache` : claude.ai ne confirme rien. `echec` : nombre d'écritures à refuser. */
  const mood = { cache: false, echec: 0 };
  const snap = (path: string): DocSnapshot => ({
    id: path.split('/').pop()!,
    exists: docs.has(path),
    data: () => Object.freeze(docs.get(path)) as Record<string, unknown> | undefined,
    metadata: { fromCache: false },
  });
  const db: Db = {
    doc(path) {
      if (path.split('/').length % 2) throw new TypeError(`document : ${path}`);
      return {
        get: async () => snap(path),
        async set(value) {
          expect(JSON.stringify(value).length).toBeLessThan(256 * 1024);
          if (mood.echec > 0) {
            mood.echec--;
            throw { code: 'unavailable', message: 'indisponible' };
          }
          writing++;
          log.push(path);
          await new Promise((r) => setTimeout(r, 2));
          docs.set(path, structuredClone(value));
          writing--;
        },
        delete: async () => void docs.delete(path),
      };
    },
    collection(path) {
      if (path.split('/').length % 2 === 0) throw new TypeError(`collection : ${path}`);
      let after = '';
      let max = 1000;
      const q = {
        where: (_f: string, _op: string, v: unknown) => ((after = v as string), q),
        orderBy: () => q,
        limit: (n: number) => ((max = n), q),
        get: async () => ({
          docs: [...docs.keys()]
            .filter((k) => k.startsWith(`${path}/`) && k.split('/').length === path.split('/').length + 1)
            .filter((k) => !after || (docs.get(k)!.k as string) > after)
            .sort()
            .slice(0, max)
            .map(snap),
          metadata: { fromCache: mood.cache },
        }),
      };
      return q;
    },
  };
  return { db, docs, log, mood, busy: () => writing };
}
