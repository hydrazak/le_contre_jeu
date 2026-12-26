/** Tri des erreurs dans l'app entière : ce que le joueur met de côté disparaît du bilan, et se remet d'un geste. */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getState, readMarks, sortErrors, startDemo } from '../src/lib/store/app';
import { timeSpent } from '../src/lib/chesscom/parse';
import { errorsOf } from '../src/lib/stats/metrics';
import { refId } from '../src/lib/training/plan';
import { DROP } from '../src/lib/types';

beforeAll(async () => {
  const text = readFileSync(new URL('../public/data/demo.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', async () => new Response(text, { status: 200 }));
  await startDemo();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => sortErrors(Object.fromEntries(Object.keys(getState().flags).map((id) => [id, null]))));

/** Le bilan se recalcule après coup, pour ne pas bloquer l'écran : on avance jusqu'à ce calcul. */
const asideAfter = (): number => {
  vi.runOnlyPendingTimers();
  return getState().profile!.aside.n;
};

/** Une erreur bien isolée, et l'heure à laquelle le joueur aurait appuyé : juste après la réponse adverse. */
function pressed(): { id: string; line: string } {
  const { games, analyses } = getState();
  for (const g of [...games].reverse()) {
    const a = analyses.get(g.id);
    if (!a || !g.clk) continue;
    const n = g.moves.split(' ').length;
    const e = errorsOf(g, a, 0).find((x) => x.drop >= DROP.gaffe && x.ply > 10 && x.ply + 4 < n);
    if (!e) continue;
    let total = 0;
    for (let k = 0; k < n; k++) total += timeSpent(g, k) ?? 0;
    let at = g.t0 ?? g.t - total;
    const lag = Math.max(0, Math.min(0.4, (g.t - at - total) / n));
    for (let k = 0; k <= e.ply + 1; k++) at += (timeSpent(g, k) ?? 0) + lag;
    return { id: refId({ gameId: g.id, ply: e.ply }), line: String(Math.ceil(at) + 1) };
  }
  throw new Error('aucune erreur isolée dans les parties d’exemple');
}

describe('erreurs mises de côté dans l’app', () => {
  it('sort l’erreur du bilan, puis la remet', () => {
    const { id } = pressed();
    const before = getState().profile!;
    expect(before.aside.n).toBe(0);
    sortErrors({ [id]: 1 });
    expect(getState().flags[id]).toMatchObject({ i: 1 });
    expect(asideAfter()).toBe(1);
    expect(getState().profile!.metrics.precision.value).toBe(before.metrics.precision.value);
    sortErrors({ [id]: null });
    expect(getState().flags[id]).toBeUndefined();
    expect(asideAfter()).toBe(0);
  });

  it('lit les marques prises en partie, sans revenir sur un tri déjà fait', () => {
    const { id, line } = pressed();
    expect(readMarks('rien de lisible')).toBeNull();
    expect(readMarks(line)).toMatchObject({ found: [id], fresh: [id], clean: 0, waiting: 0, unknown: 0 });
    expect(getState().work.get(id.slice(0, id.lastIndexOf(':')))!.aside).toHaveLength(1);
    // Le même fichier, relu plus tard, ne change rien, même si le joueur a remis l'erreur entre-temps.
    expect(readMarks(line)).toMatchObject({ found: [id], fresh: [] });
    sortErrors({ [id]: 0 });
    expect(readMarks(line)).toMatchObject({ found: [id], fresh: [] });
    expect(getState().flags[id]).toMatchObject({ i: 0 });
    expect(getState().work.get(id.slice(0, id.lastIndexOf(':')))!.aside).toHaveLength(0);
    expect(asideAfter()).toBe(0);
  });
});
