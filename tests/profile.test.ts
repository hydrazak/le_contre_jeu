import { describe, expect, it } from 'vitest';
import { record, rhythm } from '../src/lib/stats/base';
import { METRICS, computeMetric, metricDef, rollingSeries } from '../src/lib/stats/metrics';
import { AXES, buildProfile, mainClass } from '../src/lib/stats/profile';
import { BLOCK_TYPES, parseRef, planIsStale } from '../src/lib/training/plan';
import { rulePlan } from '../src/lib/training/rules';
import { DAY_PARTS } from '../src/lib/stats/base';
import { demo, demoAnalyses, demoNow } from './helpers';

const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);

describe('profil', () => {
  it('compte chaque partie une seule fois', () => {
    expect(profile.games).toBe(demo.games.length);
    expect(profile.white.n + profile.black.n).toBe(profile.games);
    expect(profile.record.w + profile.record.d + profile.record.l).toBe(profile.games);
    expect(profile.dayParts.reduce((s, d) => s + d.rec.n, 0)).toBe(profile.games);
    expect(DAY_PARTS).toHaveLength(4);
  });

  it('classe les chantiers par priorité et couvre toutes les erreurs', () => {
    expect(profile.axes.map((a) => a.id).sort()).toEqual([...AXES].sort());
    const p = profile.axes.map((a) => a.priority);
    expect(p).toEqual([...p].sort((a, b) => b - a));
    const byAxis = profile.axes.filter((a) => a.id !== 'conversion' && a.id !== 'temps').reduce((s, a) => s + a.loss, 0);
    const byTheme = profile.themes.reduce((s, t) => s + t.loss, 0);
    const byPhase = Object.values(profile.phaseLoss).reduce((s, x) => s + x.me, 0);
    expect(byAxis).toBeCloseTo(byTheme, 6);
    expect(byAxis).toBeCloseTo(byPhase, 6);
  });

  it('cite des positions qui existent', () => {
    for (const a of profile.axes) {
      for (const r of a.examples) {
        const e = demoAnalyses.get(r.gameId)!.errs.find((x) => x.ply === r.ply)!;
        const g = demo.games.find((x) => x.id === r.gameId)!;
        expect(e.side).toBe(g.side);
      }
    }
  });

  it('calcule chaque indicateur dans son échelle', () => {
    // Les inattentions n'existent que dans les parties triées par le joueur.
    expect(profile.metrics.inattention.value).toBeNull();
    for (const d of METRICS.filter((x) => x.id !== 'inattention')) {
      const m = profile.metrics[d.id];
      expect(m.value, d.id).not.toBeNull();
      expect(m.value!).toBeGreaterThanOrEqual(0);
      if (d.unit === '%') expect(m.value!).toBeLessThanOrEqual(100);
    }
    const rows = demo.games.map((g) => ({ g, a: demoAnalyses.get(g.id) }));
    expect(computeMetric(rows, 'score').value).toBeCloseTo(profile.record.score, 6);
    const series = rollingSeries(rows, 'precision');
    expect(series.length).toBeGreaterThan(10);
    expect(metricDef('precision').better).toBe('haut');
  });

  it('donne le même chiffre de manque de temps dans le bilan et dans les progrès', () => {
    const { clock, metrics } = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
    expect(clock!.zeitnot.n + clock!.calm.n).toBe(clock!.games);
    expect(metrics.zeitnot).toMatchObject({ n: clock!.games });
    expect(metrics.zeitnot.value).toBeCloseTo((100 * clock!.zeitnot.n) / clock!.games, 6);
  });

  it('reste utilisable sans aucune analyse, et sans aucune partie', () => {
    const bare = buildProfile('x', demo.games, new Map(), 'rapid', demoNow);
    expect(bare.analysed).toBe(0);
    expect(bare.axes).toEqual([]);
    expect(bare.metrics.precision.value).toBeNull();
    expect(bare.metrics.score.value).toBeCloseTo(profile.record.score, 6);
    expect(buildProfile('x', [], new Map(), 'toutes', demoNow).games).toBe(0);
    expect(mainClass([])).toBe('toutes');
    expect(record([]).score).toBe(0);
  });

  it('sépare les séances de jeu espacées de plus d’une heure', () => {
    const r = rhythm(demo.games);
    expect(r.early.n + r.middle.n + r.late.n).toBe(demo.games.length);
  });
});

describe('programme sans Claude', () => {
  const plan = rulePlan(profile, 20);

  it('propose sept séances de la bonne durée', () => {
    expect(plan.seances).toHaveLength(7);
    for (const minutes of [10, 20, 30, 45]) {
      for (const s of rulePlan(profile, minutes).seances) {
        expect(s.blocs.reduce((t, b) => t + b.minutes, 0)).toBe(minutes);
        expect(s.blocs.every((b) => b.minutes >= 5 && BLOCK_TYPES.includes(b.type))).toBe(true);
      }
    }
    expect(plan.seances.some((s) => s.blocs.some((b) => b.type === 'partie'))).toBe(true);
  });

  it('vise des objectifs meilleurs que l’état actuel', () => {
    for (const a of plan.axes) {
      const now = profile.metrics[a.mesure].value!;
      expect(metricDef(a.mesure).better === 'haut' ? a.cible > now : a.cible < now).toBe(true);
      for (const id of a.exemples) expect(demoAnalyses.has(parseRef(id).gameId)).toBe(true);
    }
  });

  it('se périme avec les nouvelles parties, pas avec le temps seul', () => {
    const later = plan.at + 30 * 86400;
    expect(planIsStale(plan, 0, 0, later)).toBe(false);
    expect(planIsStale(plan, 6, 0, later)).toBe(true);
    expect(planIsStale(plan, 6, 0, plan.at + 86400)).toBe(false);
    expect(planIsStale(plan, 20, 0, plan.at + 86400)).toBe(true);
    expect(planIsStale(plan, 0, 7, plan.at + 86400)).toBe(true);
  });
});
