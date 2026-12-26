/** Nombres, dates et pluriels en français. */
import type { MetricValue } from './stats/metrics';
import { metricDef, type MetricId } from './stats/metrics';

const NBSP = '\u00a0';
const NNBSP = '\u202f';

export const num = (x: number, digits = 0): string =>
  x.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).replace('-', '−');

/** « 0,8 » mais « 12 » : une décimale seulement quand elle compte. */
export const short = (x: number): string => num(x, Math.abs(x) < 10 && Math.abs(x - Math.round(x)) > 0.04 ? 1 : 0);

export const pct = (x: number): string => `${num(x)}${NBSP}%`;

export const signed = (x: number, digits = 0): string => {
  const r = Number(x.toFixed(digits));
  return r > 0 ? `+${num(r, digits)}` : num(r, digits);
};

export const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)}${NBSP}${Math.abs(n) < 2 ? one : many}`;

export function metricText(id: MetricId, v: number): string {
  const def = metricDef(id);
  if (def.unit === '%') return id.startsWith('precision') ? num(v, 1) : pct(v);
  // Fréquence par partie : « 0,07 », « 0,4 », « 2,8 », mais « 1 » plutôt que « 1,0 ».
  return num(v, v < 0.095 && v > 0 ? 2 : Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
}

export const metricValueText = (m: MetricValue): string => (m.value === null ? '—' : metricText(m.id, m.value));

const DAY = 86400;

const yearOf = (t: number): number => new Date(t * 1000).getFullYear();

/** « 21 déc. », ou « 9 juil. 2007 » quand ce n'est pas cette année. */
export const dateShort = (t: number, now = Date.now() / 1000): string =>
  new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: yearOf(t) === yearOf(now) ? undefined : 'numeric' });

export const dateLong = (t: number): string =>
  new Date(t * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export const monthYear = (t: number): string => new Date(t * 1000).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

/** « aujourd’hui », « hier », « il y a 4 jours », « 14 déc. », puis « 18/09/2025 » les années d'avant : court, pour les listes. */
export function ago(t: number, now = Date.now() / 1000): string {
  const start = (x: number) => new Date(x * 1000).setHours(0, 0, 0, 0) / 1000;
  const days = Math.round((start(now) - start(t)) / DAY);
  if (days <= 0) return 'aujourd’hui';
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} jours`;
  return yearOf(t) === yearOf(now) ? dateShort(t, now) : new Date(t * 1000).toLocaleDateString('fr-FR');
}

/** « 9:58 », « 0:07 ». */
export function clockText(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

/** « 4 s », « 1 min 20 ». */
export function spentText(seconds: number): string {
  if (seconds < 10) return `${num(seconds, seconds < 9.95 && seconds % 1 > 0.05 ? 1 : 0)}${NBSP}s`;
  if (seconds < 60) return `${Math.round(seconds)}${NBSP}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return s ? `${m}${NBSP}min${NBSP}${String(s).padStart(2, '0')}` : `${m}${NBSP}min`;
}

/** « 10 min », « 3+2 », « 1 min », « 1 jour ». */
export function timeControlText(tc: string): string {
  if (tc.includes('/')) {
    const days = Math.round(Number(tc.split('/')[1]) / DAY);
    return plural(days, 'jour');
  }
  const [base, inc] = tc.split('+').map(Number);
  if (!base) return '—';
  const m = base / 60;
  const main = m < 1 ? `${base}${NNBSP}s` : num(m, m % 1 ? 1 : 0);
  return inc ? `${main}+${inc}` : m < 1 ? main : `${main}${NBSP}min`;
}
