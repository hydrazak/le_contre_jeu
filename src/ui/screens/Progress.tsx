import { useMemo, useState } from 'react';
import { dateLong, dateShort, metricText, monthYear, num, pct, plural, signed } from '../../lib/format';
import { ratingSeries } from '../../lib/stats/base';
import { METRICS, metricDef, rollingSeries, type MetricId, type MetricValue } from '../../lib/stats/metrics';
import { filterGames, mainClass } from '../../lib/stats/profile';
import { CLASS_LABEL } from '../../lib/training/labels';
import { metricSince } from '../../lib/training/since';
import { isMastered } from '../../lib/training/srs';
import type { TimeClass } from '../../lib/types';
import type { PlanState } from '../../lib/store/schema';
import { Figures, LineChart, perDay } from '../charts';
import { Section } from '../kit';
import { Status } from '../Status';
import { useApp } from '../useApp';
import { FilterPicker, ScreenHead } from './Head';

const MAIN: readonly MetricId[] = ['precision', 'gaffes', 'piecesEnPrise', 'tactiquesRatees', 'tactiquesSubies', 'conversion', 'precisionFinale', 'defaitesTemps'];

export function ProgressScreen() {
  const games = useApp((s) => s.games);
  const filter = useApp((s) => s.filter);
  const profile = useApp((s) => s.profile);
  const cls = (filter === 'toutes' ? mainClass(games) : filter) as TimeClass;
  const series = useMemo(() => ratingSeries(games, cls), [games, cls]);
  const summary = profile?.ratings.find((r) => r.cls === cls);
  const others = (profile?.ratings ?? []).filter((r) => r.cls !== cls);
  /** Dernier classement de chaque mois. */
  const months = useMemo(() => {
    const map = new Map<string, { t: number; r: number; n: number }>();
    for (const p of series) {
      const key = monthYear(p.t);
      map.set(key, { t: p.t, r: p.r, n: (map.get(key)?.n ?? 0) + 1 });
    }
    return [...map].reverse();
  }, [series]);
  const deltas = summary
    ? [
        summary.d30 !== null && `${signed(summary.d30)} en 30 jours`,
        summary.d90 !== null && `${signed(summary.d90)} en 90 jours`,
      ].filter(Boolean)
    : [];
  const curve = perDay(series.map((p) => ({ t: p.t, v: p.r })));
  return (
    <main className="screen">
      <div className="field field-blue">
        <ScreenHead title="Progrès" />
        {summary ? (
          <>
            <p className="field-label">Classement {CLASS_LABEL[cls].toLowerCase()}</p>
            <p className="hero-number">{num(summary.current)}</p>
            <p className="lead">
              {deltas.length > 0 && `${deltas.join(', ')}. `}
              {summary.best > summary.current ? `Ton meilleur : ${num(summary.best)}, le ${dateLong(summary.bestAt)}.` : 'C’est ton meilleur classement.'}
            </p>
            {curve.length > 1 && (
              <LineChart
                points={curve}
                format={(v) => num(v)}
                dateText={(t) => dateShort(t)}
                label={`Classement ${CLASS_LABEL[cls].toLowerCase()} de ${num(series[0].r)} à ${num(summary.current)} sur ${series.length} parties`}
              />
            )}
          </>
        ) : (
          <p className="lead">Aucune partie classée dans cette cadence.</p>
        )}
      </div>
      <Status />
      <FilterPicker />
      {months.length > 0 && <Figures head={['Mois', 'Classement', 'Parties']} rows={months.map(([m, p]) => [m, num(p.r), num(p.n)])} />}
      {others.length > 0 && <p className="muted">Ailleurs : {others.map((o) => `${CLASS_LABEL[o.cls].toLowerCase()} ${num(o.current)}`).join(', ')}.</p>}
      <Indicators />
      <TrainingStats />
      <Programmes />
    </main>
  );
}

function trendWord(m: MetricValue): string {
  if (!m.trend) return '—';
  if (!m.trend.solid) return 'stable';
  return m.trend.progress > 0 ? 'mieux' : 'moins bien';
}

function Indicators() {
  const games = useApp((s) => s.games);
  const analyses = useApp((s) => s.analyses);
  const filter = useApp((s) => s.filter);
  const profile = useApp((s) => s.profile);
  const plan = useApp((s) => s.plan?.plan ?? null);
  const goals = new Map(plan?.axes.map((a) => [a.mesure, a.cible]) ?? []);
  const ids = [...new Set([...goals.keys(), ...MAIN])].filter((id) => profile && profile.metrics[id].value !== null);
  const [picked, setPicked] = useState<MetricId | null>(null);
  const id = picked && ids.includes(picked) ? picked : ids[0];
  const rows = useMemo(() => filterGames(games, filter).map((g) => ({ g, a: analyses.get(g.id) })), [games, analyses, filter]);
  const points = useMemo(() => (id ? perDay(rollingSeries(rows, id)) : []), [rows, id]);
  if (!profile || !id) return null;
  const def = metricDef(id);
  const m = profile.metrics[id];
  const target = goals.get(id);
  return (
    <Section title="Tes indicateurs" intro="Moyenne sur tes parties les plus récentes, qui avance à chaque partie.">
      <label className="select">
        <span className="sr-only">Indicateur</span>
        <select value={id} onChange={(e) => setPicked(e.target.value as MetricId)}>
          {ids.map((x) => (
            <option key={x} value={x}>
              {metricDef(x).label}
              {goals.has(x) ? ' (objectif du programme)' : ''}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        {def.help} {def.better === 'bas' ? 'Plus c’est bas, mieux c’est.' : 'Plus c’est haut, mieux c’est.'}
      </p>
      {points.length > 2 ? (
        <LineChart
          points={points}
          format={(v) => metricText(id, v)}
          dateText={(t) => dateShort(t)}
          target={target === undefined ? undefined : { v: target, text: `objectif ${metricText(id, target)}` }}
          reference={m.ref === null || target !== undefined ? undefined : { v: m.ref, text: `tes adversaires ${metricText(id, m.ref)}` }}
          floor={0}
          ceil={def.unit === '%' ? 100 : undefined}
          label={`${def.label}, de ${metricText(id, points[0].v)} à ${metricText(id, points[points.length - 1].v)}`}
        />
      ) : (
        <p>Pas encore assez de parties analysées pour une courbe.</p>
      )}
      <table className="data-table">
        <caption>{m.trend ? `Tes ${m.trend.k} dernières parties, comparées aux ${m.trend.k} d’avant` : 'Dernières parties, comparées à celles d’avant'}</caption>
        <thead>
          <tr>
            <th scope="col">Indicateur</th>
            <th scope="col">Avant</th>
            <th scope="col">Maintenant</th>
            <th scope="col">Verdict</th>
          </tr>
        </thead>
        <tbody>
          {METRICS.filter((d) => ids.includes(d.id)).map((d) => {
            const v = profile.metrics[d.id];
            const word = trendWord(v);
            return (
              <tr key={d.id}>
                <th scope="row">{d.label}</th>
                <td>{v.trend ? metricText(d.id, v.trend.previous) : '—'}</td>
                <td>{v.trend ? metricText(d.id, v.trend.recent) : '—'}</td>
                <td className={word === 'mieux' ? 'blue-text' : word === 'moins bien' ? 'red-text' : 'muted'}>{word}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">« Stable » : l’écart est trop petit pour être autre chose que du hasard.</p>
    </Section>
  );
}

function TrainingStats() {
  const log = useApp((s) => s.log);
  const cards = useApp((s) => s.cards);
  const plan = useApp((s) => s.plan);
  const history = useApp((s) => s.history);
  const all = Object.values(cards);
  const sessions = [...history, ...(plan ? [plan] : [])].reduce((n, p) => n + Object.keys(p.done).length, 0);
  const answers = log.filter((e) => e.kind !== 'partie');
  const ok = answers.filter((e) => e.ok).length;
  if (!answers.length) {
    return (
      <Section title="Ton entraînement">
        <p>Rien encore. Tes séances et les positions acquises s’afficheront ici.</p>
      </Section>
    );
  }
  return (
    <Section title="Ton entraînement">
      <dl className="tiles">
        <div>
          <dd>{num(sessions)}</dd>
          <dt>{sessions < 2 ? 'séance terminée' : 'séances terminées'}</dt>
        </div>
        <div>
          <dd>{num(answers.length)}</dd>
          <dt>{answers.length < 2 ? 'exercice fait' : 'exercices faits'}, {pct((100 * ok) / answers.length)} réussis</dt>
        </div>
        <div>
          <dd>{num(all.filter(isMastered).length)}</dd>
          <dt>erreurs corrigées pour de bon, {num(all.length)} en cours de révision</dt>
        </div>
      </dl>
    </Section>
  );
}

function Programmes() {
  const plan = useApp((s) => s.plan);
  const history = useApp((s) => s.history);
  const list = [...history, ...(plan ? [plan] : [])].reverse();
  if (!list.length) return null;
  return (
    <Section title="Tes programmes">
      {list.map((p) => (
        <Programme key={p.plan.id + p.plan.at} state={p} />
      ))}
    </Section>
  );
}

function Programme({ state }: { state: PlanState }) {
  const games = useApp((s) => s.games);
  const analyses = useApp((s) => s.analyses);
  const { plan, done } = state;
  return (
    <article className="programme">
      <h3>{plan.titre}</h3>
      <p className="muted">
        {dateLong(plan.at)}, {plan.source === 'claude' ? 'par Claude' : 'automatique'}, {plural(Object.keys(done).length, 'séance terminée', 'séances terminées')} sur {plan.seances.length}
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Objectif</th>
            <th scope="col">Départ</th>
            <th scope="col">Visé</th>
            <th scope="col">Depuis</th>
          </tr>
        </thead>
        <tbody>
          {plan.axes.map((a) => {
            const now = metricSince(plan, a.mesure, games, analyses);
            const from = plan.depart[a.mesure];
            return (
              <tr key={a.axe}>
                <th scope="row">{metricDef(a.mesure).label}</th>
                <td>{from === undefined ? '—' : metricText(a.mesure, from)}</td>
                <td>{metricText(a.mesure, a.cible)}</td>
                <td>{now.n >= 3 && now.value !== null ? metricText(a.mesure, now.value) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </article>
  );
}
