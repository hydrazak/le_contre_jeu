import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { Db, DocSnapshot } from '../src/lib/platform';
import { accountRepo, batches, deviceRepo } from '../src/lib/store/repo';
import { AnalysisQueue, poolSize, type QueueState } from '../src/lib/analysis/queue';
import type { Engine, Line } from '../src/lib/engine/uci';
import type { GameAnalysis } from '../src/lib/types';
import { trimNotes } from '../src/lib/store/schema';
import { demo } from './helpers';

/** Base claude.ai simulée : mêmes règles de chemins et de taille. */
function fakeDb() {
  const docs = new Map<string, Record<string, unknown>>();
  let writing = 0;
  const log: string[] = [];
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
          metadata: { fromCache: false },
        }),
      };
      return q;
    },
  };
  return { db, docs, log, busy: () => writing };
}

const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

describe('sauvegarde sur l’appareil', () => {
  it('relit exactement ce qui a été écrit, puis efface tout', async () => {
    const repo = deviceRepo('essai');
    await repo.putGames(demo.games);
    await repo.putAnalyses(demo.analyses);
    await repo.putKv('seen', ['a', 'b']);
    const again = await deviceRepo('essai').load();
    expect(byId(again.games)).toEqual(byId(demo.games));
    expect(byId(again.analyses)).toEqual(byId(demo.analyses));
    expect(again.kv).toEqual({ seen: ['a', 'b'] });
    await repo.clear();
    expect(await deviceRepo('essai').load()).toEqual({ games: [], analyses: [], kv: {} });
  });
});

describe('sauvegarde dans le compte claude.ai', () => {
  it('relit exactement ce qui a été écrit, même en plusieurs pages', async () => {
    const { db } = fakeDb();
    const repo = accountRepo(db, 'u1');
    const many = Array.from({ length: 30 }, (_, i) => demo.games.map((g) => ({ ...g, id: `${g.id}-${i}` }))).flat();
    await repo.putGames(many);
    await repo.putAnalyses(demo.analyses);
    await repo.putKv('seen', ['a']);
    await repo.flush();
    const again = await accountRepo(db, 'u1').load();
    expect(again.games).toHaveLength(many.length);
    expect(byId(again.analyses)).toEqual(byId(demo.analyses));
    expect(again.kv).toEqual({ seen: ['a'] });
    expect(Object.isFrozen(again.games[0])).toBe(false);
  });

  it('regroupe les écritures rapprochées d’un même document', async () => {
    const { db, log, docs } = fakeDb();
    const repo = accountRepo(db, 'u1');
    await Promise.all(Array.from({ length: 20 }, (_, i) => repo.putKv('seen', [String(i)])));
    expect(docs.get('data/users/u1/seen')).toEqual({ v: ['19'] });
    expect(log.length).toBeLessThanOrEqual(3);
  });

  it('garde les analyses en attente jusqu’à la mise en arrière-plan', async () => {
    const { db, log } = fakeDb();
    const repo = accountRepo(db, 'u1');
    for (const a of demo.analyses.slice(0, 4)) await repo.putAnalyses([a]);
    expect(log).toHaveLength(0);
    await repo.flush();
    expect(log).toHaveLength(1);
  });

  it('efface tout, et seulement ce joueur', async () => {
    const { db, docs } = fakeDb();
    await accountRepo(db, 'u2').putKv('seen', ['z']);
    const repo = accountRepo(db, 'u1');
    await repo.putGames(demo.games);
    await repo.putKv('seen', ['a']);
    await repo.clear();
    expect([...docs.keys()]).toEqual(['data/users/u2/seen']);
  });

  it('découpe en lots sous la limite', () => {
    const lots = batches(demo.analyses, 50_000);
    expect(lots.flat()).toEqual(demo.analyses);
    for (const l of lots) expect(l.length === 1 || JSON.stringify(l).length < 60_000).toBe(true);
  });
});

describe('textes gardés', () => {
  it('ne garde que les plus récents', () => {
    const notes = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`n${i}`, { at: i, text: '', doubtful: [], cut: false }]));
    const kept = trimNotes(notes);
    expect(Object.keys(kept)).toHaveLength(150);
    expect(kept.n199).toBeDefined();
    expect(kept.n10).toBeUndefined();
  });
});

describe('file d’analyse', () => {
  const fakeEngine = (behave: () => Promise<Line[]>): Engine =>
    ({ newGame: async () => undefined, search: behave, close: () => undefined }) as unknown as Engine;
  const line: Line[] = [{ score: 10, depth: 1, moves: ['e2e4'] }];
  const until = (ok: () => boolean) => vi.waitFor(() => expect(ok()).toBe(true), { timeout: 4000, interval: 5 });

  it('analyse tout, dans l’ordre, sans doublon', async () => {
    const results: GameAnalysis[] = [];
    let last!: QueueState;
    const q = new AnalysisQueue({
      makeEngine: () => fakeEngine(async () => line),
      onResult: (a) => results.push(a),
      onState: (s) => (last = s),
    });
    q.size = 2;
    q.setGames(demo.games.slice(0, 12));
    q.start();
    await until(() => !last.running && last.left === 0);
    expect(results.map((r) => r.id).sort()).toEqual(demo.games.slice(0, 12).map((g) => g.id).sort());
  });

  it('se met en pause puis reprend sans rien perdre', async () => {
    const results: string[] = [];
    let last!: QueueState;
    const q = new AnalysisQueue({
      makeEngine: () => fakeEngine(() => new Promise((r) => setTimeout(() => r(line), 0))),
      onResult: (a) => results.push(a.id),
      onState: (s) => (last = s),
    });
    q.size = 2;
    q.setGames(demo.games.slice(0, 6));
    q.start();
    await until(() => results.length >= 1);
    q.pause();
    const at = results.length;
    await new Promise((r) => setTimeout(r, 60));
    expect(results.length).toBe(at);
    q.start();
    await until(() => last.left === 0 && !last.running);
    expect(new Set(results).size).toBe(6);
    expect(results).toHaveLength(6);
  });

  it('relance un moteur planté et finit la file', async () => {
    let made = 0;
    const results: string[] = [];
    let last!: QueueState;
    const q = new AnalysisQueue({
      makeEngine: () => {
        const broken = made++ === 0;
        return fakeEngine(async () => {
          if (broken) throw new Error('planté');
          return line;
        });
      },
      onResult: (a) => results.push(a.id),
      onState: (s) => (last = s),
    });
    q.size = 1;
    q.setGames(demo.games.slice(0, 3));
    q.start();
    await until(() => last.left === 0 && !last.running);
    expect(results).toHaveLength(3);
  });

  it('s’arrête avec un message si le moteur ne démarre jamais', async () => {
    let last!: QueueState;
    const q = new AnalysisQueue({
      makeEngine: () =>
        fakeEngine(async () => {
          throw new Error('Stockfish n’a pas démarré');
        }),
      onResult: () => undefined,
      onState: (s) => (last = s),
    });
    q.size = 1;
    q.setGames(demo.games.slice(0, 20));
    q.start();
    await until(() => last.error !== null);
    expect(last).toMatchObject({ running: false, error: 'Stockfish n’a pas démarré' });
  });

  it('adapte le nombre de moteurs à l’appareil', () => {
    expect([2, 4, 6, 8].map(poolSize)).toEqual([1, 2, 2, 3]);
  });
});
