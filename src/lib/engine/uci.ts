/** Dialogue UCI avec Stockfish. Indépendant du support : Worker dans le navigateur, processus dans Node. */
import { mateScore } from '../chess/score';

export interface Transport {
  send(command: string): void;
  onLine(callback: (line: string) => void): void;
  /** Le moteur s'est arrêté tout seul (mémoire, fichier absent…). */
  onFail?(callback: (reason: string) => void): void;
  close(): void;
}

export interface Line {
  /** Point de vue du camp au trait ; mats encodés (voir score.ts). */
  score: number;
  depth: number;
  moves: string[];
}

export interface SearchOptions {
  nodes?: number;
  /** Durée maximale en millisecondes. */
  movetime?: number;
  multipv?: number;
  /** Restreint la recherche à ces coups. */
  only?: string[];
}

/** Où chercher : partie jouée depuis le départ (répétitions comprises) ou position isolée. */
export type Where = { moves: readonly string[] } | { fen: string; moves?: readonly string[] };

const INFO = /\bdepth (\d+)\b.*?\bscore (cp|mate) (-?\d+)(?: (lowerbound|upperbound))?/;
const MULTI = /\bmultipv (\d+)\b/;

export class Engine {
  private listeners: ((line: string) => void)[] = [];
  private rejects = new Set<(e: Error) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private multipv = 1;
  private closed = false;
  private elo: number | null = null;
  readonly ready: Promise<void>;

  constructor(
    private readonly transport: Transport,
    private readonly hashMb = 32,
  ) {
    transport.onLine((line) => {
      for (const l of [...this.listeners]) l(line);
    });
    transport.onFail?.((reason) => this.fail(reason));
    this.ready = this.boot();
    // L'échec du démarrage est signalé à la première recherche, pas en erreur globale.
    this.ready.catch(() => undefined);
  }

  /** Abandonne tout ce qui attend une réponse. */
  private fail(reason: string): void {
    this.closed = true;
    const waiting = [...this.rejects];
    this.rejects.clear();
    this.listeners = [];
    for (const reject of waiting) reject(new Error(reason));
  }

  private until(command: string, done: (line: string) => boolean, onLine?: (line: string) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const listener = (line: string) => {
        onLine?.(line);
        if (!done(line)) return;
        this.listeners = this.listeners.filter((l) => l !== listener);
        this.rejects.delete(reject);
        resolve();
      };
      this.listeners.push(listener);
      this.rejects.add(reject);
      this.transport.send(command);
    });
  }

  private async boot(): Promise<void> {
    await this.until('uci', (l) => l.startsWith('uciok'));
    this.transport.send(`setoption name Hash value ${this.hashMb}`);
    await this.until('isready', (l) => l.startsWith('readyok'));
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      await this.ready;
      if (this.closed) throw new Error('moteur arrêté');
      return job();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  newGame(): Promise<void> {
    return this.enqueue(async () => {
      this.transport.send('ucinewgame');
      await this.until('isready', (l) => l.startsWith('readyok'));
    });
  }

  /** Bride la force du moteur (Elo approximatif), ou la libère avec null. */
  setStrength(elo: number | null): Promise<void> {
    return this.enqueue(async () => {
      if (this.elo === elo) return;
      this.elo = elo;
      this.transport.send(`setoption name UCI_LimitStrength value ${elo !== null}`);
      if (elo !== null) this.transport.send(`setoption name UCI_Elo value ${elo}`);
    });
  }

  /** Meilleures lignes, la première étant la meilleure. Vide si la partie est finie. */
  search(where: Where, options: SearchOptions): Promise<Line[]> {
    return this.enqueue(() => this.run(where, options).then((r) => r.lines));
  }

  /** Coup choisi par le moteur (utile quand sa force est bridée : il ne joue pas toujours sa première ligne). */
  play(where: Where, options: SearchOptions): Promise<string | null> {
    return this.enqueue(() => this.run(where, options).then((r) => r.best));
  }

  private async run(where: Where, options: SearchOptions): Promise<{ lines: Line[]; best: string | null }> {
    const multipv = options.multipv ?? 1;
    if (multipv !== this.multipv) {
      this.transport.send(`setoption name MultiPV value ${multipv}`);
      this.multipv = multipv;
    }
    const root = 'fen' in where ? `fen ${where.fen}` : 'startpos';
    this.transport.send(`position ${root}${where.moves?.length ? ` moves ${where.moves.join(' ')}` : ''}`);
    const go = ['go'];
    if (options.nodes) go.push(`nodes ${options.nodes}`);
    if (options.movetime) go.push(`movetime ${options.movetime}`);
    if (options.only?.length) go.push(`searchmoves ${options.only.join(' ')}`);
    const lines = new Map<number, Line>();
    let best: string | null = null;
    await this.until(
      go.join(' '),
      (l) => l.startsWith('bestmove'),
      (l) => {
        if (l.startsWith('bestmove')) {
          const m = l.split(' ')[1];
          best = m && m !== '(none)' ? m : null;
          return;
        }
        if (!l.startsWith('info') || !l.includes(' pv ')) return;
        const m = INFO.exec(l);
        if (!m || m[4]) return;
        const n = Number(m[3]);
        lines.set(Number(MULTI.exec(l)?.[1] ?? 1), {
          depth: Number(m[1]),
          score: m[2] === 'mate' ? mateScore(n) : n,
          moves: l.slice(l.indexOf(' pv ') + 4).trim().split(/\s+/),
        });
      },
    );
    const sorted = [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
    return { lines: sorted, best };
  }

  /** Interrompt la recherche en cours (elle se termine avec ce qu'elle a trouvé). */
  stop(): void {
    this.transport.send('stop');
  }

  close(): void {
    this.fail('moteur arrêté');
    this.transport.close();
  }

  get dead(): boolean {
    return this.closed;
  }
}
