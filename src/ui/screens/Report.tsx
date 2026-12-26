import { Fragment } from 'react';
import { newGamesSince, planByRules } from '../../lib/store/app';
import { dateLong, metricText, num, pct, plural, short, signed, spentText } from '../../lib/format';
import { modelName } from '../../lib/coach/models';
import { inClaude } from '../../lib/platform';
import type { Record3 } from '../../lib/stats/base';
import { metricDef } from '../../lib/stats/metrics';
import { AXIS_THEMES, type OpeningDeep, type Profile } from '../../lib/stats/profile';
import { resignFacts } from '../../lib/training/evidence';
import { AXIS_LABEL, FINALE_LABEL, THEME_PLURAL } from '../../lib/training/labels';
import { planIsStale, type Plan, type PlanAxis } from '../../lib/training/plan';
import { makeBlocks, usePuzzles } from '../blocks';
import { PairBars } from '../charts';
import { costText } from '../Claude';
import { askDiagnosis, DIAGNOSIS_JOB, estimateText } from '../diagnosis';
import { ErrorDiagram, MoveDiagram } from '../ErrorDiagram';
import { setGamesFilter } from '../gamesFilter';
import { clearJob, stopJob, useJob } from '../jobs';
import { Button, Note, Section } from '../kit';
import { goTab, open } from '../nav';
import { localText } from '../Rich';
import { metricSince } from '../since';
import { Status } from '../Status';
import { openingSpot, openingText } from '../train/spot';
import { useApp } from '../useApp';
import { FilterPicker, ScreenHead } from './Head';

export function ReportScreen() {
  const profile = useApp((s) => s.profile);
  const state = useApp((s) => s.plan);
  const notation = useApp((s) => s.settings.notation);
  const plan = state?.plan ?? null;
  const say = (t: string): string => localText(t, notation);
  if (!profile || !plan) {
    return (
      <main className="screen">
        <ScreenHead title="Bilan" />
        <Status />
        <h2 className="title">Le bilan arrive</h2>
        <p>Il faut dix parties analysées pour dire quelque chose de solide. Il y en a {num(profile?.analysed ?? 0)}.</p>
        <FilterPicker />
      </main>
    );
  }
  return (
    <main className="screen report">
      <div className="field field-red">
        <ScreenHead title="Bilan" />
        <h2 className="headline">{say(plan.titre)}</h2>
        <p className="lead">{say(plan.resume)}</p>
        {plan.suivi && <p className="lead">{say(plan.suivi)}</p>}
        <Source plan={plan} />
      </div>
      <Status />
      <FilterPicker />

      <Section
        title={plan.axes.length > 1 ? `${['', 'Un', 'Deux', 'Trois'][plan.axes.length]} chantiers, dans l’ordre` : 'Ton chantier'}
        intro={plan.source === 'claude' ? levelText(profile) : undefined}
      >
        {plan.axes.map((a) => (
          <Axis key={a.axe} axis={a} plan={plan} say={say} />
        ))}
      </Section>

      {plan.forces.length > 0 && (
        <Section title="Ce qui marche">
          <ul className="plain-list">
            {plan.forces.map((f) => (
              <li key={f}>{say(f)}</li>
            ))}
          </ul>
        </Section>
      )}

      <Losses p={profile} />
      <Resigned p={profile} />
      <Motifs p={profile} />
      <Openings p={profile} />
      <Clock p={profile} />
      <Endgames p={profile} />
      <Situations p={profile} />
      <p className="muted small">
        {plural(profile.analysed, 'partie analysée', 'parties analysées')} sur {num(profile.games)}, du {dateLong(profile.from)} au {dateLong(profile.to)}.
      </p>
    </main>
  );
}

/** Ce que le programme laisse de côté à ce niveau, et pourquoi. */
function levelText(p: Profile): string | undefined {
  if (p.reach === null || p.level === 'avance') return undefined;
  const depth = p.level === 'debutant' ? 'un ou deux coups' : 'trois coups au plus';
  return `À ${num(p.rating)} de classement, le programme ne garde que les erreurs visibles en ${depth} : ${pct(p.reach)} du terrain que tu perds. Les autres attendront.`;
}

/** D'où vient le diagnostic, et comment en demander un à Claude. */
function Source({ plan }: { plan: Plan }) {
  const coach = useApp((s) => s.coach);
  const model = useApp((s) => s.settings.model);
  const job = useJob(DIAGNOSIS_JOB);
  const claude = plan.source === 'claude';
  const done = useApp((s) => Object.keys(s.plan?.done ?? {}).length);
  const aside = useApp((s) => s.profile?.aside.n ?? 0);
  const stale = planIsStale(plan, newGamesSince(plan.lastGame).length, done, Math.floor(Date.now() / 1000), aside);
  const ask = (): void => {
    void askDiagnosis().then((ok) => ok && window.scrollTo({ top: 0, behavior: 'smooth' }));
  };
  if (job.busy) {
    return (
      <div className="source" aria-live="polite">
        <p className="writing">{job.label ?? 'Claude lit l’analyse de tes parties…'}</p>
        <p>Compte une à deux minutes. Tu peux changer d’écran pendant ce temps.</p>
        <Button className="on-field" onClick={() => stopJob(DIAGNOSIS_JOB)}>
          Arrêter
        </Button>
      </div>
    );
  }
  return (
    <div className="source">
      <p>
        {claude
          ? `Diagnostic de Claude${plan.model ? ` (${modelName(plan.model)})` : ''} du ${dateLong(plan.at)}, sur ${plural(plan.analysed, 'partie analysée', 'parties analysées')}.`
          : `Diagnostic automatique, sans Claude, sur ${plural(plan.analysed, 'partie analysée', 'parties analysées')}.`}
        {job.usage && costText(job.usage) && ` Coût : ${costText(job.usage)}.`}
      </p>
      {job.error && <Note tone="error">{job.error}</Note>}
      {claude && !stale ? (
        <Button className="on-field" onClick={() => goTab('seance')}>
          {done ? 'Continuer le programme' : 'Commencer le programme'}
        </Button>
      ) : coach ? (
        <>
          <Button className="on-field" onClick={ask}>
            {claude ? 'Refaire le diagnostic avec Claude' : 'Demander le diagnostic à Claude'}
          </Button>
          <p className="small">{coach.kind === 'cle' ? `Coût estimé : ${estimateText(model)}.` : 'Compté dans l’utilisation de ton compte Claude.'}</p>
        </>
      ) : (
        !inClaude() && (
          <Button className="on-field" onClick={() => open({ view: 'reglages' })}>
            Brancher Claude
          </Button>
        )
      )}
      {claude && !stale && coach && (
        <button type="button" className="on-field-link" onClick={ask}>
          Refaire le diagnostic
        </button>
      )}
      {(claude || !coach) && (
        <button
          type="button"
          className="on-field-link"
          onClick={() => {
            clearJob(DIAGNOSIS_JOB);
            planByRules();
          }}
        >
          {claude ? 'Revenir au programme automatique' : 'Recalculer le programme avec mes dernières parties'}
        </button>
      )}
    </div>
  );
}

function Axis({ axis: a, plan, say }: { axis: PlanAxis; plan: Plan; say: (t: string) => string }) {
  const puzzles = usePuzzles();
  const flags = useApp((s) => s.flags);
  const theme = a.focus ?? AXIS_THEMES[a.axe][0] ?? null;
  const train = (): void => {
    const consigne = 'Applique la méthode du chantier.';
    const blocs =
      a.axe === 'finale'
        ? [{ type: 'finale' as const, theme: null, minutes: 10, consigne }]
        : a.axe === 'conversion'
          ? [{ type: 'conversion' as const, theme: null, minutes: 14, consigne }]
          : a.axe === 'ouverture'
            ? [{ type: 'ouverture' as const, theme: 'ouverture' as const, minutes: 10, consigne }]
            : [
                { type: 'revision' as const, theme, minutes: 6, consigne },
                { type: a.axe === 'materiel' ? ('gaffe' as const) : ('puzzles' as const), theme, minutes: 6, consigne },
              ];
    const blocks = makeBlocks({ titre: a.titre, blocs }, puzzles ?? [], `axe:${a.axe}:${Date.now()}`);
    if (blocks.length) open({ view: 'entrainement', run: { titre: a.titre, blocks, index: null } });
  };
  return (
    <article className="axis">
      <h3 className="title">{say(a.titre)}</h3>
      <p>{say(a.constat)}</p>
      <div className="examples">
        {a.exemples
          .filter((id) => !flags[id]?.i)
          .slice(0, 4)
          .map((id) => (
            <ErrorDiagram key={id} id={id} />
          ))}
      </div>
      <h4>Pourquoi</h4>
      <p>{say(a.mecanisme)}</p>
      <h4>Quoi faire</h4>
      <p>{say(a.methode)}</p>
      <Goal axis={a} plan={plan} />
      <Button kind="secondary" disabled={!puzzles} onClick={train}>
        M’entraîner sur ce point
      </Button>
    </article>
  );
}

/** Départ → objectif, et la mesure depuis le début du programme. */
export function Goal({ axis, plan }: { axis: PlanAxis; plan: Plan }) {
  const games = useApp((s) => s.games);
  const work = useApp((s) => s.work);
  const def = metricDef(axis.mesure);
  const now = metricSince(plan, axis.mesure, games, work);
  const from = plan.depart[axis.mesure];
  const unit = def.unit === '%' ? '' : ' par partie';
  return (
    <dl className="goal">
      <dt>
        {def.label}
        {unit}
      </dt>
      <dd>
        <span>{from === undefined ? '—' : metricText(axis.mesure, from)}</span>
        <span className="muted">au départ</span>
      </dd>
      <dd>
        <span>{metricText(axis.mesure, axis.cible)}</span>
        <span className="muted">objectif</span>
      </dd>
      <dd>
        <span>{now.n >= 3 && now.value !== null ? metricText(axis.mesure, now.value) : '—'}</span>
        <span className="muted">{now.n >= 3 ? `sur ${num(now.n)} parties depuis` : 'pas encore mesuré'}</span>
      </dd>
    </dl>
  );
}

function Losses({ p }: { p: Profile }) {
  const rows = p.axes
    .filter((a) => a.id !== 'conversion' && a.id !== 'temps' && (a.loss > 0.5 || a.oppLoss > 0.5))
    .sort((a, b) => b.loss - a.loss)
    .map((a) => ({ id: a.id, label: AXIS_LABEL[a.id], me: a.loss, opp: a.oppLoss }));
  if (!rows.length) return null;
  return (
    <Section title="Où partent tes points" intro="Points de chances de gain perdus par partie, à cause des erreurs. 100 points valent une partie entière.">
      <p className="legend">
        <span className="key key-me">Toi</span>
        <span className="key key-opp">Tes adversaires, dans les mêmes parties</span>
      </p>
      <PairBars rows={rows} format={short} />
      {p.aside.n > 0 && (
        <p>
          Sans compter {plural(p.aside.n, 'erreur d’inattention mise', 'erreurs d’inattention mises')} de côté, qui coûtent{' '}
          {plural(Math.round(p.aside.loss), 'point')} de plus par partie.
        </p>
      )}
    </Section>
  );
}

function Resigned({ p }: { p: Profile }) {
  const facts = resignFacts(p);
  if (!facts.length) return null;
  return (
    <Section title="N’abandonne plus">
      <ul className="plain-list">
        {facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <p>Joue jusqu’au mat : tant que l’adversaire peut se tromper, la partie n’est pas finie.</p>
    </Section>
  );
}

function Motifs({ p }: { p: Profile }) {
  const rows = p.themes.filter((t) => t.n > 0).slice(0, 8);
  if (!rows.length) return null;
  return (
    <Section title="Les motifs en cause" intro="« Permis » : ton coup l’a offert à l’adversaire. « Manqué » : tu l’avais, tu ne l’as pas joué.">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Motif</th>
            <th scope="col">Permis</th>
            <th scope="col">Manqué</th>
            <th scope="col">Toi / eux par partie</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.theme}>
              <th scope="row">{THEME_PLURAL[t.theme]}</th>
              <td>{t.subi || t.rate ? num(t.subi) : '—'}</td>
              <td>{t.subi || t.rate ? num(t.rate) : '—'}</td>
              <td>
                {num(t.perGame, 1)} / {num(t.oppPerGame, 1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Openings({ p }: { p: Profile }) {
  const list = (all: readonly OpeningDeep[]) => all.filter((o) => o.rec.n >= 2).slice(0, 6);
  const sides = [
    ['w', 'Avec les blancs', list(p.openings.w)],
    ['b', 'Avec les noirs', list(p.openings.b)],
  ] as const;
  return (
    <Section title="Ouvertures" intro="Points marqués, et écart avec ce que prévoit le classement de tes adversaires.">
      {sides.map(
        ([side, title, rows]) =>
          rows.length > 0 && (
            <Fragment key={side}>
              <h3>{title}</h3>
              <ul className="link-list opening-list">
                {rows.map((o) => (
                  <li key={o.family}>
                    <button
                      type="button"
                      onClick={() => {
                        setGamesFilter({ opening: { family: o.family, side }, result: 'toutes' });
                        goTab('parties');
                      }}
                    >
                      <span>
                        {o.family}
                        <small>
                          {plural(o.rec.n, 'partie')}
                          {o.after !== null && `, ${pct(o.after)} de chances de gain au 12e coup`}
                        </small>
                      </span>
                      <span className="opening-score">
                        {pct(o.rec.score)}
                        <small>{o.rec.n >= 5 ? signed(o.rec.score - o.rec.expected) : 'à confirmer'}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Fragment>
          ),
      )}
      {p.repeated.length > 0 && (
        <>
          <h3>Les mêmes erreurs, plusieurs fois</h3>
          <ul className="plain-list">
            {p.repeated.slice(0, 4).map((m) => (
              <RepeatedRow key={m.path.join('') + m.played} m={m} />
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function RepeatedRow({ m }: { m: Profile['repeated'][number] }) {
  const notation = useApp((s) => s.settings.notation);
  return (
    <li>
      <p>
        {openingText(m, notation)}, {plural(m.n, 'fois', 'fois')}. Tu marques {pct(m.score)} des points dans ces parties.
      </p>
      <div className="examples">
        <MoveDiagram spot={openingSpot(m)} side={m.side} played={m.played} best={m.best} drop={m.drop} open={{ id: m.gameIds[0], ply: m.path.length }} />
      </div>
    </li>
  );
}

function Clock({ p }: { p: Profile }) {
  if (!p.clock) return null;
  const { clock, pace } = p;
  return (
    <Section title="Le temps">
      <ul className="plain-list">
        <li>
          Tu passes sous 10 % de ton temps dans {pct((100 * clock.zeitnot.n) / Math.max(1, clock.games))} des parties
          {clock.zeitnot.n >= 5 && `, et tu y marques ${pct(clock.zeitnot.score)} des points, contre ${pct(clock.calm.score)} dans les autres`}.
        </li>
        {pace && pace.errors >= 20 && (
          <li>
            {pct(pace.hastyErrors)} de tes erreurs sont jouées en quelques secondes avec du temps en réserve. C’est le cas de {pct(pace.hastyMoves)} de tous tes coups.
          </li>
        )}
        {pace && pace.errors >= 20 && pace.avgSpentOnErrors >= pace.avgSpent && (
          <li>
            Tu passes {spentText(Math.round(pace.avgSpentOnErrors))} en moyenne sur tes coups fautifs, et {spentText(Math.round(pace.avgSpent))} sur
            l’ensemble. Tes fautes ne viennent donc pas de la vitesse.
          </li>
        )}
      </ul>
      <table className="data-table">
        <caption>Temps restant, en moyenne</caption>
        <thead>
          <tr>
            <th scope="col">Après le</th>
            <th scope="col">Toi</th>
            <th scope="col">Eux</th>
          </tr>
        </thead>
        <tbody>
          {clock.left
            .filter((l) => l.n >= 5)
            .map((l) => (
              <tr key={l.move}>
                <th scope="row">{l.move}e coup</th>
                <td>{pct(l.me)}</td>
                <td>{pct(l.opp)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </Section>
  );
}

function Endgames({ p }: { p: Profile }) {
  const rows = p.finales.filter((f) => f.n >= 2);
  if (!rows.length) return null;
  return (
    <Section title="Finales" intro="Points marqués comparés à tes chances au moment d’entrer en finale.">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Parties</th>
            <th scope="col">Chances à l’entrée</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f) => (
            <tr key={f.kind}>
              <th scope="row">{FINALE_LABEL[f.kind]}</th>
              <td>{num(f.n)}</td>
              <td>{pct(f.entry)}</td>
              <td>{pct(f.score)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Situations({ p }: { p: Profile }) {
  const all: [string, Record3][] = [
    ['Avec les blancs', p.white],
    ['Avec les noirs', p.black],
    ['Juste après une défaite', p.rhythm.afterLoss],
    ['Juste après une victoire', p.rhythm.afterWin],
    ['Après deux défaites de suite', p.rhythm.afterTwoLosses],
    ['À partir de la 4e partie d’affilée', { ...p.rhythm.middle }],
    ['Contre plus fort (+50)', p.opponents.stronger],
    ['Contre plus faible (−50)', p.opponents.weaker],
    ...p.dayParts.map((d): [string, Record3] => [d.label, d.rec]),
  ];
  const rows = all.filter(([, r]) => r.n >= 5);
  return (
    <Section title="Selon la situation" intro="« Prévu » : ce que le classement des adversaires laisse attendre.">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Situation</th>
            <th scope="col">Parties</th>
            <th scope="col">Points</th>
            <th scope="col">Prévu</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, r]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{num(r.n)}</td>
              <td>{pct(r.score)}</td>
              <td>{pct(r.expected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

