/** Phrases tirées directement des chiffres du profil. Aucune interprétation : elles restent vraies sans Claude. */
import { num, pct, metricText, short, plural } from '../format';
import type { Theme } from '../types';
import { AXIS_THEMES, type AxisId, type Hopeless, type Profile, type ThemeStat } from '../stats/profile';
import type { MetricId } from '../stats/metrics';
import { FINALE_LABEL, THEME_PLURAL } from './labels';

const CAUSE_TEXT = {
  posee: 'tu venais de la poser sur une case attaquée',
  oubliee: 'elle était déjà attaquée avant ton coup',
  defenseurParti: 'son défenseur venait de partir',
  ligneOuverte: 'ton coup venait d’ouvrir la ligne qui l’attaque',
  echange: 'tu avais lancé un échange mal calculé',
} as const;

/** Motifs d'un chantier, du plus coûteux au moins coûteux. */
export const axisThemes = (p: Profile, axis: AxisId): ThemeStat[] =>
  p.themes.filter((t) => AXIS_THEMES[axis].includes(t.theme) && t.n > 0);

/** Motif dominant, s'il se détache vraiment. */
export function focusOf(p: Profile, axis: AxisId): Theme | null {
  const list = axisThemes(p, axis).filter((t) => t.theme !== 'calcul');
  return list.length && list[0].n >= 3 ? list[0].theme : null;
}

function versus(p: Profile, id: MetricId, mine: (v: string) => string, theirs: (v: string) => string): string | null {
  const m = p.metrics[id];
  if (m.value === null) return null;
  const a = mine(metricText(id, m.value));
  if (m.ref === null) return `${a}.`;
  return `${a}, ${metricText(id, m.value) === metricText(id, m.ref) ? 'comme tes adversaires' : theirs(metricText(id, m.ref))}.`;
}

const keep = (xs: (string | null | undefined | false)[]): string[] => xs.filter((x): x is string => !!x);

/** Les chiffres d'un chantier ne comptent pas les erreurs mises de côté : on le dit. */
const withoutAside = (p: Profile, axis: AxisId): string | false => {
  const n = p.aside.axes[axis] ?? 0;
  return n > 0 && `Sans compter ${plural(n, 'erreur d’inattention mise', 'erreurs d’inattention mises')} de côté.`;
};

export function axisFacts(p: Profile, axis: AxisId): string[] {
  const themes = axisThemes(p, axis);
  const top = themes[0];
  switch (axis) {
    case 'materiel': {
      const causes = Object.entries(p.causes) as [keyof typeof CAUSE_TEXT, number][];
      const total = causes.reduce((s, [, n]) => s + n, 0);
      const main = causes.sort((a, b) => b[1] - a[1])[0];
      return keep([
        versus(
          p,
          'piecesEnPrise',
          (v) => `Tu laisses une pièce en prise ${v} fois par partie`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        main && total >= 6 && `Dans ${pct((100 * main[1]) / total)} des cas, ${CAUSE_TEXT[main[0]]}.`,
        withoutAside(p, axis),
      ]);
    }
    case 'tactique': {
      const named = themes.filter((t) => t.theme !== 'calcul').slice(0, 2);
      return keep([
        versus(
          p,
          'tactiquesRatees',
          (v) => `Tu manques ${v} gain de matériel ou mat par partie`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        named.length > 0 &&
          `Motifs qui te coûtent le plus : ${named.map((t) => `${THEME_PLURAL[t.theme].toLowerCase()} (${num(t.n)})`).join(', ')}.`,
        withoutAside(p, axis),
      ]);
    }
    case 'mat': {
      const against = themes.reduce((s, t) => s + t.subi, 0);
      const missed = themes.reduce((s, t) => s + t.rate, 0);
      return keep([
        (p.metrics.matsRates.value ?? 0) >= 0.05 &&
          versus(
            p,
            'matsRates',
            (v) => `Tu manques ${v} mat en trois coups ou moins par partie`,
            (v) => `contre ${v} pour tes adversaires`,
          ),
        against > 0 && `${plural(against, 'attaque décisive permise', 'attaques décisives permises')} contre ton roi.`,
        missed > 0 && `${plural(missed, 'mat ou attaque manqué', 'mats ou attaques manqués')} contre le roi adverse.`,
        withoutAside(p, axis),
      ]);
    }
    case 'ouverture': {
      const worst = [...p.openings.w, ...p.openings.b].filter((o) => o.after !== null && o.analysed >= 4).sort((a, b) => a.after! - b.after!)[0];
      const habit = p.repeated[0];
      return keep([
        versus(
          p,
          'precisionOuverture',
          (v) => `Précision dans l’ouverture : ${v}`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        worst &&
          worst.after! < 47 &&
          `Ouverture la plus difficile : ${worst.family} avec les ${worst.side === 'w' ? 'blancs' : 'noirs'}, ${pct(worst.after!)} de chances de gain après 12 coups.`,
        habit && `Tu as rejoué ${plural(habit.n, 'fois', 'fois')} le même mauvais coup dans une même position.`,
      ]);
    }
    case 'strategie': {
      const trade = themes.find((t) => t.theme === 'echange');
      return keep([
        versus(
          p,
          'precisionMilieu',
          (v) => `Précision en milieu de partie : ${v}`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        top && `${plural(top.n, 'choix coûteux', 'choix coûteux')} sans rien de tactique en jeu.`,
        trade && trade.n >= 3 && `${plural(trade.n, 'échange')} à ton désavantage.`,
      ]);
    }
    case 'finale': {
      const worst = p.finales.filter((f) => f.n >= 4).sort((a, b) => a.score - a.entry - (b.score - b.entry))[0];
      return keep([
        versus(
          p,
          'precisionFinale',
          (v) => `Précision en finale : ${v}`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        worst &&
          worst.score < worst.entry - 4 &&
          `${FINALE_LABEL[worst.kind]} : ${pct(worst.score)} des points marqués, pour ${pct(worst.entry)} de chances à l’entrée.`,
      ]);
    }
    case 'conversion':
      return keep([
        versus(
          p,
          'conversion',
          (v) => `Quand tu as une position gagnante, tu marques ${v} des points`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        p.metrics.conversion.n > 0 && `Calculé sur ${plural(p.metrics.conversion.n, 'partie')} où tu avais au moins 80 % de chances.`,
      ]);
    case 'temps':
      return keep([
        versus(
          p,
          'zeitnot',
          (v) => `Tu passes sous 10 % de ton temps dans ${v} de tes parties`,
          () => '',
        ),
        versus(
          p,
          'defaitesTemps',
          (v) => `${v} de tes parties sont perdues à la pendule`,
          (v) => `contre ${v} pour tes adversaires`,
        ),
        p.pace?.zeitnotRate !== null &&
          p.pace !== null &&
          `Fautes pour 100 coups : ${short(p.pace.calmRate)} avec du temps, ${short(p.pace.zeitnotRate!)} sans.`,
      ]);
  }
}

/** Ce qui marche : indicateurs meilleurs que ceux des adversaires, ouvertures rentables, progrès nets. */
export function strengths(p: Profile): string[] {
  const out: { text: string; w: number }[] = [];
  const ahead = (id: MetricId, gap: number, text: (mine: string, ref: string) => string): void => {
    // Mes erreurs mises de côté ne comptent pas, les leurs si : la comparaison ne serait pas juste.
    if (p.aside.n && (id === 'piecesEnPrise' || id === 'tactiquesRatees' || id === 'tactiquesSubies')) return;
    const m = p.metrics[id];
    if (m.value === null || m.ref === null || m.n < 10) return;
    const up = id === 'conversion' || id.startsWith('precision');
    const lead = up ? m.value - m.ref : m.ref - m.value;
    if (lead > gap) out.push({ text: text(metricText(id, m.value), metricText(id, m.ref)), w: lead / gap });
  };
  ahead('conversion', 4, (a, b) => `Tu conclus bien : ${a} des points dans les positions gagnantes, contre ${b} pour tes adversaires.`);
  ahead('precisionOuverture', 1.5, (a, b) => `Tu sors bien de l’ouverture : précision ${a}, contre ${b}.`);
  ahead('precisionMilieu', 1.5, (a, b) => `Milieu de partie solide : précision ${a}, contre ${b}.`);
  ahead('precisionFinale', 1.5, (a, b) => `Tes finales tiennent la route : précision ${a}, contre ${b}.`);
  ahead('piecesEnPrise', 0.1, (a, b) => `Tu laisses moins de pièces en prise que tes adversaires : ${a} par partie, contre ${b}.`);
  ahead('tactiquesRatees', 0.12, (a, b) => `Tu saisis plus d’occasions qu’eux : ${a} manquée par partie, contre ${b}.`);
  ahead('tactiquesSubies', 0.25, (a, b) => `Tu te fais moins piéger qu’eux : ${a} fourchette, clouage ou mat permis par partie, contre ${b}.`);
  ahead('defaitesTemps', 3, (a, b) => `Tu gères la pendule : ${a} de défaites au temps, contre ${b} pour eux.`);
  const best = [...p.openings.w, ...p.openings.b].filter((o) => o.rec.n >= 6 && o.gap > 3).sort((a, b) => b.gap - a.gap)[0];
  if (best) {
    out.push({
      text: `Ta meilleure ouverture avec les ${best.side === 'w' ? 'blancs' : 'noirs'} : ${best.family}, ${pct(best.rec.score)} des points sur ${plural(best.rec.n, 'partie')}.`,
      w: 1 + best.gap / 6,
    });
  }
  const m = p.metrics.precision.trend;
  if (m && m.solid && m.progress > 0) {
    out.push({ text: `Ta précision monte : ${num(m.recent, 1)} sur tes ${m.k} dernières parties, ${num(m.previous, 1)} avant.`, w: 3 });
  }
  return out
    .sort((a, b) => b.w - a.w)
    .slice(0, 3)
    .map((x) => x.text);
}

/** Écart net entre les deux couleurs, s'il y en a un. */
export function colourGap({ white: w, black: b }: Profile): string | null {
  if (w.n < 15 || b.n < 15 || Math.abs(w.score - b.score) < 20) return null;
  const [weak, strong] = b.score < w.score ? (['noirs', 'blancs'] as const) : (['blancs', 'noirs'] as const);
  return `Avec les ${weak}, tu marques ${pct(Math.min(w.score, b.score))} des points, contre ${pct(Math.max(w.score, b.score))} avec les ${strong}.`;
}

/** « 7 points », « 2,5 points » : une nulle en vaut un demi. */
const points = (n: number): string => `${num(n, Number.isInteger(n) ? 0 : 1)} point${n >= 2 ? 's' : ''}`;

/** Abandons, quand les parties montrent que continuer rapporte. Vide sinon. */
export function resignFacts(p: Profile): string[] {
  const resigned = p.ends.losses.abandon ?? 0;
  const { me, opp } = p.hopeless;
  const played = (h: Hopeless): number => h.n - h.resigned;
  if (p.level === 'avance' || resigned < 5 || resigned < p.record.l * 0.4 || played(opp) < 8 || opp.points < 2) return [];
  return keep([
    `Tu as abandonné ${num(resigned)} de tes ${num(p.record.l)} défaites.`,
    `Avec moins de 20 % de chances de gain, tes adversaires qui ont joué la suite ont encore marqué ${points(opp.points)} en ${plural(played(opp), 'partie')}.`,
    played(me) >= 5 && `Toi, dans le même cas : ${points(me.points)} en ${plural(played(me), 'partie')}.`,
  ]);
}
