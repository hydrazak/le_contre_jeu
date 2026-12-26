/** Erreurs triées par le joueur : une erreur d'inattention sort de l'entraînement, sans disparaître de la partie. */
import { DROP, type ErrorRec, type Game, type GameAnalysis } from '../types';
import { inReach, type Level } from '../stats/level';
import { errorsOf } from '../stats/metrics';
import { parseRef, refId } from './plan';

export interface Flag {
  /** 1 : inattention, mise de côté. 0 : vue au tri, à travailler. */
  i: 0 | 1;
  /** Date du tri, secondes UNIX. */
  t: number;
}

/** Par position, « partie:demi-coup ». */
export type Flags = Readonly<Record<string, Flag>>;

/** Mes erreurs jamais triées, dans les `max` dernières parties qui en ont. Celles qui dépassent mon niveau n'y sont pas. */
export function toSort(
  games: readonly Game[],
  analyses: ReadonlyMap<string, GameAnalysis>,
  flags: Flags,
  level: Level,
  max: number,
): { g: Game; e: ErrorRec }[] {
  const out: { g: Game; e: ErrorRec }[] = [];
  for (let i = games.length - 1, found = 0; i >= 0 && found < max; i--) {
    const g = games[i];
    const a = analyses.get(g.id);
    if (!a) continue;
    const left = errorsOf(g, a, 0).filter((e) => e.drop >= DROP.erreur && !flags[refId({ gameId: g.id, ply: e.ply })] && inReach(level, g, e));
    if (!left.length) continue;
    found++;
    out.push(...left.map((e) => ({ g, e })));
  }
  return out;
}

const copies = new WeakMap<GameAnalysis, { key: string; copy: GameAnalysis }>();

/**
 * Analyses vues par l'entraînement : les erreurs mises de côté passent de `errs` à `aside`. Une partie jamais triée garde
 * son analyse d'origine, et une copie ne change que si le tri change : les calculs faits par analyse restent valables.
 */
export function withoutSlips(analyses: ReadonlyMap<string, GameAnalysis>, flags: Flags): ReadonlyMap<string, GameAnalysis> {
  const byGame = new Map<string, number[]>();
  for (const id in flags) {
    const { gameId, ply } = parseRef(id);
    const list = byGame.get(gameId) ?? [];
    if (flags[id].i) list.push(ply);
    byGame.set(gameId, list);
  }
  if (!byGame.size) return analyses;
  const out = new Map(analyses);
  for (const [id, plies] of byGame) {
    const a = analyses.get(id);
    if (!a) continue;
    const key = plies.sort((x, y) => x - y).join();
    let c = copies.get(a);
    if (c?.key !== key) {
      const slip = (e: ErrorRec): boolean => plies.includes(e.ply);
      c = { key, copy: { ...a, errs: a.errs.filter((e) => !slip(e)), aside: a.errs.filter(slip) } };
      copies.set(a, c);
    }
    out.set(id, c.copy);
  }
  return out;
}
