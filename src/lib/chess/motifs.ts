/**
 * Reconnaît le motif tactique d'une ligne de jeu.
 *
 * Entrée : une position et la suite du moteur, jouée par le camp au trait (« l'attaquant »).
 * Sortie : le motif principal qui explique le gain. Écrit d'après les définitions
 * échiquéennes et vérifié contre les étiquettes de 10 000 exercices Lichess
 * (voir tests/motifs.test.ts et tools/check_motifs.ts).
 */
import { attacks, between } from 'chessops/attacks';
import type { Board } from 'chessops/board';
import type { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import type { Color, NormalMove, Role, Square } from 'chessops/types';
import { opposite, squareFile, squareRank } from 'chessops/util';
import type { HangCause, Theme } from '../types';
import { VALUE, legalMove, material } from './position';

export interface Step {
  move: NormalMove;
  uci: string;
  role: Role;
  /** Pièce capturée (« pawn » pour une prise en passant). */
  capture: Role | null;
  before: Chess;
  after: Chess;
}

/** Déroule une ligne UCI ; s'arrête au premier coup illégal ou après `max` demi-coups. */
export function walk(pos: Chess, ucis: readonly string[], max = 12): Step[] {
  const steps: Step[] = [];
  let before = pos;
  for (const uci of ucis.slice(0, max)) {
    const move = legalMove(before, uci);
    if (!move) break;
    const role = before.board.getRole(move.from)!;
    const target = before.board.get(move.to);
    const castles = target?.color === before.turn;
    const enPassant = role === 'pawn' && !target && squareFile(move.from) !== squareFile(move.to);
    const after = before.clone();
    after.play(move);
    steps.push({ move, uci, role, capture: enPassant ? 'pawn' : target && !castles ? target.role : null, before, after });
    before = after;
  }
  return steps;
}

/** Pièces de `by` qui attaquent la case, compte tenu des cases occupées. */
export function attackersOf(pos: Chess, square: Square, by: Color, occupied = pos.board.occupied): SquareSet {
  return pos.kingAttackers(square, by, occupied).intersect(occupied);
}

/** Une pièce peut-elle quitter sa case sans exposer son roi à une pièce à longue portée ? */
function freeToTake(pos: Chess, from: Square, target: Square, occupied: SquareSet): boolean {
  const piece = pos.board.get(from)!;
  const king = pos.board.kingOf(piece.color);
  if (king === undefined) return true;
  const occ = occupied.without(from).with(target);
  return attackersOf(pos, king, opposite(piece.color), occ).without(target).isEmpty();
}

function cheapestAttacker(pos: Chess, target: Square, by: Color, occupied: SquareSet, pins: boolean): Square | undefined {
  let best: Square | undefined;
  let bestValue = Infinity;
  for (const sq of attackersOf(pos, target, by, occupied)) {
    if (sq === target) continue;
    const role = pos.board.getRole(sq)!;
    const value = VALUE[role];
    if (value >= bestValue) continue;
    if (role === 'king') {
      if (attackersOf(pos, target, opposite(by), occupied.without(sq)).without(target).nonEmpty()) continue;
    } else if (pins && !freeToTake(pos, sq, target, occupied)) continue;
    best = sq;
    bestValue = value;
  }
  return best;
}

/**
 * Bilan matériel d'une prise une fois tous les échanges faits sur la case.
 * Le trait n'intervient pas : on peut demander « et si c'était à lui de prendre ? ».
 */
export function exchange(pos: Chess, move: NormalMove, pins = true): number {
  const board = pos.board;
  const mover = board.get(move.from);
  if (!mover) return 0;
  const victim = board.get(move.to);
  let occupied = board.occupied.without(move.from).with(move.to);
  let first = victim ? VALUE[victim.role] : 0;
  if (!victim && mover.role === 'pawn' && squareFile(move.from) !== squareFile(move.to)) {
    first = 1;
    occupied = occupied.without(squareRank(move.from) * 8 + squareFile(move.to));
  }
  let onSquare = VALUE[move.promotion ?? mover.role];
  if (move.promotion) first += onSquare - 1;
  const gains = [first];
  let side = opposite(mover.color);
  for (;;) {
    const from = cheapestAttacker(pos, move.to, side, occupied, pins);
    if (from === undefined) break;
    gains.push(onSquare - gains[gains.length - 1]);
    onSquare = VALUE[board.getRole(from)!];
    occupied = occupied.without(from);
    side = opposite(side);
  }
  for (let i = gains.length - 1; i > 0; i--) gains[i - 1] = -Math.max(-gains[i - 1], gains[i]);
  return gains[0];
}

/** Meilleur gain possible en prenant sur cette case, tous attaquants confondus. */
export function bestCapture(pos: Chess, square: Square, by: Color, pins = true): { gain: number; from: Square } | null {
  let best: { gain: number; from: Square } | null = null;
  for (const from of attackersOf(pos, square, by)) {
    const role = pos.board.getRole(from)!;
    if (role === 'king' && attackersOf(pos, square, opposite(by), pos.board.occupied.without(from)).nonEmpty()) continue;
    if (pins && role !== 'king' && !freeToTake(pos, from, square, pos.board.occupied)) continue;
    const gain = exchange(pos, { from, to: square }, pins);
    if (!best || gain > best.gain) best = { gain, from };
  }
  return best;
}

/** Avantage matériel de `color`. */
export const balance = (board: Board, color: Color): number => material(board, color) - material(board, opposite(color));

/** Le même sans compter les pions : une tour contre un cavalier et un pion reste une perte de qualité. */
export const pieceBalance = (board: Board, color: Color): number =>
  balance(board, color) - board.pieces(color, 'pawn').size() + board.pieces(opposite(color), 'pawn').size();

/** Ce que le camp au trait peut encore rafler au bout de la ligne. */
export function loose(pos: Chess): number {
  let best = 0;
  const me = pos.turn;
  const ctx = pos.ctx();
  if (ctx.checkers.nonEmpty()) return 0;
  for (const sq of pos.board[opposite(me)]) {
    if (pos.board.getRole(sq) === 'king') continue;
    const c = bestCapture(pos, sq, me);
    if (c && c.gain > best) best = c.gain;
  }
  return best;
}

export interface Gain {
  /** Demi-coup à partir duquel le gain est acquis jusqu'au bout de la ligne. */
  at: number;
  points: number;
}

/**
 * Matériel gagné par l'attaquant et encore là quatre demi-coups plus tard, ou null.
 * `start` est l'équilibre matériel de référence : après une prise adverse, reprendre
 * ne gagne rien, donc on compare à la position d'avant cette prise.
 */
export function lastingGain(
  steps: readonly Step[],
  start: number,
  horizon = 8,
  threshold = 2,
  measure: (board: Board, color: Color) => number = balance,
): Gain | null {
  if (!steps.length) return null;
  const me = steps[0].before.turn;
  const diff = steps.map((s) => measure(s.after.board, me) - start);
  const last = steps[steps.length - 1].after;
  const n = diff.length - 1;
  if (last.turn !== me && !last.isCheckmate()) diff[n] -= loose(last);
  for (let i = 0; i <= Math.min(n, horizon); i += 2) {
    const points = Math.min(...diff.slice(i, i + 5));
    if (points >= threshold) return { at: i, points };
  }
  return null;
}

const isSlider = (role: Role): boolean => role === 'bishop' || role === 'rook' || role === 'queen';

/** Mat du couloir : roi sur sa dernière rangée, enfermé par ses propres pièces, maté le long de la rangée. */
function isBackRankMate(pos: Chess): boolean {
  const king = pos.board.kingOf(pos.turn);
  if (king === undefined) return false;
  const rank = squareRank(king);
  if (rank !== (pos.turn === 'white' ? 0 : 7)) return false;
  const front = rank === 0 ? 1 : 6;
  for (let f = Math.max(0, squareFile(king) - 1); f <= Math.min(7, squareFile(king) + 1); f++) {
    if (pos.board.getColor(front * 8 + f) !== pos.turn) return false;
  }
  for (const c of pos.ctx().checkers) if (squareRank(c) === rank && isSlider(pos.board.getRole(c)!)) return true;
  return false;
}

/** Cibles qu'une pièce menace vraiment de gagner (le roi compte : il est en échec). */
export function realTargets(pos: Chess, from: Square): Square[] {
  const piece = pos.board.get(from)!;
  const out: Square[] = [];
  for (const sq of attacks(piece, from, pos.board.occupied).intersect(pos.board[opposite(piece.color)])) {
    const role = pos.board.getRole(sq)!;
    if (role === 'king') out.push(sq);
    else if (role !== 'pawn' && (VALUE[role] > VALUE[piece.role] || exchange(pos, { from, to: sq }) >= 2)) out.push(sq);
  }
  return out;
}

/** La pièce a-t-elle au moins une case (ou une prise) où elle ne se perd pas ? */
function canEscape(pos: Chess, square: Square): boolean {
  const piece = pos.board.get(square)!;
  if (pos.turn !== piece.color) return true;
  for (const to of pos.dests(square)) {
    const victim = pos.board.getRole(to);
    const gained = victim ? VALUE[victim] : 0;
    const next = pos.clone();
    next.play({ from: square, to, promotion: piece.role === 'pawn' && (to >= 56 || to < 8) ? 'queen' : undefined });
    const answer = bestCapture(next, to, opposite(piece.color));
    if (!answer || gained - answer.gain > -2) return true;
  }
  return false;
}

/** Clouages d'une pièce sur son roi ou sur une pièce plus précieuse : qui cloue, et ce qu'il y a derrière. */
export function pinsOn(pos: Chess, square: Square, by: Color): { from: Square; behind: Square }[] {
  const out: { from: Square; behind: Square }[] = [];
  const piece = pos.board.get(square);
  if (!piece || piece.color === by || piece.role === 'king') return out;
  const occ = pos.board.occupied;
  for (const from of pos.board[by]) {
    const role = pos.board.getRole(from)!;
    if (!isSlider(role)) continue;
    const slider = { role, color: by };
    if (!attacks(slider, from, occ).has(square)) continue;
    for (const behind of attacks(slider, from, occ.without(square)).intersect(pos.board[piece.color])) {
      if (!between(from, behind).has(square)) continue;
      const hidden = pos.board.getRole(behind)!;
      if (hidden === 'king' || (VALUE[hidden] > VALUE[piece.role] && VALUE[hidden] > VALUE[role])) out.push({ from, behind });
    }
  }
  return out;
}

const pinners = (pos: Chess, square: Square, by: Color): SquareSet =>
  pinsOn(pos, square, by).reduce((set, p) => set.with(p.from), SquareSet.empty());

/** Attaque sérieuse découverte par une pièce de `me` qui quitte la ligne d'une autre : qui attaque, et quoi. */
export function uncovered(s: Step, me: Color): { from: Square; target: Square } | null {
  const occ = s.after.board.occupied;
  for (const f of s.after.board[me]) {
    if (f === s.move.to) continue;
    const role = s.after.board.getRole(f)!;
    if (!isSlider(role)) continue;
    for (const t of attacks({ role, color: me }, f, occ).intersect(s.after.board[opposite(me)])) {
      if (!between(f, t).has(s.move.from)) continue;
      const hit = s.after.board.getRole(t)!;
      if (hit === 'king' || (hit !== 'pawn' && (VALUE[hit] > VALUE[role] || exchange(s.after, { from: f, to: t }) >= 2))) {
        return { from: f, target: t };
      }
    }
  }
  return null;
}

/** Motif d'une ligne, avec de quoi le raconter : l'étape où il apparaît et les cases en jeu. */
export type Motif =
  | { theme: 'mat' | 'couloir' | 'calcul' | 'pieceEnPrise' }
  | { theme: 'promotion'; at: number }
  | { theme: 'fourchette'; at: number; targets: Square[] }
  | { theme: 'decouverte'; at: number; from: Square; target: Square }
  /** `at` attaque la pièce en `front` ; quand elle s'écarte, celle en `behind` tombe. */
  | { theme: 'enfilade'; at: number; front: Square; behind: Square }
  /** Le défenseur en `guard` protégeait `target`. */
  | { theme: 'defenseur'; at: number; how: 'pris' | 'attire' | 'chasse' | 'coupe'; guard: Square; target: Square }
  | { theme: 'clouage'; at: number; pinned: Square; from: Square; behind: Square }
  /** Une pièce clouée fait semblant de défendre la case `square`. */
  | { theme: 'clouage'; at: number; square: Square }
  | { theme: 'piege'; at: number; square: Square };

export const motifOf = (steps: readonly Step[], gain: Gain | null, owed = 0): Theme => motif(steps, gain, owed).theme;

/**
 * Motif principal d'une ligne qui gagne du matériel (`gain`) ou qui mate (`gain` null).
 * `owed` : matériel que l'adversaire vient de prendre ; le récupérer n'est pas un gain.
 */
export function motif(steps: readonly Step[], gain: Gain | null, owed = 0): Motif {
  if (!steps.length) return { theme: gain ? 'calcul' : 'mat' };
  const last = steps[steps.length - 1].after;
  if (!gain) return { theme: last.isCheckmate() && isBackRankMate(last) ? 'couloir' : 'mat' };

  const me = steps[0].before.turn;
  const foe = opposite(me);
  const line = steps.slice(0, gain.at + 1);
  const first = line[0];

  const queens = line.findIndex((s, i) => i % 2 === 0 && s.move.promotion);
  if (queens >= 0) return { theme: 'promotion', at: queens };

  if (first.capture && exchange(first.before, first.move) - owed >= 2) {
    return exchange(first.before, first.move, false) - owed < 2
      ? { theme: 'clouage', at: 0, square: first.move.to }
      : { theme: 'pieceEnPrise' };
  }

  // Fourchette : une pièce attaque deux cibles, puis en prend une (ou est prise par l'une d'elles, reprise).
  for (let i = 0; i + 2 < line.length; i += 2) {
    const s = line[i];
    const reply = line[i + 1];
    const next = line[i + 2];
    if (!next.capture || next.capture === 'pawn') continue;
    const taken = next.move.from === s.move.to;
    const traded = reply.move.to === s.move.to && next.move.to === s.move.to && VALUE[reply.role] > VALUE[s.role];
    if (!taken && !traded) continue;
    const targets = realTargets(s.after, s.move.to);
    if (targets.length >= 2 && (traded ? targets.includes(reply.move.from) : targets.includes(next.move.to))) {
      return { theme: 'fourchette', at: i, targets };
    }
  }

  // Attaque à la découverte : un coup libère la ligne d'une autre pièce.
  for (let i = 0; i < line.length; i += 2) {
    const s = line[i];
    const hidden = s.role === 'king' ? undefined : s.after.ctx().checkers.without(s.move.to).first();
    if (hidden !== undefined) return { theme: 'decouverte', at: i, from: hidden, target: s.after.board.kingOf(foe)! };
    const next = line[i + 2];
    if (!next?.capture || next.capture === 'pawn') continue;
    if (next.move.from === s.move.to) {
      const u = uncovered(s, me);
      if (u) return { theme: 'decouverte', at: i, ...u };
    } else if (
      isSlider(next.role) &&
      between(next.move.from, next.move.to).has(s.move.from) &&
      s.before.board.getRole(next.move.to) === next.capture &&
      s.before.board.getColor(next.move.to) === foe
    ) {
      return { theme: 'decouverte', at: i, from: next.move.from, target: next.move.to };
    }
  }

  // Enfilade : la pièce attaquée s'écarte et découvre celle qui était derrière.
  for (let i = 2; i < line.length; i += 2) {
    const s = line[i];
    const reply = line[i - 1];
    if (!s.capture || !isSlider(s.role)) continue;
    if (!between(s.move.from, s.move.to).has(reply.move.from)) continue;
    if (reply.before.board.getColor(s.move.from) !== me) continue;
    if (reply.role === 'king' || VALUE[reply.role] >= VALUE[s.capture]) {
      return { theme: 'enfilade', at: i - 2, front: reply.move.from, behind: s.move.to };
    }
  }

  for (let i = 2; i < line.length; i += 2) {
    const s = line[i];
    if (!s.capture || s.capture === 'pawn') continue;
    const target = s.move.to;
    const setUp = line[i - 2];
    const reply = line[i - 1];
    const quiet = setUp.after;
    /** La pièce prise a-t-elle bougé juste avant (« tant qu'à être perdue, je prends quelque chose ») ? */
    const home = reply.move.to === target ? reply.move.from : target;
    const same = quiet.board.getRole(home) === s.capture;

    // Sacrifice qui attire le défenseur ailleurs.
    const wasThere = setUp.before.board.getRole(target) === s.capture && setUp.before.board.getColor(target) === foe;
    const guards = wasThere ? attackersOf(setUp.before, target, foe) : SquareSet.empty();
    if (reply.move.to === setUp.move.to && guards.has(reply.move.from)) {
      return { theme: 'defenseur', at: i - 2, how: 'attire', guard: reply.move.from, target };
    }

    // Pièce clouée qui prend la pièce qui la cloue, puis est reprise.
    if (home !== target && reply.move.to === setUp.move.to) {
      const pin = pinsOn(quiet, home, me).find((p) => p.from === setUp.move.to);
      if (pin) return { theme: 'clouage', at: i - 2, pinned: home, ...pin };
    }

    // Pièce piégée : attaquée, sans case de repli.
    if (same && quiet.ctx().checkers.isEmpty() && (bestCapture(quiet, home, me)?.gain ?? 0) >= 2 && !canEscape(quiet, home)) {
      const [pin] = pinsOn(quiet, home, me);
      return pin ? { theme: 'clouage', at: i - 2, pinned: home, ...pin } : { theme: 'piege', at: i - 2, square: home };
    }
    if (home === target && same && pinners(s.before, target, me).nonEmpty()) {
      const [pin] = pinsOn(quiet, target, me);
      if (pin) return { theme: 'clouage', at: i - 2, pinned: target, ...pin };
    }

    // Défenseur capturé, chassé ou intercepté.
    for (const d of guards) {
      const how = setUp.capture && setUp.move.to === d ? 'pris' : reply.move.from === d ? 'chasse' : between(d, target).has(setUp.move.to) ? 'coupe' : null;
      if (how) return { theme: 'defenseur', at: i - 2, how, guard: d, target };
    }
  }

  // Une pièce clouée ne défend rien : on se pose ou on prend sous son nez.
  for (let i = 0; i < line.length; i += 2) {
    const s = line[i];
    const real = bestCapture(s.after, s.move.to, foe)?.gain ?? 0;
    const naive = bestCapture(s.after, s.move.to, foe, false)?.gain ?? 0;
    if (naive >= 2 && naive - real >= 2) return { theme: 'clouage', at: i, square: s.move.to };
  }
  return { theme: 'calcul' };
}

/** Attaque sur le roi : au moins deux échecs dans les quatre premiers coups de l'attaquant. */
export function isKingAttack(steps: readonly Step[]): boolean {
  return steps.filter((s, i) => i % 2 === 0 && i < 8 && s.after.isCheck()).length >= 2;
}

/** Un pion passé décide : promotion, ou au moins deux poussées à partir de la sixième rangée. */
export function isPassedPawnRun(steps: readonly Step[]): boolean {
  let pushes = 0;
  for (let i = 0; i < steps.length; i += 2) {
    const s = steps[i];
    if (s.role !== 'pawn') continue;
    if (s.move.promotion) return true;
    const rank = squareRank(s.move.to);
    if ((s.before.turn === 'white' ? rank : 7 - rank) >= 5) pushes++;
  }
  return pushes >= 2;
}

/** Le coup joué provoque-t-il un échange à matériel égal ? */
export function isTrade(played: Step, reply: Step | undefined): boolean {
  if (!played.capture || played.capture === 'pawn' || !reply || reply.move.to !== played.move.to) return false;
  return Math.abs(VALUE[played.capture] - VALUE[played.role]) <= 1;
}

/** Pourquoi la pièce prise par `capture` était en prise après le coup `played`. */
export function hangCause(played: Step, capture: NormalMove, worth = 2): HangCause {
  const target = capture.to;
  const { from, to } = played.move;
  if (target === to) return played.capture ? 'echange' : 'posee';
  const foe = opposite(played.before.turn);
  const already = bestCapture(played.before, target, foe);
  if (already && already.gain >= worth) return 'oubliee';
  const mover = played.before.board.get(from)!;
  if (attacks(mover, from, played.before.board.occupied).has(target)) return 'defenseurParti';
  if (between(capture.from, target).has(from)) return 'ligneOuverte';
  return 'defenseurParti';
}
