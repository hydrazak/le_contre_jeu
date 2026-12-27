/** Séances commencées : reprises au même exercice, même par une version plus récente de l'app. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Playout } from '../src/lib/training/playout';
import type { Engine } from '../src/lib/engine/uci';
import { buildProfile } from '../src/lib/stats/profile';
import { DRILLS } from '../src/lib/training/drills';
import { withoutSlips } from '../src/lib/training/flags';
import { refId } from '../src/lib/training/plan';
import { rulePlan } from '../src/lib/training/rules';
import { answered, exercisesOf, nextSession, reviveRun, type OpenRun } from '../src/lib/training/run';
import { buildBlocks, citedBy, seeded, type Block, type Exercise } from '../src/lib/training/session';
import type { Puzzle } from '../src/lib/training/puzzles';
import { demo, demoAnalyses, demoNow } from './helpers';

type Row = [string, string, string, number, string];
const puzzles: Puzzle[] = (JSON.parse(readFileSync(new URL('../public/data/puzzles.json', import.meta.url), 'utf8')) as Row[]).map(
  ([id, fen, moves, rating, codes]) => ({ id, fen, moves: moves.split(' '), rating, codes }),
);
const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const plan = rulePlan(profile, 45);
const blocksOf = (i: number): Block[] =>
  buildBlocks(plan.seances[i], {
    profile,
    games: demo.games,
    analyses: demoAnalyses,
    cards: {},
    skills: {},
    seen: [],
    puzzles,
    rating: 1200,
    now: demoNow,
    cited: citedBy(plan),
    random: seeded(`essai:${i}`),
  });
const run = (blocks: Block[], n: number, patch: Partial<OpenRun> = {}): OpenRun => ({
  plan: plan.id,
  blocks,
  results: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i % 2 === 0])),
  t: demoNow,
  ...patch,
});
const revive = (r: OpenRun, analyses: Parameters<typeof reviveRun>[2] = demoAnalyses, games = demo.games): OpenRun => reviveRun(r, games, analyses);
const kinds = ['revision', 'gaffe', 'conversion'];
/** Une séance qui rejoue des erreurs, et le rang de l'une d'elles, pas la première. */
const withErrors = (() => {
  for (let i = 0; i < plan.seances.length; i++) {
    const items = exercisesOf(blocksOf(i));
    const at = items.findIndex((x, k) => k >= 2 && x.kind === 'revision');
    if (at > 0) return { index: i, at };
  }
  throw new Error('aucune séance avec révisions');
})();

describe('séance commencée', () => {
  it('revient telle quelle après enregistrement, au même exercice', () => {
    for (let i = 0; i < plan.seances.length; i++) {
      const blocks = blocksOf(i);
      const total = exercisesOf(blocks).length;
      for (const n of [0, 1, total - 1]) {
        const before = run(blocks, n);
        const after = revive(JSON.parse(JSON.stringify(before)));
        expect(JSON.parse(JSON.stringify(after))).toEqual(JSON.parse(JSON.stringify(before)));
        expect(answered(after.results)).toBe(n);
        expect(exercisesOf(after.blocks)).toHaveLength(total);
      }
    }
  });

  it('tient dans un document claude.ai, même avec les sept séances en cours', () => {
    const all = Object.fromEntries(plan.seances.map((_, i) => [i, run(blocksOf(i), 5, { game: { moves: Array(120).fill('e2e4'), clean: true } })]));
    expect(JSON.stringify({ v: all }).length).toBeLessThan(100_000);
  });

  it('saute une erreur mise de côté entre-temps, sans décaler les réponses déjà données', () => {
    const { index, at } = withErrors;
    const blocks = blocksOf(index);
    const items = exercisesOf(blocks);
    const gone = items[at] as Extract<Exercise, { kind: 'revision' }>;
    const work = withoutSlips(demoAnalyses, { [refId(gone)]: { i: 1, t: demoNow } });
    // Pas encore faite : elle disparaît.
    const later = exercisesOf(revive(run(blocks, at), work).blocks);
    expect(later).toHaveLength(items.length - 1);
    expect(later).toEqual(items.filter((x) => x !== gone));
    // Déjà faite : elle reste, et la suite reprend au même endroit.
    const after = revive(run(blocks, at + 1), work);
    expect(exercisesOf(after.blocks)).toEqual(items);
    expect(answered(after.results)).toBe(at + 1);
  });

  it('ne garde que ce qui ne dépend pas des parties si elles ont disparu', () => {
    const blocks = blocksOf(withErrors.index);
    const left = exercisesOf(revive(run(blocks, 0), new Map(), []).blocks);
    expect(left.some((x) => kinds.includes(x.kind))).toBe(false);
    expect(left).toHaveLength(exercisesOf(blocks).filter((x) => !kinds.includes(x.kind)).length);
  });

  it('retrouve la position en cours contre Stockfish, sauf si l’exercice a changé', () => {
    const drill = DRILLS[0];
    const open = (d: typeof drill): OpenRun =>
      run([{ type: 'finale', theme: null, consigne: '', exercises: [{ kind: 'finale', drill: d }] }], 0, { game: { moves: ['a1a2'], clean: false } });
    expect(revive(open(drill)).game).toEqual({ moves: ['a1a2'], clean: false });
    // La fiche a été corrigée depuis : nouvelle position, on repart de zéro.
    const moved = revive(open({ ...drill, fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', titre: 'ancienne' }));
    expect(moved.game).toBeUndefined();
    expect(exercisesOf(moved.blocks)).toEqual([{ kind: 'finale', drill }]);
  });

  it('relit un enregistrement fait par la première version', () => {
    // Texte figé : si ce test casse, les séances en cours des joueurs seraient perdues à la mise à jour.
    const saved = JSON.parse(
      `{"2":{"plan":"r1790000000","t":1790003600,"results":{"0":true,"1":false},"blocks":[
        {"type":"puzzles","theme":"fourchette","consigne":"Cherche le coup double.","minutes":10,"exercises":[
          {"kind":"puzzles","theme":"fourchette","puzzle":{"id":"00abc","fen":"r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3","moves":["f1c4","c6d4"],"rating":700,"codes":"f"}},
          {"kind":"puzzles","theme":null,"puzzle":{"id":"00abd","fen":"r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3","moves":["f1c4","c6d4"],"rating":720,"codes":"f"}}]},
        {"type":"finale","theme":null,"consigne":"Prends ton temps.","minutes":5,"exercises":[{"kind":"finale","drill":${JSON.stringify(DRILLS[1])}}]},
        {"type":"partie","theme":null,"consigne":"Regarde ce que menace son coup.","minutes":10,"exercises":[{"kind":"partie","minutes":10}]}],
        "game":{"moves":["e1e2"],"clean":true}}}`,
    ) as Record<number, OpenRun>;
    const back = revive(saved[2]);
    expect(answered(back.results)).toBe(2);
    expect(exercisesOf(back.blocks).map((x) => x.kind)).toEqual(['puzzles', 'puzzles', 'finale', 'partie']);
    expect(back.game).toEqual({ moves: ['e1e2'], clean: true });
  });

  it('propose d’abord la séance laissée en cours, puis la première pas encore faite', () => {
    const r = (t: number, id = plan.id): OpenRun => run([], 0, { t, plan: id });
    expect(nextSession(plan, {}, {})).toBe(0);
    expect(nextSession(plan, { 0: 1, 1: 1 }, {})).toBe(2);
    expect(nextSession(plan, { 0: 1 }, { 4: r(10), 3: r(20) })).toBe(3);
    // Une séance déjà terminée qu'on refait, ou celle d'un ancien programme, ne passe pas devant.
    expect(nextSession(plan, { 0: 1 }, { 0: r(30), 5: r(40, 'ancien') })).toBe(1);
    expect(nextSession(plan, Object.fromEntries(plan.seances.map((_, i) => [i, 1])), { 2: r(9) })).toBe(-1);
  });
});

describe('position en cours contre Stockfish', () => {
  const setup = { fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', side: 'w', goal: 'gagner', plies: null } as unknown as ConstructorParameters<typeof Playout>[0];
  it('reprend après les coups joués, et repart de zéro si un coup est devenu impossible', () => {
    const p = new Playout(setup, {} as Engine);
    p.resume(['e1d2', 'e5d5']);
    expect(p.moves).toEqual(['e1d2', 'e5d5']);
    expect(p.myTurn()).toBe(true);
    const q = new Playout(setup, {} as Engine);
    q.resume(['e1d2', 'a7a8']);
    expect(q.moves).toEqual([]);
  });
});
