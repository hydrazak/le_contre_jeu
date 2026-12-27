/** Progression emportée d'une version de l'app à l'autre : rien ne doit se perdre. */
import { describe, expect, it } from 'vitest';
import { buildProfile } from '../src/lib/stats/profile';
import { EMPTY, type PlanState } from '../src/lib/store/schema';
import { merge, pack, PROGRESS, unpack, type Progress } from '../src/lib/store/transfer';
import { rulePlan } from '../src/lib/training/rules';
import { reviewCard } from '../src/lib/training/srs';
import { demo, demoAnalyses, demoNow } from './helpers';

const base = rulePlan(buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow), 20);
const plan = (id: string, n: number, at = 1000): PlanState => ({
  plan: { ...base, id, at },
  done: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, { at: at + i, ok: 5, n: 8 }])),
});
const run = (id: string, t: number, n = 2) => ({ plan: id, blocks: [], results: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true])), t });
const empty = Object.fromEntries(PROGRESS.map((k) => [k, EMPTY[k]])) as unknown as Progress;
const some = (patch: Partial<Progress>): Progress => ({ ...empty, ...patch });
const full = some({
  plan: plan('a', 2),
  runs: { 2: run('a', 5000) },
  cards: { 'x:1': reviewCard(undefined, 'x:1', true, 1000) },
  skills: { fourchette: { r: 700, n: 4, ok: 2 } },
  seen: ['p1', 'p2'],
  log: [{ t: 1, kind: 'puzzles', theme: 'fourchette', ok: true }],
  notes: { 'x:1': { at: 5, text: 'Éè « ♘ » 😀', doubtful: [], cut: false } },
});

describe('progression copiée', () => {
  it('se relit à l’identique, même coupée en lignes', async () => {
    const text = await pack('Joueur_1', full);
    expect(text).toMatch(/^CONTREJEU1\.[\w+/=]+$/);
    expect(await unpack(text)).toMatchObject({ user: 'Joueur_1', ...JSON.parse(JSON.stringify(full)) });
    const wrapped = `Voici :\n${text.replace(/(.{70})/g, '$1\n')}  \n`;
    expect(await unpack(wrapped)).toMatchObject({ user: 'Joueur_1' });
  });

  it('ne contient ni réglages, ni clé API, ni discussion', async () => {
    const state = { ...EMPTY, ...full, settings: { ...EMPTY.settings, apiKey: 'sk-ant-secret' }, chat: [{ role: 'user' as const, text: 'bonjour' }] };
    const back = await unpack(await pack('j', state));
    expect(Object.keys(back!).sort()).toEqual(['user', 'flags', ...PROGRESS].sort());
    expect(JSON.stringify(back)).not.toContain('sk-ant');
  });

  it('s’échange avec la version précédente, qui rangeait aussi des erreurs mises de côté', async () => {
    const old = { ...full, flags: { 'x:3': { i: 1, t: 10 } } };
    const zip = new Blob([JSON.stringify({ user: 'j', ...old })]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(zip).arrayBuffer());
    const read = await unpack(`CONTREJEU1.${btoa(String.fromCharCode(...bytes))}`);
    expect(merge(empty, read!)).toEqual({ ...full, history: [] });
    // Elle refuse un texte sans cette table.
    expect(await unpack(await pack('j', full))).toMatchObject({ flags: {} });
  });

  it('refuse un texte tronqué ou quelconque', async () => {
    const text = await pack('j', full);
    for (const bad of ['', 'bonjour', text.slice(0, -40), 'CONTREJEU1.AAAA', `CONTREJEU1.${btoa('{}')}`]) expect(await unpack(bad)).toBeNull();
  });
});

describe('réunion de deux progressions', () => {
  it('remplit une app neuve, et ne change rien si on recolle le même texte', () => {
    // L'app neuve a déjà préparé son propre programme, pas commencé.
    const merged = merge(some({ plan: plan('neuf', 0, 9000) }), full);
    expect(merged).toEqual({ ...full, history: [] });
    expect(merge(merged, full)).toEqual(merged);
  });

  it('garde le plus récent de chaque côté', () => {
    const old = reviewCard(undefined, 'x:1', false, 100);
    const recent = reviewCard(old, 'x:1', true, 90_000);
    const mine = some({ cards: { 'x:1': recent }, skills: { mat: { r: 500, n: 1, ok: 0 } }, log: full.log, seen: ['p3'] });
    const other = some({ cards: { 'x:1': old, y: old }, skills: { mat: { r: 650, n: 9, ok: 7 } }, log: full.log, seen: ['p1'] });
    for (const m of [merge(mine, other), merge(other, mine)]) {
      expect(m.cards).toEqual({ 'x:1': recent, y: old });
      expect(m.skills).toEqual({ mat: { r: 650, n: 9, ok: 7 } });
      expect(m.log).toEqual(full.log);
      expect([...m.seen].sort()).toEqual(['p1', 'p3']);
    }
  });

  it('poursuit le programme le plus avancé, et range l’autre', () => {
    const m = merge(some({ plan: plan('b', 1, 2000), runs: { 1: run('b', 1) } }), full);
    expect(m.plan?.plan.id).toBe('a');
    expect(m.runs).toEqual(full.runs);
    expect(m.history.map((p) => p.plan.id)).toEqual(['b']);
  });

  it('préfère un nouveau programme à un programme terminé', () => {
    expect(merge(some({ plan: plan('a', 7) }), some({ plan: plan('c', 0, 3000) })).plan?.plan.id).toBe('c');
  });

  it('ne fait pas revenir un programme déjà remplacé, mais ajoute ses séances', () => {
    const here = some({ plan: plan('b', 0, 2000), history: [plan('a', 1)] });
    const m = merge(here, some({ plan: plan('a', 3), runs: { 3: run('a', 9000) } }));
    expect(m.plan?.plan.id).toBe('b');
    expect(m.runs).toEqual({});
    expect(Object.keys(m.history[0].done)).toEqual(['0', '1', '2']);
  });

  it('oublie une séance en cours terminée ailleurs depuis', () => {
    const here = some({ plan: plan('a', 0), runs: { 0: run('a', 900), 1: run('a', 5000) } });
    expect(Object.keys(merge(here, some({ plan: plan('a', 2) })).runs)).toEqual(['1']);
  });
});
