/** Les deux commentaires d'une erreur, prêts à afficher : pourquoi le coup joué est mauvais, pourquoi l'autre est mieux. */
import type { Chess } from 'chessops/chess';
import { numberedLine, numberedMove, playUci, posAt, type Notation } from '../chess/position';
import { depthOf, levelOf } from '../stats/level';
import type { RepeatedMistake } from '../stats/profile';
import type { ErrorRec, Game, GameAnalysis, Phase, Severity } from '../types';
import { severity } from '../types';
import { comment, type Mistake } from './comment';
import { SEVERITY_LABEL, THEME_LABEL, THEME_PLAIN } from './labels';

export interface Reason {
  /** « Pourquoi 14…Te5 est une gaffe ». */
  head: string;
  text: string;
  /** Suite du moteur à l'appui, numérotée. */
  line: string;
  /** La même, à rejouer sur l'échiquier depuis la position de départ. */
  moves: string[];
}

export interface Why {
  /** « Gaffe : pièce en prise ». */
  title: string;
  bad: Reason;
  good: Reason;
  /** Chances de gain avec chaque coup. */
  odds: string;
  /** Le motif en une phrase, pour un débutant. */
  plain: string | null;
}

const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const word = (drop: number): string => lower(SEVERITY_LABEL[severity(drop) ?? 'imprecision']);

/** Longueur de variante à montrer : `least` demi-coups, davantage si le texte cite un coup plus lointain. */
function cut(pos: Chess, moves: readonly string[], least: number, text: string, notation: Notation): string[] {
  const p = pos.clone();
  let n = Math.min(least, moves.length);
  for (const [i, uci] of moves.entries()) {
    if (text.includes(numberedMove(p, uci, notation))) n = Math.max(n, i + 1);
    playUci(p, uci);
  }
  return moves.slice(0, n);
}

/** Suite après `first`, du point de vue de la position de départ. */
function reasonFor(pos: Chess, first: string, rest: readonly string[], head: string, text: string, least: number, notation: Notation): Reason {
  const moves = [first, ...rest];
  const shown = cut(pos, moves, least + 1, text, notation);
  return { head, text, line: numberedLine(pos, shown, notation), moves: shown };
}

function explain(c: Mistake, drop: number, least: number, notation: Notation): Pick<Why, 'bad' | 'good' | 'odds'> & { theme: ReturnType<typeof comment>['theme'] } {
  const { pos } = c;
  const said = comment(c, notation);
  return {
    bad: reasonFor(pos, c.played, c.refute, `Pourquoi ${numberedMove(pos, c.played, notation)} est une ${word(drop)}`, said.bad, least, notation),
    good: reasonFor(pos, c.line[0], c.line.slice(1), `Pourquoi ${numberedMove(pos, c.line[0], notation)} est mieux`, said.good, least, notation),
    odds: said.odds,
    theme: said.theme,
  };
}

const mistakeOf = (g: Game, e: ErrorRec): Mistake => ({
  pos: posAt(g.moves, e.ply),
  played: e.played,
  line: e.line.length ? e.line : [e.best],
  refute: e.refute,
  before: e.before,
  after: e.after,
  phase: e.phase,
});

export function whyError(g: Game, e: ErrorRec, notation: Notation): Why {
  const sev: Severity | null = severity(e.drop);
  // Au début, trois demi-coups suffisent, sauf si l'idée n'arrive qu'après.
  const first = levelOf(g.me) === 'debutant';
  const least = first ? Math.max(3, Math.min(5, 2 * (depthOf(g, e) ?? 2) - 1)) : 5;
  const { theme, ...why } = explain(mistakeOf(g, e), e.drop, least, notation);
  const about = theme ?? e.theme;
  return {
    ...why,
    title: `${sev ? `${SEVERITY_LABEL[sev]} : ` : ''}${lower(THEME_LABEL[about])}`,
    plain: (first && THEME_PLAIN[about]) || null,
  };
}

/** Même chose pour un autre coup essayé pendant l'exercice. `reply` et `score` : suite et évaluation après ce coup. */
export function whyAttempt(g: Game, e: ErrorRec, uci: string, reply: readonly string[], score: number, cost: number, notation: Notation): Reason {
  return explain({ ...mistakeOf(g, e), played: uci, refute: reply, after: score }, cost, 3, notation).bad;
}

/** Suites calculées sur place quand aucune partie ne les contient. */
export interface FoundLines {
  /** Après le coup joué, sans lui. */
  refute?: readonly string[];
  /** À partir du meilleur coup. */
  line?: readonly string[];
}

export interface OpeningWhy extends Pick<Why, 'bad' | 'good' | 'odds'> {
  refute: readonly string[];
  line: readonly string[];
  attempt: (uci: string, reply: readonly string[], score: number, cost: number) => Reason;
}

/** Erreur répétée dans l'ouverture : on l'explique à partir de la première partie où le moteur l'a relevée. */
export function whyOpening(m: RepeatedMistake, analyses: ReadonlyMap<string, GameAnalysis>, notation: Notation, found: FoundLines = {}): OpeningWhy | null {
  const ply = m.path.length;
  const pos = posAt(m.path.join(' '), ply);
  const phase: Phase = 'ouverture';
  const sign = m.side === 'w' ? 1 : -1;
  const sources = m.gameIds.flatMap((id) => analyses.get(id) ?? []);
  const same = sources.flatMap((a) => a.errs).filter((x) => x.ply === ply && x.played === m.played && x.side === m.side);
  const e = same[0];
  const line = same.find((x) => x.line[0] === m.best && x.line.length > 1)?.line ?? found.line ?? [m.best];
  let c: Mistake;
  if (e) {
    c = { pos, played: m.played, line, refute: e.refute.length ? e.refute : (found.refute ?? []), before: e.before, after: e.after, phase };
  } else {
    const a = sources[0];
    if (!a) return null;
    const reply = a.best[ply + 1];
    c = { pos, played: m.played, line, refute: found.refute ?? (reply ? [reply] : []), before: sign * a.ev[ply], after: sign * a.ev[ply + 1], phase };
  }
  const { bad, good, odds } = explain(c, m.drop, 3, notation);
  return {
    bad,
    good,
    odds,
    refute: c.refute,
    line,
    attempt: (uci, reply, score, cost) => explain({ ...c, played: uci, refute: reply, after: score }, cost, 3, notation).bad,
  };
}

