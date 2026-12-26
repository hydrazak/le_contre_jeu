/** Erreurs mises de côté, marques prises pendant la partie, adaptation au niveau. */
import { describe, expect, it } from 'vitest';
import { fromPgn } from '../src/lib/chesscom/parse';
import { buildDigest, knownRef } from '../src/lib/coach/digest';
import { describeGame } from '../src/lib/coach/coach';
import { coachFor } from '../src/lib/coach/prompts';
import { depthOf, inReach, levelOf } from '../src/lib/stats/level';
import { errorsOf } from '../src/lib/stats/metrics';
import { axisOf, buildProfile, repeatedMistakes } from '../src/lib/stats/profile';
import { LIMIT, trimFlags } from '../src/lib/store/schema';
import { colourGap, resignFacts } from '../src/lib/training/evidence';
import { toSort, withoutSlips, type Flags } from '../src/lib/training/flags';
import { guideFor } from '../src/lib/training/library';
import { ENGINE_MIN, weakPick } from '../src/lib/training/playout';
import { refId } from '../src/lib/training/plan';
import { rulePlan } from '../src/lib/training/rules';
import { buildBlocks, citedBy, dueCards, hintFor, missedMate, seeded, teaches, type SessionContext } from '../src/lib/training/session';
import { matchTaps, readTaps } from '../src/lib/training/taps';
import { whyError } from '../src/lib/training/why';
import { DROP, type ErrorRec, type Game, type GameAnalysis } from '../src/lib/types';
import { demo, demoAnalyses, demoNow, PGN_TEXT } from './helpers';

const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const idsOf = (keep: (g: Game, a: GameAnalysis, ply: number) => boolean): string[] =>
  demo.games.flatMap((g) => {
    const a = demoAnalyses.get(g.id);
    return a ? errorsOf(g, a, 0).filter((e) => keep(g, a, e.ply)).map((e) => refId({ gameId: g.id, ply: e.ply })) : [];
  });
const flag = (ids: readonly string[], i: 0 | 1 = 1): Flags => Object.fromEntries(ids.map((id) => [id, { i, t: 1 }]));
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

describe('erreurs mises de côté', () => {
  const themeOf = (a: GameAnalysis, ply: number) => a.errs.find((e) => e.ply === ply)!;
  const hung = idsOf((_g, a, ply) => {
    const e = themeOf(a, ply);
    return e.theme === 'pieceEnPrise' && e.way === 'subi' && e.drop >= 10;
  });
  const flags = flag(hung);
  const work = withoutSlips(demoAnalyses, flags);
  const sorted = buildProfile(demo.user, demo.games, work, 'rapid', demoNow);

  it('ne touche ni aux analyses d’origine, ni aux parties jamais triées', () => {
    expect(hung.length).toBeGreaterThan(5);
    const [gameId, ply] = [hung[0].slice(0, hung[0].lastIndexOf(':')), Number(hung[0].split(':').at(-1))];
    expect(demoAnalyses.get(gameId)!.errs.some((e) => e.ply === ply)).toBe(true);
    expect(work.get(gameId)!.errs.some((e) => e.ply === ply)).toBe(false);
    expect(work.get(gameId)!.aside!.some((e) => e.ply === ply)).toBe(true);
    const other = demo.games.find((g) => demoAnalyses.has(g.id) && !hung.some((id) => id.startsWith(g.id)))!;
    expect(work.get(other.id)).toBe(demoAnalyses.get(other.id));
    expect(withoutSlips(demoAnalyses, {})).toBe(demoAnalyses);
  });

  it('garde la même copie tant que le tri ne change pas', () => {
    const gameId = hung[0].slice(0, hung[0].lastIndexOf(':'));
    expect(withoutSlips(demoAnalyses, { ...flags }).get(gameId)).toBe(work.get(gameId));
    expect(withoutSlips(demoAnalyses, flag([hung[0]], 0)).get(gameId)).toMatchObject({ aside: [] });
  });

  it('sortent des chantiers, pas des chiffres bruts', () => {
    expect(profile.metrics.piecesEnPrise.value).toBeGreaterThan(0);
    expect(sorted.metrics.piecesEnPrise.value).toBe(0);
    for (const id of ['precision', 'gaffes', 'fautes', 'score', 'conversion'] as const) expect(sorted.metrics[id].value).toBe(profile.metrics[id].value);
    expect(sorted.aside.n).toBe(hung.length);
    expect(sorted.aside.axes.materiel).toBe(hung.length);
    const loss = (p: typeof profile) => p.axes.filter((a) => a.id !== 'conversion' && a.id !== 'temps').reduce((s, a) => s + a.loss, 0);
    expect(loss(sorted) + sorted.aside.loss).toBeCloseTo(loss(profile), 6);
    const games = new Set(hung.map((id) => id.slice(0, id.lastIndexOf(':')))).size;
    expect(sorted.metrics.inattention).toMatchObject({ n: games, ref: null });
    expect(sorted.metrics.inattention.value).toBeCloseTo(hung.length / games, 6);
  });

  it('ne reviennent ni en exercice, ni en exemple, ni en révision', () => {
    const cited = sorted.axes.flatMap((a) => a.examples.map(refId));
    expect(cited.filter((id) => hung.includes(id))).toEqual([]);
    const plan = rulePlan(sorted, 45);
    const served = plan.seances
      .flatMap((s) => buildBlocks(s, contextFor(sorted, demo.games, work)))
      .flatMap((b) => b.exercises)
      .flatMap((x) => (x.kind === 'revision' || (x.kind === 'gaffe' && x.blunder) || x.kind === 'conversion' ? [refId(x)] : []));
    expect(served.length).toBeGreaterThan(10);
    expect(served.filter((id) => hung.includes(id))).toEqual([]);
    const card = { id: hung[0], due: demoNow - 10, step: 0, seen: 1, ok: 1, last: demoNow - 90000 };
    expect(dueCards({ cards: { [hung[0]]: card }, analyses: demoAnalyses, now: demoNow })).toEqual([hung[0]]);
    expect(dueCards({ cards: { [hung[0]]: card }, analyses: work, now: demoNow })).toEqual([]);
  });

  it('sont signalées à Claude, sans pouvoir servir d’exemple', () => {
    const games = new Map(demo.games.map((g) => [g.id, g]));
    const digest = buildDigest({ profile: sorted, games, analyses: work });
    expect(digest).toContain('Erreurs d’inattention mises de côté par le joueur');
    expect(digest).toContain(`${hung.length} erreurs`);
    for (const id of hung) expect(digest).not.toContain(`[${id}]`);
    expect(knownRef(hung[0], work)).toBe(false);
    expect(buildDigest({ profile, games, analyses: demoAnalyses })).not.toContain('mises de côté');
    const g = games.get(hung[0].slice(0, hung[0].lastIndexOf(':')))!;
    const text = describeGame(g, work.get(g.id));
    expect(text).toContain('Mise de côté par le joueur : inattention.');
    expect(text.replaceAll(' Mise de côté par le joueur : inattention.', '')).toBe(describeGame(g, demoAnalyses.get(g.id)));
  });

  it('le programme signale que ses chiffres ne les comptent pas', () => {
    expect(rulePlan(sorted, 20).aside).toBe(hung.length);
    expect(rulePlan(profile, 20).aside).toBe(0);
  });

  it('se trient partie par partie, de la plus récente à la plus ancienne', () => {
    const level = 'debutant';
    const list = toSort(demo.games, demoAnalyses, {}, level, 5);
    const ids = list.map(({ g, e }) => refId({ gameId: g.id, ply: e.ply }));
    expect(new Set(list.map(({ g }) => g.id)).size).toBe(5);
    for (const { g, e } of list) {
      expect(e.side).toBe(g.side);
      expect(e.drop).toBeGreaterThanOrEqual(DROP.erreur);
      expect(inReach(level, g, e)).toBe(true);
    }
    for (let i = 1; i < list.length; i++) {
      const [p, q] = [list[i - 1], list[i]];
      expect(p.g.t > q.g.t || (p.g.id === q.g.id && p.e.ply < q.e.ply)).toBe(true);
    }
    // Triée dans un sens ou dans l'autre, une erreur ne se représente plus, et des parties plus anciennes prennent le relais.
    const next = toSort(demo.games, demoAnalyses, { ...flag(ids.slice(0, 1)), ...flag(ids.slice(1), 0) }, level, 5);
    expect(next.length).toBeGreaterThan(0);
    expect(next.filter(({ g, e }) => ids.includes(refId({ gameId: g.id, ply: e.ply })))).toEqual([]);
    expect(Math.max(...next.map(({ g }) => g.t))).toBeLessThanOrEqual(Math.min(...list.map(({ g }) => g.t)));
    expect(toSort(demo.games, new Map(), {}, level, 5)).toEqual([]);
  });

  it('garde les tris les plus récents', () => {
    const many: Flags = Object.fromEntries(Array.from({ length: LIMIT.flags + 10 }, (_, k) => [`g:${k}`, { i: 1 as const, t: k }]));
    const kept = trimFlags(many);
    expect(Object.keys(kept)).toHaveLength(LIMIT.flags);
    expect(kept['g:9']).toBeUndefined();
    expect(kept[`g:${LIMIT.flags + 9}`]).toBeDefined();
    expect(trimFlags(flags)).toBe(flags);
  });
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

describe('marques prises pendant la partie', () => {
  const local = (h: number, m: number, s: number): number => new Date(2026, 11, 25, h, m, s).getTime() / 1000;

  it('lit les heures telles que les téléphones les écrivent', () => {
    const at = local(21, 3, 7);
    for (const line of ['2026-12-25T21:03:07', '2026-12-25 21:03:07', '2026-12-25_21-03-07', '25/12/2026 21:03:07', '25/12/2026 à 21:03:07', '25 déc. 2026 à 21:03:07', '25 décembre 2026 à 21:03:07', '- 25 dec 2026, 21:03:07 inattention', String(at), String(at * 1000)]) {
      expect(readTaps(line), line).toEqual([{ at, exact: true }]);
    }
    // Certains téléphones n'écrivent pas les zéros de tête.
    for (const line of ['25/12/2026 9:3:7', '25/12/2026 09:03:07', '25 déc. 2026 à 9 h 3 min 7']) expect(readTaps(line), line).toEqual([{ at: local(9, 3, 7), exact: true }]);
    expect(readTaps('25 déc. 2026 à 21:03')).toEqual([{ at: local(21, 3, 0), exact: false }]);
    expect(readTaps('2026-12-25T21:03:07+01:00')).toEqual([{ at: Date.UTC(2026, 11, 25, 20, 3, 7) / 1000, exact: true }]);
    expect(readTaps('2026-12-25T20:03:07Z')).toEqual([{ at: Date.UTC(2026, 11, 25, 20, 3, 7) / 1000, exact: true }]);
    expect(readTaps('Inattention\n\n31/02/2026 10:00:00\n25/12/2026 25:00')).toEqual([]);
    expect(readTaps(`${at + 60}\r\n${at}`).map((t) => t.at)).toEqual([at, at + 60]);
  });

  const { games } = fromPgn(PGN_TEXT, 'Bob');
  const g = games[0];
  const err = (ply: number, drop: number) => ({ ply, side: ply % 2 ? 'b' : 'w', drop }) as GameAnalysis['errs'][number];
  const a = { id: g.id, errs: [err(4, 40), err(5, 90)] } as unknown as GameAnalysis;
  const known = new Map([[g.id, a]]);
  const start = Date.UTC(2026, 10, 3, 18, 20, 11) / 1000;
  const tap = (seconds: number, exact = true) => ({ at: start + seconds, exact });

  it('retrouve la partie, puis l’erreur qui précède', () => {
    expect(g).toMatchObject({ side: 'b', t0: start });
    // 3…Cf6 tombe vers 43 secondes : la marque prise juste après le désigne, celle d'avant ne désigne rien.
    expect(matchTaps([tap(48)], games, known)).toEqual({ found: [`${g.id}:5`], clean: 0, waiting: 0, unknown: 0 });
    expect(matchTaps([tap(20)], games, known)).toMatchObject({ found: [], clean: 1 });
    // Deux pressions pour la même erreur n'en font qu'une, même après la fin de la partie.
    expect(matchTaps([tap(48), tap(50), tap(g.t - start + 60)], games, known)).toEqual({ found: [`${g.id}:5`], clean: 0, waiting: 0, unknown: 0 });
  });

  it('dit ce qu’elle ne peut pas rattacher', () => {
    expect(matchTaps([tap(-3600), tap(g.t - start + 900)], games, known)).toMatchObject({ found: [], unknown: 2 });
    expect(matchTaps([tap(48)], games, new Map())).toMatchObject({ found: [], waiting: 1 });
    expect(matchTaps([], games, known)).toEqual({ found: [], clean: 0, waiting: 0, unknown: 0 });
    expect(matchTaps([tap(48)], [{ ...g, clk: null }], known)).toMatchObject({ unknown: 1 });
  });

  it('sans les secondes, cherche jusqu’à la fin de la minute', () => {
    expect(matchTaps([tap(-11, false)], games, known)).toMatchObject({ found: [`${g.id}:5`] });
  });
});
