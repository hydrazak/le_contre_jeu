/** API publique de chess.com : lecture seule, sans clé. Une requête à la fois, comme demandé par chess.com. */
import type { Game, TimeClass } from '../types';
import { fromApi, type ApiGame } from './parse';

const ROOT = 'https://api.chess.com/pub/player/';

export type ChesscomErrorKind = 'introuvable' | 'reseau' | 'limite' | 'serveur';

export class ChesscomError extends Error {
  constructor(
    readonly kind: ChesscomErrorKind,
    message: string,
  ) {
    super(message);
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    });
  });

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let last: ChesscomError | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(800 * 2 ** (attempt - 1), signal);
    let res: Response;
    try {
      res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    } catch (e) {
      if (signal?.aborted) throw e;
      last = new ChesscomError('reseau', 'chess.com ne répond pas. Vérifie ta connexion. Si ça dure, importe tes fichiers PGN.');
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404 || res.status === 410) {
      throw new ChesscomError('introuvable', 'Ce pseudo n’existe pas sur chess.com.');
    }
    last =
      res.status === 429
        ? new ChesscomError('limite', 'chess.com demande de ralentir. Réessaie dans une minute.')
        : new ChesscomError('serveur', `chess.com a répondu par une erreur (${res.status}).`);
  }
  throw last!;
}

export interface Player {
  username: string;
  joined: number | null;
}

export async function fetchPlayer(username: string, signal?: AbortSignal): Promise<Player> {
  const p = await getJson<{ username: string; url?: string; joined?: number }>(
    ROOT + encodeURIComponent(username.trim().toLowerCase()),
    signal,
  );
  // L'URL du profil garde les majuscules choisies par le joueur.
  const shown = p.url?.split('/').pop();
  return { username: shown && shown.toLowerCase() === p.username.toLowerCase() ? shown : p.username, joined: p.joined ?? null };
}

export type Bests = Partial<Record<TimeClass, { rating: number; date: number }>>;

/** Meilleurs classements officiels, par cadence. */
export async function fetchBests(username: string, signal?: AbortSignal): Promise<Bests> {
  type Block = { best?: { rating: number; date: number } };
  const s = await getJson<Record<string, Block | undefined>>(`${ROOT}${encodeURIComponent(username.toLowerCase())}/stats`, signal);
  const out: Bests = {};
  for (const cls of ['bullet', 'blitz', 'rapid', 'daily'] as const) {
    const best = s[`chess_${cls}`]?.best;
    if (best) out[cls] = { rating: best.rating, date: best.date };
  }
  return out;
}

export interface SyncProgress {
  done: number;
  total: number;
  games: number;
}

export interface SyncResult {
  state: SyncState;
  /** Mois que chess.com n'a pas pu donner cette fois-ci. */
  missed: string[];
}

/** Mois déjà complets : inutile de les redemander (un mois passé ne change plus). */
export interface SyncState {
  /** "AAAA/MM" → date du dernier passage, secondes UNIX. */
  months: Record<string, number>;
}

const monthOf = (url: string): string => url.split('/').slice(-2).join('/');

/** Fin du mois "AAAA/MM", en secondes UNIX. */
const monthEnd = (month: string): number => {
  const [y, m] = month.split('/').map(Number);
  return Date.UTC(y, m, 1) / 1000;
};

/**
 * Importe les parties manquantes, du mois le plus récent au plus ancien.
 * `onMonth` reçoit chaque mois dès qu'il est lu : une coupure ne perd rien. Un mois que chess.com ne donne
 * pas est sauté et redemandé la fois suivante ; deux pannes de suite, ou une demande de ralentir, arrêtent tout.
 */
export async function syncGames(
  username: string,
  state: SyncState,
  onMonth: (games: Game[], state: SyncState, progress: SyncProgress) => Promise<void> | void,
  signal?: AbortSignal,
): Promise<SyncResult> {
  const base = `${ROOT}${encodeURIComponent(username.toLowerCase())}/games`;
  const { archives } = await getJson<{ archives: string[] }>(`${base}/archives`, signal);
  const wanted = archives
    .map(monthOf)
    .sort()
    .reverse()
    // Deux jours de marge : une partie finie à minuit peut apparaître un peu plus tard.
    .filter((m) => !(state.months[m] > monthEnd(m) + 2 * 86400));
  let current = state;
  let games = 0;
  let failures = 0;
  const missed: string[] = [];
  for (let i = 0; i < wanted.length; i++) {
    const month = wanted[i];
    let parsed: Game[] = [];
    try {
      const res = await getJson<{ games: ApiGame[] }>(`${base}/${month}`, signal);
      parsed = res.games.map((g) => fromApi(g, username)).filter((g): g is Game => g !== null);
      current = { months: { ...current.months, [month]: Math.floor(Date.now() / 1000) } };
      failures = 0;
    } catch (e) {
      if (!(e instanceof ChesscomError) || e.kind === 'limite') throw e;
      if (e.kind !== 'introuvable' && ++failures >= 2) throw e;
      missed.push(month);
    }
    games += parsed.length;
    await onMonth(parsed, current, { done: i + 1, total: wanted.length, games });
  }
  return { state: current, missed };
}

/** Liens directs vers les fichiers PGN mensuels, pour un import manuel. */
export const monthPgnUrl = (username: string, month: string): string =>
  `${ROOT}${encodeURIComponent(username.toLowerCase())}/games/${month}/pgn`;
