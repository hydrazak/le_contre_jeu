/** L'app entière, sans écran : ce qui est enregistré doit survivre aux fermetures, aux mises à jour et aux pannes. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game, GameAnalysis } from '../src/lib/types';
import { deviceRepo, accountRepo, type Repo } from '../src/lib/store/repo';
import { DEFAULT_SETTINGS, type PlanState } from '../src/lib/store/schema';
import { buildProfile } from '../src/lib/stats/profile';
import { rulePlan } from '../src/lib/training/rules';
import type { Block } from '../src/lib/training/session';
import { fakeDb } from './fakeDb';
import { demo, demoAnalyses, demoNow } from './helpers';

vi.mock('../src/lib/engine/browser', () => ({
  // Un moteur qui ne répond jamais : les parties sans analyse restent en attente.
  browserEngine: () => ({ newGame: async () => undefined, search: () => new Promise(() => undefined), close: () => undefined }),
  uiEngine: () => ({}),
}));

type App = typeof import('../src/lib/store/app');
let page: EventTarget & { hidden: boolean };
const at = (seconds: number): void => void vi.setSystemTime(seconds * 1000);
const tick = (ms = 15): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Ouvre l'app comme après une fermeture ou une mise à jour : rien ne reste en mémoire. */
async function launch(): Promise<App> {
  await tick();
  vi.resetModules();
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  const app = await import('../src/lib/store/app');
  await app.boot();
  return app;
}

/** Parties plus récentes que celles de l'exemple, copiées de ses dernières. */
function later(n: number, analysed = n): { games: Game[]; analyses: GameAnalysis[] } {
  const src = demo.games.filter((g) => demoAnalyses.has(g.id)).slice(-n);
  const games = src.map((g, i) => ({ ...g, id: `n${i}`, t: demoNow + 100 * (i + 1), me: 1300 + i }));
  return { games, analyses: src.slice(0, analysed).map((g, i) => ({ ...demoAnalyses.get(g.id)!, id: `n${i}` })) };
}

async function seed(repo: Repo): Promise<void> {
  await repo.putGames(demo.games);
  await repo.putAnalyses(demo.analyses);
  await repo.putKv('settings', { ...DEFAULT_SETTINGS, user: demo.user });
  await repo.putKv('sync', { months: {}, at: demoNow + 10 * 86400 });
  await repo.flush();
}

const block = (n: number): Block[] => [
  { type: 'partie', theme: null, consigne: '', minutes: 5, exercises: Array.from({ length: n }, () => ({ kind: 'partie' as const, minutes: 5 })) },
];
const answers = (n: number): Record<number, boolean> => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, true]));
/** Fait la séance `index`, en entier ou jusqu'à `n` exercices sur 4. */
const train = (app: App, index: number, n = 4): void =>
  app.saveSession({ plan: app.getState().plan!.plan.id, index }, { blocks: block(4), results: answers(n) });
const finish = (app: App): void => {
  for (let i = 0; i < 7; i++) train(app, i);
};
const id = (app: App): string => app.getState().plan!.plan.id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: demoNow * 1000 });
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('hors ligne')));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('séance commencée', () => {
  beforeEach(() => seed(deviceRepo()));

  it('survit à la fermeture de l’app, puis se termine à la dernière réponse', async () => {
    const one = await launch();
    train(one, 2, 3);
    const plan = id(one);
    const two = await launch();
    expect(id(two)).toBe(plan);
    expect(two.getState().runs[2]).toMatchObject({ plan, results: answers(3), blocks: block(4) });
    train(two, 2);
    const three = await launch();
    expect(three.getState().runs).toEqual({});
    expect(three.getState().plan!.done).toEqual({ 2: { at: demoNow, ok: 4, n: 4 } });
  });

  it('protège le programme automatique dès le premier exercice', async () => {
    const app = await launch();
    const { plan } = app.getState().plan!;
    const length = (): number => app.getState().plan!.plan.seances[0].blocs.reduce((s, b) => s + b.minutes, 0);
    // Pas commencé : une autre durée ou une autre cadence refait le programme.
    const short = length();
    app.updateSettings({ minutes: 45 });
    expect(length()).toBeGreaterThan(short);
    at(demoNow + 60);
    app.setFilter('toutes');
    const next = app.getState().plan!.plan;
    expect(next).toMatchObject({ filter: 'toutes' });
    expect(next.id).not.toBe(plan.id);
    // Commencé, même sans séance terminée : plus rien n'y touche.
    train(app, 0, 1);
    at(demoNow + 120);
    app.updateSettings({ minutes: 10 });
    app.setFilter('rapid');
    expect(app.getState().plan!.plan).toBe(next);
    expect(app.getState().runs[0].results).toEqual({ 0: true });
  });

  it('ne s’enregistre pas dans un programme qui a pris la suite', async () => {
    const app = await launch();
    const old = id(app);
    train(app, 0);
    train(app, 1, 2);
    at(demoNow + 60);
    app.planByRules();
    expect(app.getState().runs).toEqual({});
    app.saveSession({ plan: old, index: 1 }, { blocks: block(4), results: answers(3) });
    expect(app.getState().runs).toEqual({});
    expect(app.getState().plan!.done).toEqual({});
    expect(app.getState().history.map((p) => p.plan.id)).toEqual([old]);
  });
});

describe('sauvegarde d’une version passée', () => {
  it('fait revenir les erreurs mises de côté, sans toucher à la progression', async () => {
    const repo = deviceRepo();
    await seed(repo);
    const full = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
    const { axes, ...rest } = rulePlan(full, 20);
    const noted = axes.map((a) => ({ ...a, constat: `${a.constat} Sans compter 3 erreurs d’inattention mises de côté.` }));
    const done = { 0: { at: demoNow, ok: 3, n: 4 } };
    const runs = { 1: { plan: rest.id, blocks: block(4), results: answers(2), t: demoNow } };
    const flags = Object.fromEntries(demo.analyses.flatMap((a) => a.errs.map((e) => [`${a.id}:${e.ply}`, { i: 1, t: 1 }])));
    const old = { plan: { plan: { ...rest, aside: 3, axes: noted }, done }, runs, flags };
    for (const [k, v] of Object.entries(old)) await repo.putKv(k as 'plan', v as unknown as PlanState);
    const { plan, profile, ...state } = (await launch()).getState();
    expect(plan).toEqual({ plan: { ...rest, aside: 3, axes }, done });
    expect(state.runs).toEqual(runs);
    expect(profile).toEqual(full);
  });
});

describe('nouveau diagnostic', () => {
  beforeEach(() => seed(deviceRepo()));

  it('porte sur les quinze dernières parties, puis le bilan suit ces parties', async () => {
    const one = await launch();
    expect(one.upcoming('regles')).toEqual({ scope: null, left: 0 });
    expect(one.getState().basis).toBe(one.getState().profile);
    finish(one);
    expect(one.upcoming('regles').scope).toMatchObject({ kind: 'dernieres', n: 15, fresh: 0 });
    await tick();
    const more = later(8);
    await deviceRepo().putGames(more.games);
    await deviceRepo().putAnalyses(more.analyses);
    at(demoNow + 5000);

    const two = await launch();
    const old = id(two);
    // Un programme terminé reste là tant que le joueur n'en demande pas un autre.
    expect(Object.keys(two.getState().plan!.done)).toHaveLength(7);
    expect(two.upcoming('regles')).toMatchObject({ scope: { kind: 'dernieres', n: 15, fresh: 8 }, left: 0 });
    two.planByRules();
    const { plan, basis, profile, history } = two.getState();
    expect(plan!.plan).toMatchObject({ scope: { n: 15, fresh: 8 }, analysed: 15 });
    expect(plan!.plan.resume).toContain('Sur tes 15 dernières parties');
    expect(plan!.plan.suivi).toMatch(/^Depuis ton programme précédent, en 8.parties : classement de/);
    expect(basis!.games).toBe(15);
    expect(profile!.games).toBe(demo.games.length + 8);
    expect(basis!.rating).toBe(1307);
    expect(two.playerRating()).toBe(1307);
    expect(history.map((p) => p.plan.id)).toEqual([old]);

    const three = await launch();
    expect(id(three)).toBe(id(two));
    expect(three.getState().basis!.games).toBe(15);
  });

  it('porte seulement sur les nouvelles à partir de quinze', async () => {
    finish(await launch());
    await tick();
    const more = later(18);
    await deviceRepo().putGames(more.games);
    await deviceRepo().putAnalyses(more.analyses);
    at(demoNow + 5000);
    const app = await launch();
    expect(app.upcoming('regles').scope).toMatchObject({ kind: 'nouvelles', n: 18, fresh: 18 });
    app.planByRules();
    expect(app.getState().basis!.games).toBe(18);
    // Pas encore commencé : le diagnostic suivant repart du même programme terminé.
    expect(app.upcoming('regles').scope).toMatchObject({ kind: 'nouvelles', n: 18 });
  });

  it('attend que Stockfish ait lu ces parties', async () => {
    finish(await launch());
    await tick();
    const more = later(8, 5);
    await deviceRepo().putGames(more.games);
    await deviceRepo().putAnalyses(more.analyses);
    const app = await launch();
    expect(app.upcoming('regles')).toMatchObject({ scope: { n: 15 }, left: 3 });
    app.setAnalysing(false);
    expect(app.upcoming('regles').left).toBe(3);
  });
});

describe('sauvegarde claude.ai', () => {
  /** Page claude.ai : base simulée, et Claude qui répond `answer`. */
  function claude(fake: ReturnType<typeof fakeDb>, answer?: unknown) {
    const prompts: string[] = [];
    const sample = Object.assign(async () => ({ text: '', truncated: false }), {
      json: async (input: string | { content: string }[]) => {
        prompts.push(typeof input === 'string' ? input : input.map((m) => m.content).join('\n'));
        return answer;
      },
      limits: async () => ({}),
    });
    const parts: Record<string, unknown> = { db: fake.db, user: { id: async () => 'u1' }, sample: answer ? sample : null };
    vi.stubGlobal('window', { claude: { use: async (name: string) => parts[name] ?? null } });
    return { parts, prompts };
  }

  it('le dit quand elle ne s’ouvre pas, au lieu d’afficher une app vide', async () => {
    const fake = fakeDb();
    await seed(accountRepo(fake.db, 'u1'));
    const { parts } = claude(fake);
    delete parts.db;
    const app = await launch();
    expect(app.getState().phase).toBe('erreur');
    parts.db = fake.db;
    await app.openSaved();
    expect(app.getState()).toMatchObject({ phase: 'pret', mode: 'compte' });
    expect(app.getState().games).toHaveLength(demo.games.length);
  });

  it('peut continuer sans sauvegarde, sans rien écrire', async () => {
    const fake = fakeDb();
    claude(fake).parts.user = null;
    const app = await launch();
    await app.openWithoutSaving();
    expect(app.getState()).toMatchObject({ phase: 'accueil', mode: 'memoire' });
    app.updateSettings({ minutes: 30 });
    expect(fake.log).toEqual([]);
  });

  it('ne prend pas une réponse vide du cache pour une sauvegarde vide', { timeout: 20_000 }, async () => {
    const fake = fakeDb();
    fake.mood.cache = true;
    claude(fake);
    const app = await launch();
    expect(app.getState().phase).toBe('erreur');
    expect(fake.log).toEqual([]);
  });

  it('prévient au bout de vingt secondes, et s’ouvre quand même dès que la réponse arrive', async () => {
    const fake = fakeDb();
    await seed(accountRepo(fake.db, 'u1'));
    const { parts } = claude(fake);
    let answer!: () => void;
    const slow = new Promise<string>((r) => (answer = () => r('u1')));
    parts.user = { id: () => slow };
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: demoNow * 1000 });
    vi.resetModules();
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
    const app = await import('../src/lib/store/app');
    const booting = app.boot();
    await vi.advanceTimersByTimeAsync(19_000);
    expect(app.getState().phase).toBe('chargement');
    await vi.advanceTimersByTimeAsync(2000);
    expect(app.getState().phase).toBe('erreur');
    answer();
    await vi.advanceTimersByTimeAsync(100);
    await booting;
    expect(app.getState().phase).toBe('pret');
  });

  it('réessaie une écriture refusée', async () => {
    const fake = fakeDb();
    await seed(accountRepo(fake.db, 'u1'));
    claude(fake);
    const app = await launch();
    await tick(50);
    fake.mood.echec = 1;
    train(app, 0, 1);
    await vi.waitFor(() => expect(fake.docs.get('data/users/u1/runs')).toMatchObject({ v: { 0: { results: { 0: true } } } }), { timeout: 3000 });
    expect(app.getState().saveError).toBeNull();
    // Deux refus de suite : l'app le dit, puis tout part avec l'enregistrement suivant.
    fake.mood.echec = 2;
    train(app, 0, 2);
    await vi.waitFor(() => expect(app.getState().saveError).not.toBeNull(), { timeout: 3000 });
    app.updateSettings({ minutes: 30 });
    await vi.waitFor(() => expect(fake.docs.get('data/users/u1/runs')).toMatchObject({ v: { 0: { results: answers(2) } } }), { timeout: 3000 });
    expect(app.getState().saveError).toBeNull();
  });

  it('reprend ce qui a été fait ailleurs quand la page revient à l’écran', async () => {
    const fake = fakeDb();
    await seed(accountRepo(fake.db, 'u1'));
    claude(fake);
    const app = await launch();
    train(app, 0, 1);
    await tick(50);
    const plan = structuredClone(fake.docs.get('data/users/u1/plan')!) as { v: PlanState };
    plan.v.done = { 0: { at: demoNow, ok: 4, n: 4 }, 1: { at: demoNow, ok: 3, n: 4 } };
    const show = async (hidden: boolean, wait = 30): Promise<void> => {
      page.hidden = hidden;
      page.dispatchEvent(new Event('visibilitychange'));
      await tick(wait);
    };
    await show(true);
    fake.docs.set('data/users/u1/plan', plan);
    fake.docs.set('data/users/u1/runs', { v: {} });
    // Réponse du cache : peut-être plus ancienne, on n'y touche pas.
    at(demoNow + 120);
    fake.mood.cache = true;
    await show(false);
    expect(app.getState().plan!.done).toEqual({});
    fake.mood.cache = false;
    await show(true);
    at(demoNow + 240);
    await show(false);
    expect(app.getState().plan!.done).toEqual(plan.v.done);
    expect(app.getState().runs).toEqual({});
  });

  it('n’envoie à Claude que les parties récentes après un programme terminé', async () => {
    const rules = rulePlan(buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow), 20);
    const { titre, axes, seances, regle } = rules;
    const good = { titre, resume: 'Tes pièces tombent.', forces: [], axes: axes.map((a) => ({ ...a, constat: 'Constat.', exemples: [] })), seances, regle, suivi: null };
    const fake = fakeDb();
    await seed(accountRepo(fake.db, 'u1'));
    const { prompts } = claude(fake, good);
    const app = await launch();
    await vi.waitFor(() => expect(app.getState().coach).not.toBeNull());
    const ask = () => app.planByClaude({ signal: new AbortController().signal, onStage: () => undefined });
    // Au milieu d'un programme automatique, Claude n'a encore rien lu : tout l'historique.
    train(app, 0);
    train(app, 1);
    expect(app.upcoming('claude').scope).toBeNull();
    finish(app);
    expect(app.upcoming('claude').scope).toMatchObject({ n: 15, fresh: 0 });
    at(demoNow + 60);
    await ask();
    expect(prompts[0]).toContain('Période étudiée : seulement ses parties récentes, aucune jouée depuis le programme précédent.');
    expect(prompts[0]).toContain('Entraînement fait depuis : 7 séances sur 7');
    expect(app.getState().plan!.plan).toMatchObject({ source: 'claude', scope: { n: 15 }, analysed: 15 });
    expect(app.getState().basis!.games).toBe(15);
    expect(app.getState().history).toHaveLength(1);
  });
});

describe('progression emportée', () => {
  it('passe de la page claude.ai à l’app installée', async () => {
    await seed(deviceRepo());
    const from = await launch();
    train(from, 0);
    train(from, 1, 2);
    from.recordAnswer({ kind: 'revision', theme: null, ok: true, card: 'x:1' });
    const text = await from.exportProgress();
    const plan = id(from);

    vi.stubGlobal('indexedDB', new IDBFactory());
    await seed(deviceRepo());
    at(demoNow + 600);
    const to = await launch();
    expect(id(to)).not.toBe(plan);
    expect(await to.importProgress('bonjour')).toBe('illisible');
    expect(await to.importProgress(text)).toBe('ok');
    const again = await launch();
    expect(again.getState()).toMatchObject({ plan: { plan: { id: plan }, done: { 0: { ok: 4 } } }, runs: { 1: { results: answers(2) } } });
    expect(again.getState().log).toHaveLength(1);
    expect(Object.keys(again.getState().cards)).toEqual(['x:1']);
    again.updateSettings({ user: 'quelqu_un_d_autre' });
    expect(await again.importProgress(text)).toBe('autre');
  });
});
