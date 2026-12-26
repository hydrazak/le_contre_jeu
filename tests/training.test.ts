import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legalMove, movesOf, posAt, posFromFen, sideAt } from '../src/lib/chess/position';
import { winPct } from '../src/lib/chess/score';
import { buildProfile } from '../src/lib/stats/profile';
import { pickPuzzles, startSkill, updateSkill, type Puzzle } from '../src/lib/training/puzzles';
import { metricText } from '../src/lib/format';
import { METRICS, metricDef, type MetricId } from '../src/lib/stats/metrics';
import { measureFor, rulePlan, targetFor } from '../src/lib/training/rules';
import { buildBlocks, citedBy, dueCards, seeded, type SessionContext } from '../src/lib/training/session';
import { INTERVALS, isDue, isMastered, reviewCard, type Card } from '../src/lib/training/srs';
import type { BlockType, PlanSession } from '../src/lib/training/plan';
import { demo, demoAnalyses, demoNow } from './helpers';

type Row = [string, string, string, number, string];
const puzzles: Puzzle[] = (JSON.parse(readFileSync(new URL('../public/data/puzzles.json', import.meta.url), 'utf8')) as Row[]).map(
  ([id, fen, moves, rating, codes]) => ({ id, fen, moves: moves.split(' '), rating, codes }),
);
const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const plan = rulePlan(profile, 20);
const ctx = (patch: Partial<SessionContext> = {}): SessionContext => ({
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
  random: seeded('test'),
  ...patch,
});
const only = (type: BlockType, minutes = 20): PlanSession => ({ titre: '', blocs: [{ type, theme: 'pieceEnPrise', minutes, consigne: '' }] });

describe('répétition espacée', () => {
  it('allonge les intervalles après chaque réussite et repart au début après un échec', () => {
    let card: Card | undefined;
    let t = Date.UTC(2026, 5, 1, 9) / 1000;
    for (const days of INTERVALS) {
      card = reviewCard(card, 'x', true, t);
      expect(Math.round((card.due - t) / 86400)).toBeGreaterThanOrEqual(days - 1);
      expect(isDue(card, card.due)).toBe(true);
      expect(isDue(card, card.due - 1)).toBe(false);
      t = card.due + 3600;
    }
    expect(isMastered(card!)).toBe(true);
    const failed = reviewCard(card, 'x', false, t);
    expect(isMastered(failed)).toBe(false);
    expect(failed.due - t).toBeLessThanOrEqual(86400);
    expect(failed).toMatchObject({ seen: INTERVALS.length + 1, ok: INTERVALS.length });
  });
});

describe('exercices tactiques', () => {
  it('contient des exercices valides, jouables jusqu’au bout', () => {
    expect(puzzles.length).toBeGreaterThan(5000);
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
    for (const p of puzzles.filter((_, i) => i % 23 === 0)) {
      const pos = posFromFen(p.fen);
      expect(p.moves.length % 2, p.id).toBe(0);
      for (const uci of p.moves) {
        const m = legalMove(pos, uci);
        expect(m, `${p.id} ${uci}`).not.toBeNull();
        pos.play(m!);
      }
    }
  });

  it('choisit au bon niveau, jamais deux fois le même', () => {
    const a = pickPuzzles(puzzles, 'fourchette', 1300, new Set(), 10, seeded('a'));
    expect(a).toHaveLength(10);
    for (const p of a) expect(Math.abs(p.rating - 1150)).toBeLessThanOrEqual(350);
    const b = pickPuzzles(puzzles, 'fourchette', 1300, new Set(a.map((p) => p.id)), 10, seeded('a'));
    expect(b.some((p) => a.some((q) => q.id === p.id))).toBe(false);
  });

  it('ajuste le niveau dans le bon sens', () => {
    const s = startSkill(1200);
    expect(s.r).toBe(1350);
    expect(updateSkill(s, 1350, true).r).toBeGreaterThan(s.r);
    expect(updateSkill(s, 1350, false).r).toBeLessThan(s.r);
    expect(updateSkill(s, 1900, true).r - s.r).toBeGreaterThan(updateSkill(s, 1000, true).r - s.r);
  });
});

describe('objectifs', () => {
  const at = (patch: Partial<Record<MetricId, number | null>>) => ({
    ...profile,
    metrics: { ...profile.metrics, ...Object.fromEntries(Object.entries(patch).map(([id, value]) => [id, { ...profile.metrics[id as MetricId], value }])) },
  });

  it('garde l’indicateur du chantier quand il peut progresser', () => {
    expect(measureFor(profile, 'fautes')).toBe('fautes');
    expect(measureFor(at({ piecesEnPrise: 0.4 }), 'piecesEnPrise')).toBe('piecesEnPrise');
  });

  it('en choisit un autre quand il est inconnu ou déjà au mieux', () => {
    expect(measureFor(at({ piecesEnPrise: 0 }), 'piecesEnPrise')).toBe('fautes');
    expect(measureFor(at({ precisionFinale: null }), 'precisionFinale')).toBe('fautes');
    expect(measureFor(at({ conversion: 100 }), 'conversion', ['fautes'])).toBe('precision');
  });

  it('affiche un objectif différent du départ, même pour un petit taux', () => {
    for (const id of METRICS.map((m) => m.id))
      for (const value of metricDef(id).unit === '%' ? [3, 12.4, 38, 61.2, 88] : [0.05, 0.08, 0.12, 0.2, 0.31, 0.95, 1, 1.4, 2.8])
        for (const ref of [null, value * 0.7, value * 0.97, value * 1.3]) {
          const p = { ...profile, metrics: { ...profile.metrics, [id]: { ...profile.metrics[id], value, ref } } };
          expect(`${id} ${value} ${ref} ${metricText(id, targetFor(p, id))}`).not.toBe(`${id} ${value} ${ref} ${metricText(id, value)}`);
        }
  });

  it('vise toujours mieux que le départ, sans donner deux fois le même objectif', () => {
    const p = at({ piecesEnPrise: 0, tactiquesRatees: 0, tactiquesSubies: null });
    const { axes, depart } = rulePlan(p, 20);
    expect(new Set(axes.map((a) => a.mesure)).size).toBe(axes.length);
    for (const a of axes) {
      const from = depart[a.mesure]!;
      expect(metricDef(a.mesure).better === 'bas' ? a.cible < from : a.cible > from).toBe(true);
    }
  });
});

describe('séances', () => {
  it('remplit chaque séance du programme avec des exercices', () => {
    for (const s of plan.seances) {
      const blocks = buildBlocks(s, ctx());
      expect(blocks).toHaveLength(s.blocs.length);
      for (const b of blocks) expect(b.exercises.length).toBeGreaterThan(0);
      const ids = blocks.flatMap((b) => b.exercises).map((x) => ('gameId' in x ? `${x.gameId}:${x.ply}` : JSON.stringify(x)));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('donne toujours la même séance tant que rien n’a changé', () => {
    const run = () => buildBlocks(plan.seances[0], ctx({ random: seeded('s') }));
    expect(run()).toEqual(run());
  });

  it('ne propose à rejouer que mes propres erreurs, avec une solution nette', () => {
    const [b] = buildBlocks(only('revision'), ctx());
    for (const x of b.exercises) {
      if (x.kind !== 'revision') throw new Error('type inattendu');
      const g = demo.games.find((y) => y.id === x.gameId)!;
      const e = demoAnalyses.get(x.gameId)!.errs.find((y) => y.ply === x.ply)!;
      expect(sideAt(x.ply)).toBe(g.side);
      expect(e.good!.length).toBeLessThanOrEqual(2);
      expect(e.good).not.toContain(e.played);
      for (const uci of e.good!) expect(legalMove(posAt(g.moves, x.ply), uci)).not.toBeNull();
    }
  });

  it('fait passer les révisions dues avant les nouvelles positions', () => {
    const [first] = buildBlocks(only('revision'), ctx());
    const x = first.exercises.at(-1)!;
    if (x.kind !== 'revision') throw new Error('type inattendu');
    const id = `${x.gameId}:${x.ply}`;
    const due: Card = { id, due: demoNow - 10, step: 0, seen: 1, ok: 1, last: demoNow - 90000 };
    const [again] = buildBlocks(only('revision'), ctx({ cards: { [id]: due } }));
    expect(again.exercises[0]).toMatchObject({ gameId: x.gameId, ply: x.ply });
    expect(dueCards({ cards: { [id]: due }, analyses: demoAnalyses, now: demoNow })).toEqual([id]);
    const [later] = buildBlocks(only('revision'), ctx({ cards: { [id]: { ...due, due: demoNow + 86400 } } }));
    expect(later.exercises.some((y) => y.kind === 'revision' && y.gameId === x.gameId && y.ply === x.ply)).toBe(false);
  });

  it('mélange à parts égales gaffes et coups sûrs', () => {
    const [b] = buildBlocks(only('gaffe', 10), ctx());
    const list = b.exercises.filter((x) => x.kind === 'gaffe');
    const bad = list.filter((x) => x.blunder);
    expect(Math.abs(bad.length * 2 - list.length)).toBeLessThanOrEqual(1);
    for (const x of list) {
      const g = demo.games.find((y) => y.id === x.gameId)!;
      const a = demoAnalyses.get(x.gameId)!;
      expect(sideAt(x.ply)).toBe(g.side);
      expect(movesOf(g.moves)[x.ply]).toBeDefined();
      const sign = g.side === 'w' ? 1 : -1;
      const loss = winPct(sign * a.ev[x.ply]) - winPct(sign * a.ev[x.ply + 1]);
      if (x.blunder) expect(a.errs.find((e) => e.ply === x.ply)!.drop).toBeGreaterThanOrEqual(15);
      else expect(loss).toBeLessThanOrEqual(2);
    }
  });

  it('remplace un bloc sans matière par des exercices', () => {
    const [b] = buildBlocks(only('revision'), ctx({ games: [], analyses: new Map() }));
    expect(b.type).toBe('puzzles');
    expect(b.exercises.length).toBeGreaterThan(5);
  });

  it('propose des positions gagnantes mal conclues', () => {
    const [b] = buildBlocks(only('conversion', 30), ctx());
    for (const x of b.exercises) {
      if (x.kind !== 'conversion') continue;
      const g = demo.games.find((y) => y.id === x.gameId)!;
      expect(g.score).toBeLessThan(1);
      expect(winPct(demoAnalyses.get(g.id)!.errs.find((e) => e.ply === x.ply)!.before)).toBeGreaterThanOrEqual(80);
    }
    expect(b.exercises.some((x) => x.kind === 'conversion')).toBe(true);
  });
});
