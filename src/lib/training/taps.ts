/**
 * Marques prises pendant une partie : le bouton du téléphone note l'heure, rien d'autre. Ici, on retrouve la partie en
 * cours à cette heure-là, puis l'erreur que le joueur venait de commettre.
 */
import { DROP, type Game, type GameAnalysis } from '../types';
import { movesOf } from '../chess/position';
import { timeSpent } from '../chesscom/parse';
import { refId } from './plan';

export interface Tap {
  /** Secondes UNIX. */
  at: number;
  /** Faux si l'heure ne donne pas les secondes. */
  exact: boolean;
}

const MONTHS = ['jan', 'f[ée]v', 'mars', 'avr', 'mai', 'juin', 'juil', 'ao[uû]', 'sep', 'oct', 'nov', 'd[ée]c'];
const CLOCK = String.raw`(\d{1,2})\s?[:h]\s?(\d{1,2})(?:\s?(?::|min?)\s?(\d{1,2}))?`;
const ISO = /(\d{4})-(\d{2})-(\d{2})[T\s_](\d{2})[:.\-h](\d{2})(?:[:.\-m](\d{2})(?:[.,]\d+)?)?\s?(Z|[+-]\d{2}:?\d{2})?/;
const NUMERIC = new RegExp(String.raw`(\d{1,2})[/.](\d{1,2})[/.](\d{4})\D{1,5}${CLOCK}`);
const WORDS = new RegExp(String.raw`(\d{1,2})(?:er)?\s+(${MONTHS.join('|')})\p{L}*\.?\s+(\d{4})\D{1,5}${CLOCK}`, 'iu');
const EPOCH = /\b([12]\d{9})(\d{3})?\b/;

/** Une ligne, une marque. L'heure est celle du téléphone, sauf si la ligne donne son fuseau. */
function readTap(line: string): Tap | null {
  const local = (y: number, mo: number, d: number, h: string, mi: string, s: string | undefined): Tap | null => {
    const date = new Date(y, mo, d, +h, +mi, s ? +s : 0);
    const real = date.getMonth() === mo && date.getDate() === d && +h < 24 && +mi < 60;
    return real ? { at: date.getTime() / 1000, exact: s !== undefined } : null;
  };
  const iso = ISO.exec(line);
  if (iso) {
    const [, y, mo, d, h, mi, s, zone] = iso;
    if (!zone) return local(+y, +mo - 1, +d, h, mi, s);
    const at = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s ?? '00'}${zone === 'Z' ? zone : `${zone.slice(0, 3)}:${zone.slice(-2)}`}`);
    return Number.isNaN(at) ? null : { at: at / 1000, exact: s !== undefined };
  }
  const n = NUMERIC.exec(line);
  if (n) return local(+n[3], +n[2] - 1, +n[1], n[4], n[5], n[6]);
  const w = WORDS.exec(line);
  if (w) {
    const month = MONTHS.findIndex((m) => new RegExp(`^${m}`, 'iu').test(w[2]));
    return local(+w[3], month, +w[1], w[4], w[5], w[6]);
  }
  const e = EPOCH.exec(line);
  return e ? { at: +e[1], exact: true } : null;
}

export const readTaps = (text: string): Tap[] =>
  text
    .split(/[\n\r;]+/)
    .map(readTap)
    .filter((t): t is Tap => t !== null)
    .sort((a, b) => a.at - b.at);

/** Décalage moyen par demi-coup entre la pendule et l'heure réelle : le réseau en prend un peu à chaque coup. */
const LAG_MAX = 0.4;
/** Marge sur l'heure du téléphone, et temps laissé pour appuyer après la fin d'une partie. */
const SKEW = 3;
const AFTER = 120;
/** On marque une erreur quand l'adversaire l'a punie : elle date d'un ou deux coups, rarement plus. */
const BACK = 8;

/** Heure de chaque demi-coup, précédée de celle du départ. null sans pendule : la partie est alors introuvable. */
function timeline(g: Game): number[] | null {
  if (!g.clk) return null;
  const n = movesOf(g.moves).length;
  const spent = Array.from({ length: n }, (_, k) => timeSpent(g, k) ?? 0);
  const total = spent.reduce((a, b) => a + b, 0);
  const start = g.t0 ?? g.t - total;
  const lag = Math.max(0, Math.min(LAG_MAX, (g.t - start - total) / Math.max(1, n)));
  const out = [start];
  for (const s of spent) out.push(out[out.length - 1] + s + lag);
  return out;
}

export interface TapReport {
  /** Erreurs désignées, « partie:demi-coup ». */
  found: string[];
  /** Marques prises sans erreur grave juste avant. */
  clean: number;
  /** Marques dans une partie pas encore analysée. */
  waiting: number;
  /** Marques hors de toute partie connue. */
  unknown: number;
}

export function matchTaps(taps: readonly Tap[], games: readonly Game[], analyses: ReadonlyMap<string, GameAnalysis>): TapReport {
  const out: TapReport = { found: [], clean: 0, waiting: 0, unknown: 0 };
  if (!taps.length) return out;
  const first = taps[0].at;
  const last = taps[taps.length - 1].at + 60;
  // Seules les parties jouées autour des marques comptent : inutile de dérouler tout l'historique.
  const near = games
    .filter((g) => g.t + AFTER >= first && (g.t0 ?? g.t - 7200) <= last)
    .flatMap((g) => {
      const times = timeline(g);
      return times ? [{ g, times }] : [];
    });
  for (const tap of taps) {
    const at = tap.at + (tap.exact ? SKEW : 59 + SKEW);
    // La plus récente des parties déjà commencées à cette heure-là.
    const hit = near.filter(({ g, times }) => times[0] <= at && tap.at <= g.t + AFTER).sort((a, b) => b.times[0] - a.times[0])[0];
    if (!hit) {
      out.unknown++;
      continue;
    }
    const a = analyses.get(hit.g.id);
    if (!a) {
      out.waiting++;
      continue;
    }
    // Demi-coups déjà joués quand le bouton a été pressé.
    const played = hit.times.filter((t) => t <= at).length - 1;
    const e = a.errs.filter((x) => x.side === hit.g.side && x.drop >= DROP.erreur && x.ply < played && x.ply >= played - BACK).at(-1);
    if (!e) {
      out.clean++;
      continue;
    }
    const id = refId({ gameId: hit.g.id, ply: e.ply });
    if (!out.found.includes(id)) out.found.push(id);
  }
  return out;
}
