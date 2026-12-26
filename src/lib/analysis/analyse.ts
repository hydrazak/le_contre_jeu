/** Analyse d'une partie : Stockfish évalue chaque position, puis chaque erreur est vérifiée et expliquée. */
import { Chess } from 'chessops/chess';
import {
  balance,
  exchange,
  hangCause,
  isKingAttack,
  isPassedPawnRun,
  isTrade,
  lastingGain,
  motifOf,
  pieceBalance,
  walk,
  type Gain,
  type Step,
} from '../chess/motifs';
import { epdOf, legalMove, movesOf, phaseOf, sideAt } from '../chess/position';
import { MATED, accuracyOf, isMate, mateIn, moveQualities, winPct } from '../chess/score';
import type { Engine, Line } from '../engine/uci';
import { timeLeft, timeSpent } from '../chesscom/parse';
import { ANALYSIS_VERSION, DROP, severity } from '../types';
import type { ErrorRec, Game, GameAnalysis, HangCause, Phase, Side, Theme, Way } from '../types';

export interface AnalyseOptions {
  /** Effort par position. 60 000 nœuds suffisent pour juger des parties d'amateurs. */
  nodes: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Évaluations des positions d'ouverture déjà vues, partagées entre les parties. */
  book?: Map<string, Line>;
}

const BOOK_PLIES = 16;
const LINE_LENGTH = 10;
/** Un coup à moins de 4 points du meilleur est accepté comme bonne réponse à l'entraînement. */
const GOOD_MARGIN = 4;
/** Au-delà de 5 coups, un « mat » n'est pas ce que le joueur a raté : c'est l'attaque ou le matériel. */
const NEAR_MATE = 5;

export interface Verdict {
  theme: Theme;
  way: Way;
  cause: HangCause | null;
  /** Nombre de coups à voir d'avance, null si rien de concret ne se passe. */
  depth: number | null;
}

/**
 * Matériel gagné par le camp au trait, si son évaluation (`score`) le confirme. Une ligne qui finit avec
 * une pièce de plus dans une position égale cache une compensation : ce n'est pas elle qui explique l'erreur.
 */
export function realGain(steps: readonly Step[], start: number, pieces: number, score: number): Gain | null {
  for (const [from, measure] of [[start, balance], [pieces, pieceBalance]] as const) {
    const gain = lastingGain(steps, from, 8, 2, measure);
    if (gain) return gain.at > 0 && from + gain.points >= 2 && score < 60 ? null : gain;
  }
  return null;
}

/** Même garde-fou pour un simple pion, gagné dans les deux coups. */
export function realPawn(steps: readonly Step[], start: number, score: number): Gain | null {
  const gain = lastingGain(steps, start, 4, 1);
  return gain && gain.at > 0 && start + gain.points >= 1 && score < 40 ? null : gain;
}

/** Un gain au demi-coup 0 se voit en un coup, au demi-coup 2 en deux coups. */
const movesTo = (gain: Gain): number => gain.at / 2 + 1;

/**
 * Explique une erreur : `best` est la ligne qu'il fallait jouer, `refute` la réponse de l'adversaire.
 * Les évaluations sont du point de vue du joueur fautif.
 */
export function explain(
  pos: Chess,
  played: string,
  best: readonly string[],
  refute: readonly string[],
  before: number,
  after: number,
  phase: Phase,
): Verdict {
  const me = pos.turn;
  const [playedStep] = walk(pos, [played], 1);
  const theirs = walk(playedStep.after, refute);
  const mine = walk(pos, best);
  const mateAgainst = mateIn(after);
  const mateFor = mateIn(before);
  if (mateAgainst !== null && mateAgainst < 0 && mateAgainst >= -NEAR_MATE) {
    return { theme: motifOf(theirs, null), way: 'subi', cause: null, depth: Math.max(1, -mateAgainst) };
  }
  const stillMating = isMate(after) && after > 0;
  if (mateFor !== null && mateFor > 0 && mateFor <= NEAR_MATE && !stillMating) {
    return { theme: motifOf(mine, null), way: 'rate', cause: null, depth: mateFor };
  }
  const mineStart = balance(pos.board, me);
  const pieces = pieceBalance(pos.board, me);
  const lost = realGain(theirs, -mineStart, -pieces, -after);
  const missed = realGain(mine, mineStart, pieces, before);
  const owed = balance(playedStep.after.board, me) - mineStart;
  if (lost && (!missed || lost.points >= missed.points)) {
    const theme = motifOf(theirs, lost, owed);
    return { theme, way: 'subi', cause: theme === 'pieceEnPrise' ? hangCause(playedStep, theirs[0].move) : null, depth: movesTo(lost) };
  }
  if (missed) return { theme: motifOf(mine, missed), way: 'rate', cause: null, depth: movesTo(missed) };
  if (mateAgainst !== null && mateAgainst < 0) return { theme: 'mat', way: 'subi', cause: null, depth: -mateAgainst };
  if (mateFor !== null && mateFor > 0 && !stillMating) return { theme: 'mat', way: 'rate', cause: null, depth: mateFor };

  // Pas de pièce en jeu : roi attaqué, pion passé, pion perdu, mauvais échange, puis la phase de jeu.
  if (isKingAttack(theirs)) return { theme: 'roi', way: 'subi', cause: null, depth: null };
  if (isKingAttack(mine)) return { theme: 'roi', way: 'rate', cause: null, depth: null };
  if (isPassedPawnRun(theirs)) return { theme: 'promotion', way: 'subi', cause: null, depth: null };
  if (isPassedPawnRun(mine)) return { theme: 'promotion', way: 'rate', cause: null, depth: null };
  const pawnLost = realPawn(theirs, -mineStart, -after);
  if (pawnLost) {
    const first = theirs[0];
    const direct = first.capture !== null && exchange(first.before, first.move) - owed >= 1;
    return { theme: 'pion', way: 'subi', cause: direct ? hangCause(playedStep, first.move, 1) : null, depth: movesTo(pawnLost) };
  }
  const pawnMissed = realPawn(mine, mineStart, before);
  if (pawnMissed) return { theme: 'pion', way: 'rate', cause: null, depth: movesTo(pawnMissed) };
  if (isTrade(playedStep, theirs[0])) return { theme: 'echange', way: null, cause: null, depth: null };
  return { theme: phase === 'milieu' ? 'positionnel' : phase, way: null, cause: null, depth: null };
}

const pair = <T>(side: Side, mine: T, theirs: T, me: Side): [T, T] => (side === me ? [mine, theirs] : [theirs, mine]);

export async function analyseGame(game: Game, engine: Engine, options: AnalyseOptions): Promise<GameAnalysis> {
  const { nodes, signal, book } = options;
  const moves = movesOf(game.moves);
  const n = moves.length;
  const positions: Chess[] = [Chess.default()];
  for (const uci of moves) {
    const next = positions[positions.length - 1].clone();
    next.play(legalMove(next, uci)!);
    positions.push(next);
  }

  await engine.newGame();
  /** Point de vue du camp au trait. */
  const lines: Line[] = new Array(n + 1);
  for (let k = n; k >= 0; k--) {
    signal?.throwIfAborted();
    const pos = positions[k];
    if (pos.isCheckmate()) lines[k] = { score: MATED, depth: 0, moves: [] };
    else if (pos.isEnd()) lines[k] = { score: 0, depth: 0, moves: [] };
    else {
      const key = book && k <= BOOK_PLIES ? epdOf(pos) : null;
      const known = key ? book!.get(key) : undefined;
      const line = known ?? (await engine.search({ moves: moves.slice(0, k) }, { nodes }))[0];
      lines[k] = line ?? { score: 0, depth: 0, moves: [] };
      if (key && !known) book!.set(key, lines[k]);
    }
    options.onProgress?.(n - k + 1, n + 1);
  }

  const ev = lines.map((l, k) => (sideAt(k) === 'w' ? l.score : -l.score));
  const wins = ev.map(winPct);
  const counts: GameAnalysis['counts'] = { imprecision: [0, 0], erreur: [0, 0], gaffe: [0, 0] };
  const errs: ErrorRec[] = [];

  for (let k = 0; k < n; k++) {
    if (lines[k].moves[0] === moves[k]) continue;
    const side = sideAt(k);
    const who = side === game.side ? 0 : 1;
    let before = lines[k].score;
    let after = -lines[k + 1].score;
    let drop = winPct(before) - winPct(after);
    let best = lines[k].moves;
    let refute = lines[k + 1].moves;
    let good: string[] | null = null;
    const mate = mateIn(before);
    const missedMate = mate !== null && mate > 0 && mate <= 3 && !(isMate(after) && after > 0);

    if (drop >= DROP.erreur) {
      // Seconde lecture, plus profonde, à partir de la même position : écarte les fausses alertes.
      signal?.throwIfAborted();
      const where = { moves: moves.slice(0, k) };
      const top = await engine.search(where, { nodes: nodes * 3, multipv: 3 });
      let own = top.find((l) => l.moves[0] === moves[k]);
      own ??= (await engine.search(where, { nodes: Math.round(nodes * 1.5), only: [moves[k]] }))[0];
      if (top[0] && own) {
        before = top[0].score;
        after = positions[k + 1].isCheckmate() ? -MATED : own.score;
        drop = Math.max(0, winPct(before) - winPct(after));
        best = top[0].moves;
        if (own.moves.length > 1) refute = own.moves.slice(1);
        if (who === 0) {
          // Recherche interrompue entre deux profondeurs : le même coup peut figurer sur deux lignes.
          good = [...new Set(top.filter((l) => winPct(before) - winPct(l.score) <= GOOD_MARGIN).map((l) => l.moves[0]))];
        }
      }
    }

    const level = best[0] === moves[k] ? null : severity(drop);
    if (level) counts[level][who]++;
    if (!(drop >= DROP.erreur && level) && !missedMate) continue;
    const phase = phaseOf(positions[k], k);
    errs.push({
      ply: k,
      side,
      played: moves[k],
      best: best[0],
      line: best.slice(0, LINE_LENGTH),
      refute: refute.slice(0, LINE_LENGTH),
      before,
      after,
      drop: Math.round(drop * 10) / 10,
      ...explain(positions[k], moves[k], best, refute, before, after, phase),
      phase,
      spent: timeSpent(game, k),
      left: timeLeft(game, k),
      good,
    });
  }

  const quality = moveQualities(wins);
  const accuracy = (side: Side, phase?: Phase): number | null => {
    const kept = quality.filter((_, k) => sideAt(k) === side && (!phase || phaseOf(positions[k], k) === phase));
    // Moins de trois coups dans une phase : la moyenne ne veut rien dire.
    if (phase && kept.length < 3) return null;
    const a = accuracyOf(kept);
    return a === null ? null : Math.round(a * 10) / 10;
  };
  const both = (phase?: Phase): [number | null, number | null] =>
    pair('w', accuracy('w', phase), accuracy('b', phase), game.side);

  return {
    id: game.id,
    v: ANALYSIS_VERSION,
    nodes,
    at: Math.floor(Date.now() / 1000),
    ev,
    best: lines.map((l) => l.moves[0] ?? ''),
    acc: both(),
    phases: { ouverture: both('ouverture'), milieu: both('milieu'), finale: both('finale') },
    counts,
    errs,
  };
}

/**
 * Une partie quittée au bout de quelques coups n'apprend rien. Une partie finie par un mat ou un abandon en quatre
 * coups, si : chez un débutant, c'est même la plus instructive.
 */
export const worthAnalysing = (g: Game): boolean => {
  const n = movesOf(g.moves).length;
  return n >= 10 || (n >= 6 && (g.end === 'mat' || g.end === 'abandon'));
};

