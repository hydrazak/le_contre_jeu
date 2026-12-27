/** Résumé chiffré envoyé à Claude. Aucun nom : ni le pseudo du joueur, ni ceux de ses adversaires. */
import type { ErrorRec, Game, GameAnalysis } from '../types';
import { fenOf, numberedLine, numberedMove, posAt } from '../chess/position';
import { formatScore } from '../chess/score';
import { clockText, metricText, num, pct, short, signed, spentText, timeControlText } from '../format';
import { depthOf, type Level } from '../stats/level';
import { METRICS } from '../stats/metrics';
import type { AxisId, Hopeless, Profile } from '../stats/profile';
import type { Record3 } from '../stats/base';
import { AXIS_LABEL, CAUSE_LABEL, CLASS_LABEL, END_LABEL, FINALE_LABEL, THEME_LABEL } from '../training/labels';
import { parseRef, refId, type Plan } from '../training/plan';
import type { Scope } from '../training/scope';
import { ENOUGH, metricSince } from '../training/since';

export interface TrainingRecap {
  /** Séances terminées du programme précédent. */
  sessions: number;
  /** Réussite par thème aux exercices : [réussis, faits]. */
  puzzles: Partial<Record<string, [number, number]>>;
  /** Réussite aux révisions de ses propres erreurs. */
  reviews: [number, number];
}

export interface DigestInput {
  profile: Profile;
  games: ReadonlyMap<string, Game>;
  /** Sans les erreurs mises de côté, rangées à part dans `aside`. */
  analyses: ReadonlyMap<string, GameAnalysis>;
  /** Parties sur lesquelles porte `profile`. Absent : toutes. */
  scope?: Scope | null;
  /** Dernier programme dont le joueur a fait au moins une séance. */
  previous?: Plan | null;
  training?: TrainingRecap | null;
}

const rec = (r: Record3): string => `${r.n} parties, ${pct(r.score)} des points (attendu ${pct(r.expected)})`;
const iso = (t: number): string => new Date(t * 1000).toISOString().slice(0, 10);

/** Une erreur en texte : coups en notation française et évaluations du moteur. */
export function describeError(g: Game, e: ErrorRec): string {
  const pos = posAt(g.moves, e.ply);
  const after = pos.clone();
  const played = numberedMove(pos, e.played, 'fr');
  const next = posAt(g.moves, e.ply + 1);
  const time = e.spent !== null && e.left !== null ? ` Temps : ${spentText(e.spent)} sur ce coup, ${clockText(e.left)} restant.` : '';
  const way = e.way === 'subi' ? 'offert à l’adversaire' : e.way === 'rate' ? 'occasion manquée' : 'sans tactique';
  const depth = depthOf(g, e);
  return [
    `Coup joué : ${played} (${formatScore(e.before)} → ${formatScore(e.after)}, −${num(e.drop)} points de chances de gain).`,
    `Il fallait : ${numberedLine(after, e.line.slice(0, 7), 'fr')}.`,
    e.refute.length ? `Suite après le coup joué : ${numberedLine(next, e.refute.slice(0, 7), 'fr')}.` : '',
    `Motif : ${THEME_LABEL[e.theme]}, ${way}${e.cause ? ` (${CAUSE_LABEL[e.cause]})` : ''}${depth ? `, visible en ${depth} coup${depth > 1 ? 's' : ''}` : ''}.${time}`,
  ]
    .filter(Boolean)
    .join(' ');
}

const LEVEL_TEXT: Record<Level, string> = {
  debutant: 'débutant (moins de 800) : l’entraînement se limite aux erreurs visibles en un ou deux coups',
  intermediaire: 'intermédiaire (800 à 1200) : l’entraînement se limite aux erreurs visibles en trois coups au plus',
  avance: 'avancé (1200 et plus)',
};

const hopelessText = (h: Hopeless): string =>
  `${h.n} parties, abandonnées ${h.resigned}, jouées jusqu’au bout ${h.n - h.resigned} pour ${num(h.points, 1)} points marqués`;

const table = (head: string[], rows: string[][]): string => [head, ...rows].map((r) => r.join(' | ')).join('\n');

const periodText = (s: Scope): string =>
  `Période étudiée : seulement ses parties récentes, ${
    s.kind === 'nouvelles' ? 'toutes jouées' : s.fresh ? `dont ${s.fresh} jouées` : 'aucune jouée'
  } depuis le programme précédent. Tout ce qui suit ne porte que sur elles.`;

export function buildDigest({ profile: p, games, analyses, scope, previous, training }: DigestInput): string {
  const out: string[] = [];
  const section = (title: string, body: string | string[]): void => {
    const text = Array.isArray(body) ? body.filter(Boolean).join('\n') : body;
    if (text) out.push(`## ${title}\n${text}`);
  };

  section('Joueur', [
    ...p.ratings.map(
      (r) =>
        `${CLASS_LABEL[r.cls]} : ${r.current} (record ${r.best}), ${r.games} parties classées${r.d30 !== null ? `, ${signed(r.d30)} sur 30 jours` : ''}${r.d90 !== null ? `, ${signed(r.d90)} sur 90 jours` : ''}`,
    ),
    `Cadence étudiée : ${CLASS_LABEL[p.filter]}. ${p.games} parties du ${iso(p.from)} au ${iso(p.to)}, dont ${p.analysed} analysées par Stockfish.`,
    scope ? periodText(scope) : '',
    p.rating > 0 ? `Niveau : ${LEVEL_TEXT[p.level]}${p.reach !== null ? ` (${pct(p.reach)} du terrain qu’il perd)` : ''}.` : '',
  ]);

  section('Résultats', [
    `Total : ${rec(p.record)}`,
    `Blancs : ${rec(p.white)}`,
    `Noirs : ${rec(p.black)}`,
    `Fins de partie perdues : ${Object.entries(p.ends.losses)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${END_LABEL[k as keyof typeof END_LABEL]} ${n}`)
      .join(', ')}`,
    p.rhythm.afterLoss.n >= 8 ? `Juste après une défaite : ${rec(p.rhythm.afterLoss)}` : '',
    p.rhythm.late.n >= 8 ? `À partir de la 7e partie d’une séance : ${rec(p.rhythm.late)}` : '',
    p.hopeless.me.n >= 5 ? `Parties tombées sous 20 % de chances de gain, joueur : ${hopelessText(p.hopeless.me)}` : '',
    p.hopeless.opp.n >= 5 ? `Même situation, adversaires : ${hopelessText(p.hopeless.opp)}` : '',
  ]);

  if (p.aside.n) {
    const m = p.metrics.inattention;
    section('Erreurs d’inattention mises de côté par le joueur', [
      `${p.aside.n} erreurs, ${short(p.aside.loss)} points de chances de gain par partie. Déjà retirées des chantiers, des motifs et des positions ci-dessous ; toujours comptées dans la précision, les gaffes et les fautes.`,
      `Elles relevaient de : ${Object.entries(p.aside.axes)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${AXIS_LABEL[k as AxisId]} ${n}`)
        .join(', ')}.`,
      m.value !== null
        ? `Dans les ${m.n} parties triées : ${metricText('inattention', m.value)} par partie${m.trend ? `, dont ${metricText('inattention', m.trend.recent)} sur les ${m.trend.k} dernières et ${metricText('inattention', m.trend.previous)} avant` : ''}.`
        : '',
    ]);
  }

  section(
    'Indicateurs (repère = ses adversaires dans les mêmes parties)',
    table(
      ['id', 'sens', 'joueur', 'adversaires', 'dernières parties', 'parties d’avant'],
      METRICS.flatMap((d) => {
        const m = p.metrics[d.id];
        if (m.value === null || d.id === 'inattention') return [];
        const t = m.trend;
        return [
          [
            d.id,
            `${d.label}, ${d.better === 'haut' ? 'plus haut = mieux' : 'plus bas = mieux'}`,
            `${metricText(d.id, m.value)}${d.unit === '/partie' ? ' par partie' : ''}`,
            m.ref === null ? '—' : metricText(d.id, m.ref),
            t ? `${metricText(d.id, t.recent)} (${t.k} parties${t.solid ? ', écart net' : ', écart dans le bruit'})` : '—',
            t ? metricText(d.id, t.previous) : '—',
          ],
        ];
      }),
    ),
  );

  section(
    'Chantiers (coût = points de chances de gain perdus par partie, 100 = une partie entière)',
    table(
      ['id', 'chantier', 'coût joueur', ...(p.reach !== null ? ['dont à sa portée'] : []), 'coût adversaires', 'récent', 'avant', 'priorité calculée'],
      p.axes.map((a) => [
        a.id,
        AXIS_LABEL[a.id],
        short(a.loss),
        ...(p.reach !== null ? [short(a.near)] : []),
        short(a.oppLoss),
        a.trend ? short(a.trend.recent) : '—',
        a.trend ? short(a.trend.previous) : '—',
        short(a.priority),
      ]),
    ),
  );

  section(
    'Motifs des erreurs',
    table(
      ['id', 'motif', 'total', 'offertes', 'manquées', 'coût par partie', 'coût adversaires'],
      p.themes.filter((t) => t.n > 0).map((t) => [t.theme, THEME_LABEL[t.theme], String(t.n), String(t.subi), String(t.rate), short(t.loss), short(t.oppLoss)]),
    ),
  );

  const causes = Object.entries(p.causes).sort((a, b) => b[1] - a[1]);
  if (causes.length) {
    section('Pourquoi ses pièces sont en prise', causes.map(([c, n]) => `${CAUSE_LABEL[c as keyof typeof CAUSE_LABEL]} : ${n}`).join('\n'));
  }

  section('Temps', [
    p.clock
      ? `Temps restant (joueur / adversaires) : ${p.clock.left.map((l) => `coup ${l.move} : ${pct(l.me)} / ${pct(l.opp)}`).join(' ; ')}`
      : '',
    p.pace
      ? `Coups joués très vite : ${pct(p.pace.hastyMoves)} de ses coups, mais ${pct(p.pace.hastyErrors)} de ses fautes. Fautes pour 100 coups : ${short(p.pace.calmRate)} avec du temps${p.pace.zeitnotRate !== null ? `, ${short(p.pace.zeitnotRate)} sous 10 % du temps` : ''}. Durée moyenne d’un coup : ${spentText(p.pace.avgSpent)}, d’un coup fautif : ${spentText(p.pace.avgSpentOnErrors)}.`
      : '',
    p.clock && p.clock.zeitnot.n >= 5 ? `Parties en manque de temps : ${rec(p.clock.zeitnot)}` : '',
  ]);

  for (const side of ['w', 'b'] as const) {
    const list = p.openings[side].filter((o) => o.rec.n >= 3).slice(0, 6);
    section(
      `Ouvertures avec les ${side === 'w' ? 'blancs' : 'noirs'}`,
      list
        .map((o) => `${o.family} : ${rec(o.rec)}${o.after !== null ? `, ${pct(o.after)} de chances de gain au 12e coup` : ''}`)
        .join('\n'),
    );
  }

  section(
    'Mauvais coups d’ouverture répétés',
    p.repeated.slice(0, 5).map((m) => {
      const pos = posAt(m.path.join(' '), m.path.length);
      return `${m.family}, après ${numberedLine(posAt('', 0), m.path, 'fr') || 'le début'} : ${numberedMove(pos, m.played, 'fr')} joué ${m.n} fois (−${num(m.drop)} points), mieux : ${numberedMove(pos, m.best, 'fr')}`;
    }),
  );

  section(
    'Finales',
    p.finales.filter((f) => f.n >= 3).map((f) => `${FINALE_LABEL[f.kind]} : ${f.n} parties, ${pct(f.entry)} de chances à l’entrée, ${pct(f.score)} des points marqués`),
  );

  const seen = new Set<string>();
  const examples: string[] = [];
  for (const a of p.axes.slice(0, 6)) {
    for (const ref of a.examples.slice(0, 4)) {
      const id = refId(ref);
      if (seen.has(id)) continue;
      const g = games.get(ref.gameId);
      const e = analyses.get(ref.gameId)?.errs.find((x) => x.ply === ref.ply);
      if (!g || !e) continue;
      seen.add(id);
      examples.push(
        `[${id}] chantier ${a.id}. ${CLASS_LABEL[g.cls]} ${timeControlText(g.tc)}, ${iso(g.t)}, ${g.side === 'w' ? 'blancs' : 'noirs'}, ${g.score === 1 ? 'gagnée' : g.score === 0 ? 'perdue' : 'nulle'}. FEN ${fenOf(posAt(g.moves, ref.ply))}. ${describeError(g, e)}`,
      );
    }
  }
  section('Positions de ses parties (à citer par leur identifiant entre crochets)', examples.join('\n'));

  if (previous) {
    section('Programme précédent', [
      `Fait le ${iso(previous.at)} : « ${previous.titre} »`,
      ...previous.axes.map((a) => {
        const now = metricSince(previous, a.mesure, [...games.values()], analyses);
        const from = previous.depart[a.mesure];
        const text = now.value !== null && now.n >= ENOUGH ? `${metricText(a.mesure, now.value)} sur les ${now.n} parties jouées depuis` : 'trop peu de parties depuis pour mesurer';
        return `${AXIS_LABEL[a.axe]} (id ${a.axe}) : ${a.mesure} partait de ${from !== undefined ? metricText(a.mesure, from) : '—'}, objectif ${metricText(a.mesure, a.cible)}, ${text}`;
      }),
      training
        ? `Entraînement fait depuis : ${training.sessions} séances sur ${previous.seances.length}, révisions réussies ${training.reviews[0]}/${training.reviews[1]}${Object.entries(training.puzzles)
            .map(([t, v]) => `, ${THEME_LABEL[t as keyof typeof THEME_LABEL] ?? t} ${v![0]}/${v![1]}`)
            .join('')}`
        : '',
    ]);
  }
  return out.join('\n\n');
}

/** Identifiants de positions présents dans un texte de Claude. */
export const knownRef = (id: string, analyses: ReadonlyMap<string, GameAnalysis>): boolean => {
  const { gameId, ply } = parseRef(id);
  return !!analyses.get(gameId)?.errs.some((e) => e.ply === ply);
};

