/** Séance commencée : gardée après chaque réponse, reprise au même exercice après une fermeture ou une mise à jour de l'app. */
import type { Game, GameAnalysis } from '../types';
import { DRILLS } from './drills';
import type { Plan } from './plan';
import type { Block, Exercise } from './session';

/** Séance d'un programme. */
export interface SessionRef {
  plan: string;
  index: number;
}

/** Position en cours contre Stockfish, dans l'exercice ouvert. */
export interface OpenGame {
  moves: string[];
  /** Jouée jusqu'ici sans indice. */
  clean: boolean;
}

/** Enregistré tel quel : une version plus récente de l'app doit savoir le relire. */
export interface OpenRun {
  /** Programme auquel appartient la séance. */
  plan: string;
  blocks: Block[];
  /** Réussi du premier coup ou non, par rang d'exercice. Les réponses se suivent depuis le premier. */
  results: Record<number, boolean>;
  game?: OpenGame;
  /** Dernier enregistrement, secondes UNIX. */
  t: number;
}

/** Exercices déjà faits. C'est aussi le rang de celui qui attend. */
export const answered = (results: OpenRun['results']): number => Object.keys(results).length;

export const exercisesOf = (blocks: readonly Block[]): Exercise[] => blocks.flatMap((b) => b.exercises);

/** Séance à proposer : celle qu'on a laissée en cours, sinon la première pas encore faite. -1 : programme terminé. */
export function nextSession(plan: Plan, done: Readonly<Record<number, unknown>>, runs: Readonly<Record<number, OpenRun>>): number {
  const left = plan.seances.map((_, i) => i).filter((i) => !done[i]);
  const started = left.filter((i) => runs[i]?.plan === plan.id).sort((a, b) => runs[b].t - runs[a].t);
  return started[0] ?? left[0] ?? -1;
}

/**
 * Prépare la reprise. Ce qui reste à faire doit encore avoir un sens : une erreur mise de côté ou une partie disparue
 * entre-temps saute. Ce qui est fait ne bouge pas, donc chaque réponse garde son rang.
 */
export function reviveRun(run: OpenRun, games: readonly Game[], analyses: ReadonlyMap<string, GameAnalysis>): OpenRun {
  const known = new Set(games.map((g) => g.id));
  const alive = (x: Exercise): boolean => {
    if (x.kind !== 'revision' && x.kind !== 'conversion' && x.kind !== 'gaffe') return true;
    const a = analyses.get(x.gameId);
    if (!a || !known.has(x.gameId)) return false;
    return (x.kind === 'gaffe' && !x.blunder) || a.errs.some((e) => e.ply === x.ply);
  };
  // Une finale suit la version actuelle de sa fiche.
  const latest = (x: Exercise): Exercise => (x.kind === 'finale' ? { ...x, drill: DRILLS.find((d) => d.id === x.drill.id) ?? x.drill } : x);
  const same = (x: Exercise): boolean => {
    const now = latest(x);
    return x.kind !== 'finale' || now.kind !== 'finale' || now.drill.fen === x.drill.fen;
  };
  const done = answered(run.results);
  const { game, ...rest } = run;
  const waiting = exercisesOf(run.blocks)[done];
  let rank = 0;
  return {
    ...rest,
    blocks: run.blocks
      .map((b) => ({ ...b, exercises: b.exercises.filter((x) => rank++ < done || alive(x)).map(latest) }))
      .filter((b) => b.exercises.length),
    ...(game && waiting && alive(waiting) && same(waiting) && { game }),
  };
}
