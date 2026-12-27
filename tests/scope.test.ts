/** Un nouveau diagnostic lit les parties que le précédent n'a pas vues, ou les quinze dernières s'il y en a moins. */
import { describe, expect, it } from 'vitest';
import { buildDigest } from '../src/lib/coach/digest';
import { buildProfile, filterGames } from '../src/lib/stats/profile';
import type { Plan } from '../src/lib/training/plan';
import { rulePlan } from '../src/lib/training/rules';
import { followed, predecessor, RECENT, scopeSince, scopeText, type Scope } from '../src/lib/training/scope';
import { followUp, metricSince } from '../src/lib/training/since';
import type { Game } from '../src/lib/types';
import { demo, demoAnalyses, demoNow } from './helpers';

const rapid = filterGames(demo.games, 'rapid').sort((a, b) => a.t - b.t);
const nth = (fromEnd: number): Game => rapid[rapid.length - fromEnd];
/** Programme fait quand il restait `fresh` parties à jouer. */
const planBefore = (fresh: number, patch: Partial<Plan> = {}): Plan => {
  const seen = rapid.slice(0, rapid.length - fresh);
  return { ...rulePlan(buildProfile(demo.user, seen, demoAnalyses, 'rapid', seen.at(-1)!.t + 60), 20), ...patch };
};
const doneN = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, { at: 1, ok: 1, n: 1 }]));
const full = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const recentOf = (s: Scope) => buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow, s.from);

describe('parties d’un nouveau diagnostic', () => {
  it('prend les nouvelles parties dès qu’il y en a quinze', () => {
    for (const fresh of [15, 16, 22]) {
      expect(scopeSince(rapid, nth(fresh + 1).t)).toEqual({ kind: 'nouvelles', from: nth(fresh).t, n: fresh, fresh });
    }
  });

  it('prend les quinze dernières quand il y en a moins de nouvelles', () => {
    for (const fresh of [0, 1, 8, 14]) {
      const lastGame = fresh ? nth(fresh + 1).t : nth(1).t;
      expect(scopeSince(rapid, lastGame)).toEqual({ kind: 'dernieres', from: nth(RECENT).t, n: RECENT, fresh });
    }
  });

  it('ne compte pas une partie quittée au bout de quelques coups', () => {
    const short: Game = { ...nth(1), id: 'courte', t: nth(1).t + 100, moves: 'e2e4 e7e5', end: 'abandon' };
    expect(scopeSince([...rapid, short], nth(9).t)).toMatchObject({ n: 15, fresh: 8, from: nth(15).t });
  });

  it('les prend toutes s’il y en a quinze ou moins, ou si toutes sont nouvelles', () => {
    expect(scopeSince(rapid.slice(-15), 0)).toBeNull();
    expect(scopeSince(rapid.slice(-9), nth(4).t)).toBeNull();
    expect(scopeSince(rapid, 0)).toBeNull();
  });

  it('se dit en français', () => {
    expect(scopeText({ kind: 'dernieres', from: 0, n: 15, fresh: 3 })).toBe('tes 15 dernières parties');
    expect(scopeText({ kind: 'nouvelles', from: 0, n: 22, fresh: 22 })).toBe('tes 22 nouvelles parties');
  });
});

describe('programme dont le nouveau prend la suite', () => {
  const state = (id: string, n: number, patch: Partial<Plan> = {}) => ({ plan: planBefore(5, { id, ...patch }), done: doneN(n) });
  it('ignore un programme jamais commencé, ou d’une autre cadence', () => {
    const old = state('a', 7);
    expect(followed(state('b', 0), [old], 'rapid')).toEqual([old]);
    expect(followed(state('b', 3, { filter: 'blitz' }), [old], 'rapid')).toEqual([old]);
    expect(followed(null, [], 'rapid')).toEqual([]);
  });

  it('compte un programme terminé, quelle que soit sa source', () => {
    const list = followed(state('b', 7), [state('a', 7)], 'rapid');
    expect(predecessor(list, 'claude')?.id).toBe('b');
    expect(predecessor(list, 'regles')?.id).toBe('b');
  });

  it('laisse Claude tout lire la première fois, même au milieu d’un programme automatique', () => {
    expect(predecessor(followed(state('a', 2), [], 'rapid'), 'claude')).toBeNull();
    expect(predecessor(followed(state('a', 2), [], 'rapid'), 'regles')?.id).toBe('a');
    const claude = state('c', 2, { source: 'claude' });
    expect(predecessor(followed(claude, [state('a', 7)], 'rapid'), 'claude')?.id).toBe('c');
  });
});

describe('profil des parties récentes', () => {
  const scope = scopeSince(rapid, nth(9).t)!;
  const recent = recentOf(scope);

  it('ne contient que ces parties, avec le classement et le niveau du moment', () => {
    expect(recent.games).toBe(RECENT);
    expect(recent.analysed).toBe(rapid.slice(-RECENT).filter((g) => demoAnalyses.has(g.id)).length);
    expect(recent.from).toBe(nth(RECENT).t);
    expect(recent.to).toBe(full.to);
    expect(recent).toMatchObject({ rating: full.rating, level: full.level, ratings: full.ratings });
    const ids = new Set(rapid.slice(-RECENT).map((g) => g.id));
    for (const a of recent.axes) for (const x of a.examples) expect(ids.has(x.gameId)).toBe(true);
  });

  it('donne un programme complet, qui annonce sur quoi il porte', () => {
    const plan = rulePlan(recent, 20, scope, 'Bilan.');
    expect(plan).toMatchObject({ scope, analysed: recent.analysed, lastGame: full.to, suivi: 'Bilan.' });
    expect(plan.seances).toHaveLength(7);
    expect(plan.axes.length).toBeGreaterThan(0);
    expect(plan.resume).toMatch(/^Sur tes 15 dernières parties, /);
    expect(rulePlan(full, 20)).not.toHaveProperty('scope');
    expect(rulePlan(full, 20).resume).toMatch(/^Sur \d+\sparties analysées, /);
  });

  it('n’envoie à Claude aucune position plus ancienne, et dit quelle période il lit', () => {
    const games = new Map(demo.games.map((g) => [g.id, g]));
    const digest = buildDigest({ profile: recent, games, analyses: demoAnalyses, scope });
    expect(digest).toContain('Période étudiée : seulement ses parties récentes, dont 8 jouées depuis le programme précédent.');
    const refs = [...digest.matchAll(/^\[(\w+):\d+\]/gm)].map((m) => games.get(m[1])!);
    expect(refs.length).toBeGreaterThan(3);
    for (const g of refs) expect(g.t).toBeGreaterThanOrEqual(scope.from);
    expect(buildDigest({ profile: full, games, analyses: demoAnalyses })).not.toContain('Période étudiée');
    expect(buildDigest({ profile: recent, games, analyses: demoAnalyses, scope: { ...scope, fresh: 0 } })).toContain('aucune jouée depuis');
  });
});

describe('ce qui a bougé depuis le programme précédent', () => {
  it('se mesure seulement sur les parties jouées depuis', () => {
    const plan = planBefore(12);
    const id = plan.axes[0].mesure;
    expect(metricSince(plan, id, demo.games, demoAnalyses).n).toBeLessThanOrEqual(12);
    const text = followUp(plan, demo.games, demoAnalyses)!;
    expect(text).toMatch(/^Depuis ton programme précédent, en 12.parties : classement de [\d\s]+ à [\d\s]+, /);
    const games = new Map(demo.games.map((g) => [g.id, g]));
    const digest = buildDigest({ profile: full, games, analyses: demoAnalyses, previous: plan });
    expect(digest).toMatch(/partait de .+, objectif .+, .+ sur les \d+ parties jouées depuis/);
  });

  it('ne dit rien avec moins de cinq parties', () => {
    const plan = planBefore(4);
    expect(followUp(plan, demo.games, demoAnalyses)).toBeNull();
    const games = new Map(demo.games.map((g) => [g.id, g]));
    expect(buildDigest({ profile: full, games, analyses: demoAnalyses, previous: plan })).toContain('trop peu de parties depuis pour mesurer');
  });
});
