/** Analyse toutes les parties en arrière-plan, plusieurs à la fois, les plus récentes d'abord. */
import type { Engine, Line } from '../engine/uci';
import type { Game, GameAnalysis } from '../types';
import { analyseGame } from './analyse';

export interface QueueState {
  running: boolean;
  /** Parties terminées depuis le lancement, et parties restantes. */
  done: number;
  left: number;
  /** Durée restante estimée, en secondes. */
  eta: number | null;
  error: string | null;
}

interface Deps {
  makeEngine: () => Engine;
  onResult: (a: GameAnalysis) => void;
  onState: (s: QueueState) => void;
}

/** Sans aucune nouvelle du moteur pendant ce temps, on le considère mort (iOS arrête parfois un Worker sans prévenir). */
const SILENCE_MS = 40_000;
const BOOK_MAX = 4000;

/** Un appareil à quatre cœurs garde de quoi rester fluide avec deux moteurs. */
export function poolSize(cores = globalThis.navigator?.hardwareConcurrency ?? 2): number {
  return cores >= 8 ? 3 : cores >= 4 ? 2 : 1;
}

export class AnalysisQueue {
  private todo: Game[] = [];
  private active = new Map<string, Game>();
  private failed = new Map<string, number>();
  private ctl: AbortController | null = null;
  private workers = 0;
  private done = 0;
  private error: string | null = null;
  /** Durées récentes par partie, pour estimer la fin. */
  private times: number[] = [];
  private book = new Map<string, Line>();
  nodes = 25_000;
  size = poolSize();

  constructor(private readonly deps: Deps) {}

  get running(): boolean {
    return this.ctl !== null;
  }

  /** Remplace la liste à analyser (parties triées de la plus urgente à la moins urgente). */
  setGames(games: readonly Game[]): void {
    this.todo = games.filter((g) => !this.active.has(g.id) && (this.failed.get(g.id) ?? 0) < 2);
    if (this.ctl) this.spawn();
    this.emit();
  }

  start(): void {
    if (this.ctl || !this.todo.length) return;
    this.ctl = new AbortController();
    this.error = null;
    this.done = 0;
    this.spawn();
    this.emit();
  }

  pause(): void {
    this.ctl?.abort();
    this.ctl = null;
    this.emit();
  }

  private spawn(): void {
    const ctl = this.ctl!;
    while (this.workers < this.size && this.todo.length > this.workers - this.active.size) {
      this.workers++;
      void this.work(ctl).finally(() => {
        this.workers--;
        if (this.ctl === ctl && !this.workers && !this.todo.length) this.ctl = null;
        // Relancée pendant que les anciens moteurs s'arrêtaient : on complète l'équipe.
        if (this.ctl && this.ctl !== ctl) this.spawn();
        this.emit();
      });
    }
  }

  private async work(ctl: AbortController): Promise<void> {
    let engine: Engine | null = null;
    try {
      while (!ctl.signal.aborted) {
        const game = this.todo.shift();
        if (!game) return;
        this.active.set(game.id, game);
        const t0 = performance.now();
        engine ??= this.deps.makeEngine();
        try {
          const result = await this.watched(game, engine, ctl.signal);
          this.done++;
          this.times.push((performance.now() - t0) / 1000);
          if (this.times.length > 12) this.times.shift();
          this.active.delete(game.id);
          this.deps.onResult(result);
          this.emit();
        } catch (e) {
          this.active.delete(game.id);
          if (ctl.signal.aborted) {
            this.todo.unshift(game);
            return;
          }
          // Moteur planté : on en relance un ; une partie qui échoue deux fois est laissée de côté.
          engine.close();
          engine = null;
          const tries = (this.failed.get(game.id) ?? 0) + 1;
          this.failed.set(game.id, tries);
          if (tries < 2) this.todo.push(game);
          if (!this.done && this.failed.size >= 3) {
            this.error = e instanceof Error ? e.message : 'Stockfish s’est arrêté.';
            ctl.abort();
            if (this.ctl === ctl) this.ctl = null;
          }
        }
      }
    } finally {
      engine?.close();
    }
  }

  private watched(game: Game, engine: Engine, outer: AbortSignal): Promise<GameAnalysis> {
    const ctl = new AbortController();
    let last = performance.now();
    if (this.book.size > BOOK_MAX) this.book.clear();
    return new Promise((resolve, reject) => {
      const watch = setInterval(() => {
        // Une page en veille n'avance pas : ce silence-là est normal.
        if (globalThis.document?.hidden) last = performance.now();
        else if (performance.now() - last > SILENCE_MS) finish(() => reject(new Error('Stockfish ne répond plus.')));
      }, 5000);
      const stop = () => finish(() => reject(outer.reason));
      const finish = (end: () => void) => {
        clearInterval(watch);
        outer.removeEventListener('abort', stop);
        ctl.abort();
        end();
      };
      outer.addEventListener('abort', stop, { once: true });
      analyseGame(game, engine, {
        nodes: this.nodes,
        signal: ctl.signal,
        book: this.book,
        onProgress: () => (last = performance.now()),
      }).then(
        (a) => finish(() => resolve(a)),
        (e: unknown) => finish(() => reject(e)),
      );
    });
  }

  private emit(): void {
    const left = this.todo.length + this.active.size;
    const avg = this.times.length ? this.times.reduce((a, b) => a + b, 0) / this.times.length : null;
    this.deps.onState({
      running: this.ctl !== null,
      done: this.done,
      left,
      eta: avg === null ? null : (avg * left) / Math.max(1, Math.min(this.size, left)),
      error: this.error,
    });
  }
}
