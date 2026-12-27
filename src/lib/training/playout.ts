/** Jouer une position jusqu'au bout contre Stockfish, avec un verdict dès que l'issue est claire. */
import { Chess } from 'chessops/chess';
import type { Engine, Line } from '../engine/uci';
import type { Side } from '../types';
import { colorOf, epdOf, fenOf, legalMove, posFromFen, sideOf } from '../chess/position';
import { mateIn, winPct } from '../chess/score';
import type { Goal, Until } from './drills';

export interface PlayoutSetup {
  fen: string;
  side: Side;
  goal: Goal;
  /** Force de l'adversaire (Elo), ou null pour la pleine force de Stockfish. */
  elo: number | null;
  until: Until;
}

export type Outcome =
  | { state: 'encours' }
  | { state: 'reussi'; reason: string }
  /** `at` : nombre de demi-coups joués avant l'erreur décisive, pour reprendre à cet endroit. */
  | { state: 'rate'; reason: string; at: number; best: string | null };

const otherColor = (c: 'white' | 'black') => (c === 'white' ? 'black' : 'white');
const EVAL = { nodes: 120_000, movetime: 1500 };
const HOLD_MOVES = 15;

/** Stockfish ne sait pas se brider plus bas. */
export const ENGINE_MIN = 1320;
const CLIP = 1500;

/**
 * Sous ce plancher, on tire au sort parmi ses dix premiers coups : plus le classement visé est bas, plus un mauvais coup
 * a de chances de sortir. Réglé sur 849 coups d'adversaires classés vers 480 : ils perdent en moyenne 7,7 points de
 * chances de gain par coup, le moteur ainsi affaibli environ 7.
 */
export function weakPick(lines: readonly Line[], elo: number, random: () => number): string {
  const clip = (s: number): number => Math.max(-CLIP, Math.min(CLIP, s));
  const spread = 60 + (ENGINE_MIN - elo) * 0.35;
  const weights = lines.map((l) => Math.exp((clip(l.score) - clip(lines[0].score)) / spread));
  let left = random() * weights.reduce((a, b) => a + b, 0);
  const i = weights.findIndex((w) => (left -= w) < 0);
  return lines[Math.max(0, i)].moves[0];
}

export class Playout {
  moves: string[] = [];
  /** Chances de gain du joueur avant chacun de ses coups. */
  private wins: { at: number; win: number; best: string | null }[] = [];
  private strong = 0;

  constructor(
    readonly setup: PlayoutSetup,
    private readonly engine: Engine,
    private readonly random: () => number = Math.random,
  ) {}

  /** Reprend une partie laissée en cours. Si la position de départ a changé entre-temps, on repart de zéro. */
  resume(moves: readonly string[]): void {
    const pos = posFromFen(this.setup.fen);
    for (const uci of moves) {
      const move = legalMove(pos, uci);
      if (!move) return;
      pos.play(move);
    }
    this.moves = [...moves];
  }

  position(n = this.moves.length): Chess {
    const pos = posFromFen(this.setup.fen);
    for (const uci of this.moves.slice(0, n)) pos.play(legalMove(pos, uci)!);
    return pos;
  }

  myTurn(): boolean {
    return sideOf(this.position().turn) === this.setup.side;
  }

  /** Note la position avant le coup du joueur : sert à repérer son erreur. */
  async ready(): Promise<void> {
    if (!this.myTurn() || this.wins.some((w) => w.at === this.moves.length)) return;
    await this.engine.setStrength(null);
    const [line] = await this.engine.search({ fen: this.setup.fen, moves: this.moves }, EVAL);
    if (line) this.wins.push({ at: this.moves.length, win: winPct(line.score), best: line.moves[0] });
  }

  private repeated(): boolean {
    const count = new Map<string, number>();
    const pos = posFromFen(this.setup.fen);
    const see = () => {
      const k = epdOf(pos);
      count.set(k, (count.get(k) ?? 0) + 1);
      return count.get(k)! >= 3;
    };
    let hit = see();
    for (const uci of this.moves) {
      pos.play(legalMove(pos, uci)!);
      hit = see();
    }
    return hit;
  }

  /** Issue forcée par les règles, ou null. */
  private ruled(): Outcome | null {
    const pos = this.position();
    const { side, goal } = this.setup;
    const fail = (reason: string): Outcome => ({ state: 'rate', reason, ...this.slip() });
    if (pos.isCheckmate()) {
      return pos.turn === colorOf(side) ? fail('Mat contre toi.') : { state: 'reussi', reason: 'Échec et mat.' };
    }
    const draw = pos.isStalemate()
      ? 'Pat : partie nulle.'
      : pos.isInsufficientMaterial()
        ? 'Plus assez de pièces pour mater : partie nulle.'
        : this.repeated()
          ? 'Trois fois la même position : partie nulle.'
          : pos.halfmoves >= 100
            ? 'Cinquante coups sans prise ni pion : partie nulle.'
            : null;
    if (!draw) return null;
    return goal === 'annuler' ? { state: 'reussi', reason: draw } : fail(draw);
  }

  /** Coup du joueur qui a le plus coûté jusqu'ici. */
  private slip(): { at: number; best: string | null } {
    let worst = { at: Math.max(0, this.moves.length - 2), best: null as string | null, loss: -1 };
    for (let i = 0; i + 1 < this.wins.length; i++) {
      const loss = this.wins[i].win - this.wins[i + 1].win;
      if (loss > worst.loss) worst = { at: this.wins[i].at, best: this.wins[i].best, loss };
    }
    return { at: worst.at, best: worst.best };
  }

  /** Joue le coup du joueur. */
  play(uci: string): Outcome {
    if (!legalMove(this.position(), uci)) throw new Error(`coup illégal ${uci}`);
    this.moves.push(uci);
    return this.ruled() ?? { state: 'encours' };
  }

  private async choose(): Promise<string | null> {
    const { fen, elo } = this.setup;
    if (elo === null || elo >= ENGINE_MIN) {
      await this.engine.setStrength(elo);
      return this.engine.play({ fen, moves: this.moves }, { movetime: 400 });
    }
    await this.engine.setStrength(null);
    const lines = await this.engine.search({ fen, moves: this.moves }, { nodes: 30_000, movetime: 800, multipv: 10 });
    return lines.length ? weakPick(lines, elo, this.random) : null;
  }

  /** Réponse de Stockfish, puis verdict. */
  async reply(): Promise<{ uci: string | null; outcome: Outcome }> {
    const { side, goal, until } = this.setup;
    const uci = await this.choose();
    if (!uci) return { uci: null, outcome: this.ruled() ?? { state: 'encours' } };
    this.moves.push(uci);
    const ruled = this.ruled();
    if (ruled) return { uci, outcome: ruled };

    await this.ready();
    const last = this.wins[this.wins.length - 1];
    const mine = this.moves.filter((_, i) => this.moverAt(i) === side).length;
    const failed = (reason: string): Outcome => ({ state: 'rate', reason, ...this.slip() });
    if (goal === 'gagner') {
      // Deux lectures de suite sous 65 % : l'avantage est vraiment parti, ce n'est pas un doute du moteur.
      const low = this.wins.slice(-2);
      if (last.win < 45 || (low.length === 2 && low.every((w) => w.win < 65))) return { uci, outcome: failed('L’avantage est parti.') };
      if (until === 'promotion' && this.promoted() && last.win > 90) {
        return { uci, outcome: { state: 'reussi', reason: 'Le pion est promu et tient : c’est gagné.' } };
      }
      if (until === 'seul' && this.alone() && last.win > 90) {
        return { uci, outcome: { state: 'reussi', reason: 'Le roi adverse est seul : le reste est connu.' } };
      }
      this.strong = last.win >= 96 ? this.strong + 1 : 0;
      if (until === 'avantage' && this.strong >= 3 && mine >= 6) {
        return { uci, outcome: { state: 'reussi', reason: 'Plus rien à craindre : la position est totalement gagnée.' } };
      }
      return { uci, outcome: { state: 'encours' } };
    }
    if (last.win < 25) return { uci, outcome: failed('La position est perdue.') };
    if (mine >= HOLD_MOVES) return { uci, outcome: { state: 'reussi', reason: `Tu as tenu ${HOLD_MOVES} coups : la nulle est acquise.` } };
    return { uci, outcome: { state: 'encours' } };
  }

  private moverAt(i: number): Side {
    const first = sideOf(posFromFen(this.setup.fen).turn);
    return i % 2 === 0 ? first : first === 'w' ? 'b' : 'w';
  }

  /** Un pion du joueur est devenu dame ou tour, et la pièce est toujours là. */
  private promoted(): boolean {
    const { side } = this.setup;
    if (!this.moves.some((m, i) => m.length === 5 && this.moverAt(i) === side)) return false;
    const { board } = this.position();
    const c = colorOf(side);
    return board.pieces(c, 'queen').nonEmpty() || board.pieces(c, 'rook').nonEmpty();
  }

  /** L'adversaire n'a plus que son roi, et le joueur garde une dame ou une tour. */
  private alone(): boolean {
    const { board } = this.position();
    const mine = colorOf(this.setup.side);
    return board[otherColor(mine)].size() === 1 && board.pieces(mine, 'queen').union(board.pieces(mine, 'rook')).nonEmpty();
  }

  /** Revient au moment de l'erreur pour la rejouer. */
  rewind(at: number): void {
    this.moves = this.moves.slice(0, at);
    this.wins = this.wins.filter((w) => w.at <= at);
    this.strong = 0;
  }

  /** Meilleur coup connu dans la position actuelle, pour l'indice. */
  hint(): string | null {
    return this.wins.find((w) => w.at === this.moves.length)?.best ?? null;
  }

  fen(): string {
    return fenOf(this.position());
  }
}

/** Compare un coup au meilleur : combien de points de chances de gain coûte-t-il ? */
export async function moveCost(
  engine: Engine,
  fen: string,
  uci: string,
): Promise<{ cost: number; best: string | null; reply: string[]; score: number }> {
  const pos = posFromFen(fen);
  const after = pos.clone();
  after.play(legalMove(pos, uci)!);
  await engine.setStrength(null);
  const [best] = await engine.search({ fen }, { nodes: 200_000, movetime: 2000 });
  if (after.isCheckmate()) return { cost: 0, best: best?.moves[0] ?? null, reply: [], score: 30000 };
  if (after.isEnd()) return { cost: Math.max(0, winPct(best?.score ?? 0) - 50), best: best?.moves[0] ?? null, reply: [], score: 0 };
  const [own] = await engine.search({ fen, moves: [uci] }, { nodes: 200_000, movetime: 2000 });
  const score = own ? -own.score : 0;
  // Mater un coup plus tard reste gagnant : on ne pénalise pas un mat plus long.
  const mate = mateIn(score);
  const cost = mate !== null && mate > 0 ? 0 : Math.max(0, winPct(best?.score ?? 0) - winPct(score));
  return { cost, best: best?.moves[0] ?? null, reply: own?.moves ?? [], score };
}
