/** Adaptation au niveau du joueur : erreurs retenues, exercices, vocabulaire, adversaire. */
import { describe, expect, it } from 'vitest';
import { coachFor } from '../src/lib/coach/prompts';
import { depthOf, inReach, levelOf } from '../src/lib/stats/level';
import { axisOf, buildProfile, repeatedMistakes } from '../src/lib/stats/profile';
import { colourGap, resignFacts } from '../src/lib/training/evidence';
import { guideFor } from '../src/lib/training/library';
import { ENGINE_MIN, weakPick } from '../src/lib/training/playout';
import { rulePlan } from '../src/lib/training/rules';
import { buildBlocks, citedBy, hintFor, missedMate, seeded, teaches, type SessionContext } from '../src/lib/training/session';
import { whyError } from '../src/lib/training/why';
import type { ErrorRec, Game, GameAnalysis } from '../src/lib/types';
import { demo, demoAnalyses, demoNow } from './helpers';

const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const contextFor = (p: typeof profile, games: readonly Game[], analyses: ReadonlyMap<string, GameAnalysis>): SessionContext => ({
  profile: p,
  games,
  analyses,
  cards: {},
  skills: {},
  seen: [],
  puzzles: [],
  rating: p.rating,
  now: demoNow,
  cited: citedBy(null),
  random: seeded('test'),
});

describe('niveau', () => {
  const games = demo.games.map((g) => ({ ...g, me: 512, opp: 505 }));
  const p = buildProfile(demo.user, games, demoAnalyses, 'rapid', demoNow);
  const errorAt = (r: { gameId: string; ply: number }) => ({
    g: games.find((g) => g.id === r.gameId)!,
    e: demoAnalyses.get(r.gameId)!.errs.find((e) => e.ply === r.ply)!,
  });

  it('suit le classement', () => {
    expect([0, 480, 799, 800, 1199, 1200].map(levelOf)).toEqual(['avance', 'debutant', 'debutant', 'intermediaire', 'intermediaire', 'avance']);
    expect(p).toMatchObject({ rating: 512, level: 'debutant' });
    expect(profile.reach === null).toBe(profile.level === 'avance');
  });

  it('au début, ne retient que les erreurs visibles en un ou deux coups', () => {
    expect(p.reach).toBeGreaterThan(20);
    expect(p.reach).toBeLessThan(100);
    for (const a of p.axes) {
      expect(a.near).toBeLessThanOrEqual(a.loss + 1e-9);
      for (const r of a.examples) {
        const { g, e } = errorAt(r);
        expect(depthOf(g, e)).toBeLessThanOrEqual(2);
      }
    }
    const plan = rulePlan(p, 30);
    const all = plan.seances.flatMap((s) => buildBlocks(s, contextFor(p, games, demoAnalyses))).flatMap((b) => b.exercises);
    const own = all.flatMap((x) => (x.kind === 'revision' || (x.kind === 'gaffe' && x.blunder) ? [errorAt(x)] : []));
    expect(own.length).toBeGreaterThan(5);
    for (const { g, e } of own) expect(inReach('debutant', g, e)).toBe(true);
  });

  it('au début, commence par les mats les plus simples', () => {
    const block = { titre: '', blocs: [{ type: 'finale' as const, theme: null, minutes: 30, consigne: '' }] };
    const drills = buildBlocks(block, contextFor(p, games, demoAnalyses))[0].exercises.map((x) => x.kind === 'finale' && x.drill);
    expect(drills.map((d) => d && d.level)).toEqual(drills.map(() => 1));
    expect(drills[0]).toMatchObject({ id: 'mat-deux-tours' });
  });

  it('accepte plus de bons coups au début, et toujours un mat court manqué', () => {
    const e = { ply: 20, drop: 30, before: 0, way: 'subi', good: ['a', 'b', 'c'] } as unknown as ErrorRec;
    expect(teaches(e, 'debutant')).toBe(true);
    expect(teaches(e, 'avance')).toBe(false);
    expect(teaches({ ...e, good: ['a', 'b', 'c', 'd'] }, 'debutant')).toBe(false);
    expect(teaches({ ...e, before: -900 }, 'debutant')).toBe(false);
    const errors = [...demoAnalyses.values()].flatMap((a) => a.errs);
    const mates = errors.filter((x) => missedMate(x) !== null);
    expect(mates.length).toBeGreaterThan(0);
    for (const x of mates) {
      expect([1, 2]).toContain(missedMate(x));
      expect(teaches(x, 'avance')).toBe(true);
    }
  });

  it('au début, corrige une ouverture par un coup de développement', () => {
    const moves = 'e2e4 e7e5 g1f3 d7d6 b1c3 f7f5 f3e5';
    const g = { ...games[0], id: 'x', side: 'b', moves, score: 0 } as Game;
    // Après 3.Cc3, 3…c5 et 3…Cf6 se valent pour Stockfish.
    const a = (id: string) =>
      ({ id, ev: [30, 30, 30, 30, 30, 30, 260, 260], best: ['', '', '', '', '', 'c7c5', '', ''], errs: [{ ply: 5, side: 'b', good: ['c7c5', 'g8f6'] }] }) as unknown as GameAnalysis;
    const deep = ['x', 'y'].map((id) => ({ g: { ...g, id }, a: a(id) }));
    const at = (level: 'debutant' | 'avance') => repeatedMistakes(deep, () => 'Défense Philidor', level);
    expect(at('debutant')).toMatchObject([{ played: 'f7f5', best: 'g8f6', good: ['c7c5', 'g8f6'], n: 2, score: 0 }]);
    expect(at('avance')[0].best).toBe('c7c5');
  });

  it('donne à chaque exercice une consigne qui lui convient', () => {
    const guide = guideFor('debutant');
    const plan = rulePlan(p, 30);
    for (const b of plan.seances.flatMap((s) => s.blocs)) {
      if (b.type === 'finale' || b.type === 'ouverture' || b.type === 'conversion') expect(b.consigne).toBe(guide[b.type].consigne);
      if (b.type === 'puzzles') expect(b.consigne).not.toBe(guide.materiel.consigne);
    }
    const opening = { type: 'ouverture' as const, theme: null, consigne: guide.ouverture.consigne };
    const own = { kind: 'revision' as const, gameId: 'x', ply: 5, theme: 'pieceEnPrise' as const };
    expect(axisOf(own.theme)).toBe('materiel');
    expect(hintFor(opening, own, 'debutant')).toBe(guide.materiel.consigne);
    expect(hintFor(opening, { ...own, theme: 'ouverture' }, 'debutant')).toBe(guide.ouverture.consigne);
    expect(hintFor({ type: 'revision', theme: 'pion', consigne: 'Celle de Claude.' }, own, 'debutant')).toBe('Celle de Claude.');
    expect(hintFor({ type: 'revision', theme: null, consigne: 'Celle de Claude.' }, own, 'debutant')).toBe('Celle de Claude.');
    expect(hintFor(opening, { kind: 'partie', minutes: 15 }, 'debutant')).toBe(guide.ouverture.consigne);
  });

  it('adapte le vocabulaire et la longueur des variantes', () => {
    const plan = rulePlan(p, 20);
    for (const a of plan.axes) expect(a.titre).toBe(guideFor('debutant')[a.axe].titre);
    const { g, e } = errorAt(p.axes.find((a) => a.id === 'materiel')!.examples[0]);
    const simple = whyError(g, e, 'fr');
    const full = whyError({ ...g, me: 1500 }, e, 'fr');
    expect(simple.bad.moves.length).toBeLessThan(full.bad.moves.length);
    expect(full.bad.line.startsWith(simple.bad.line)).toBe(true);
    expect(simple.bad.text).toBe(full.bad.text);
    expect(simple.plain).toMatch(/^[\p{Lu}].* : /u);
    expect(full.plain).toBeNull();
    expect(coachFor('debutant')).toContain('deux coups d\'avance');
    expect(coachFor('avance')).not.toContain('Niveau :');
  });

  it('signale les abandons et l’écart entre les couleurs quand les parties le montrent', () => {
    expect(resignFacts({ ...p, ends: { ...p.ends, losses: { abandon: 0, mat: 9 } } })).toEqual([]);
    const quits = {
      ...p,
      record: { ...p.record, l: 24 },
      ends: { ...p.ends, losses: { abandon: 16, mat: 8 } },
      hopeless: { me: { n: 20, resigned: 11, points: 2.5 }, opp: { n: 23, resigned: 2, points: 7 } },
    };
    const facts = resignFacts(quits).join(' ').replace(/[\u00a0\u202f]/g, ' ');
    expect(facts).toContain('16 de tes 24 défaites');
    expect(facts).toContain('7 points en 21 parties');
    expect(facts).toContain('2,5 points en 9 parties');
    expect(resignFacts({ ...quits, level: 'avance' as const })).toEqual([]);
    const side = { w: 0, d: 0, l: 0, expected: 50 };
    expect(colourGap({ ...p, white: { ...side, n: 24, score: 62.5 }, black: { ...side, n: 22, score: 27.3 } })).toContain('noirs');
    expect(colourGap({ ...p, white: { ...side, n: 24, score: 52 }, black: { ...side, n: 22, score: 47 } })).toBeNull();
  });
});

describe('adversaire affaibli', () => {
  const lines = [
    { score: 200, depth: 10, moves: ['a'] },
    { score: 150, depth: 10, moves: ['b'] },
    { score: -400, depth: 10, moves: ['c'] },
  ];
  const share = (elo: number, uci: string): number => {
    const random = seeded(`${elo}`);
    let n = 0;
    for (let k = 0; k < 4000; k++) if (weakPick(lines, elo, random) === uci) n++;
    return n / 4000;
  };

  it('se trompe d’autant plus que le classement est bas', () => {
    expect(share(500, 'a')).toBeGreaterThan(share(500, 'b'));
    expect(share(500, 'c')).toBeGreaterThan(0.05);
    expect(share(500, 'c')).toBeLessThan(0.2);
    expect(share(1000, 'c')).toBeLessThan(share(500, 'c'));
    expect(share(ENGINE_MIN - 1, 'c')).toBeLessThan(0.01);
    expect(weakPick(lines.slice(0, 1), 500, () => 0.999)).toBe('a');
  });
});
