/** Lecture des parties : API publique de chess.com (JSON) et fichiers PGN. */
import { Chess } from 'chessops/chess';
import { parsePgn, type Game as PgnGame, type PgnNodeData } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import type { EndKind, Game, Side, TimeClass } from '../types';
import { uciOf } from '../chess/position';
import { openingSlug, slugFromName } from './openings';

export interface ApiPlayer {
  rating: number;
  result: string;
  username: string;
}

/** Une partie telle que renvoyée par /pub/player/{pseudo}/games/{AAAA}/{MM}. */
export interface ApiGame {
  url: string;
  uuid?: string;
  pgn?: string;
  time_control: string;
  end_time: number;
  rated: boolean;
  time_class: string;
  rules: string;
  initial_setup?: string;
  white: ApiPlayer;
  black: ApiPlayer;
  eco?: string;
  accuracies?: { white: number; black: number };
}

const END_BY_CODE: Record<string, EndKind> = {
  checkmated: 'mat',
  resigned: 'abandon',
  timeout: 'temps',
  abandoned: 'quitte',
  agreed: 'accord',
  repetition: 'repetition',
  stalemate: 'pat',
  insufficient: 'materiel',
  timevsinsufficient: 'materiel',
  '50move': 'cinquante',
};

const DRAW_CODES = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', 'timevsinsufficient', '50move']);

/** Cadence → secondes de départ et incrément. "1/86400" (correspondance) donne 0. */
export function parseTimeControl(tc: string): { base: number; inc: number } {
  if (!tc || tc.includes('/') || tc === '-') return { base: 0, inc: 0 };
  const [base, inc] = tc.split('+').map(Number);
  return { base: base || 0, inc: inc || 0 };
}

/** Classement de chess.com : durée estimée = base + 40 × incrément. */
export function timeClassOf(tc: string): TimeClass {
  const { base, inc } = parseTimeControl(tc);
  if (!base && !inc) return 'daily';
  const total = base + 40 * inc;
  return total < 180 ? 'bullet' : total < 600 ? 'blitz' : 'rapid';
}

const CLOCK = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/;

/** Coups, et pendules si la partie en a une : par correspondance, chess.com note le temps passé, pas le temps restant. */
function readMoves(pgn: PgnGame<PgnNodeData>, timed: boolean): { moves: string; clk: number[] | null } | null {
  const pos = Chess.default();
  const moves: string[] = [];
  const clk: number[] = [];
  let clocks = timed;
  for (const node of pgn.moves.mainline()) {
    const move = parseSan(pos, node.san);
    if (!move) return null;
    moves.push(uciOf(pos, move));
    pos.play(move);
    const m = clocks ? CLOCK.exec((node.comments ?? []).join(' ')) : null;
    if (m) clk.push(Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 10));
    else clocks = false;
  }
  return { moves: moves.join(' '), clk: clocks && clk.length ? clk : null };
}

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;

/** chess.com désigne une partie par un numéro et par un uuid. L'API donne les deux, le PGN du mois l'uuid, un export du site le numéro. */
function idFrom(link: string | null | undefined, fallback: string): string {
  const uuid = link && UUID.exec(link);
  if (uuid) return uuid[0].toLowerCase();
  const m = link && /\/game\/(live|daily)\/(\d+)/.exec(link);
  if (m) return (m[1] === 'live' ? 'l' : 'd') + m[2];
  let h = 5381;
  for (let i = 0; i < fallback.length; i++) h = ((h * 33) ^ fallback.charCodeAt(i)) >>> 0;
  return 'p' + h.toString(36);
}

/** « uuid », « l » (numéro, en direct), « d » (numéro, par correspondance) ou « p » (empreinte des coups). */
const idKind = (id: string): string => (id.length === 36 ? 'uuid' : id[0]);

/**
 * Parties de `list` absentes de `known`. Une partie venue d'une autre source peut porter un autre genre
 * d'identifiant : même adversaire, mêmes coups, même jour, c'est la même.
 */
export function newGames(known: readonly Game[], list: readonly Game[]): Game[] {
  const ids = new Set<string>();
  const byMoves = new Map<string, Game[]>();
  const note = (g: Game): void => {
    ids.add(g.id);
    const same = byMoves.get(g.moves);
    if (same) same.push(g);
    else byMoves.set(g.moves, [g]);
  };
  const twin = (g: Game) => (o: Game): boolean =>
    idKind(o.id) !== idKind(g.id) &&
    o.side === g.side &&
    o.oppName.toLowerCase() === g.oppName.toLowerCase() &&
    Math.abs(o.t - g.t) < 86400;
  known.forEach(note);
  const fresh: Game[] = [];
  for (const g of list) {
    if (ids.has(g.id) || byMoves.get(g.moves)?.some(twin(g))) continue;
    note(g);
    fresh.push(g);
  }
  return fresh;
}

/** Convertit une partie de l'API. Renvoie null pour les variantes et les parties sans coups. */
export function fromApi(g: ApiGame, username: string): Game | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  const pgn = parsePgn(g.pgn)[0];
  if (!pgn || pgn.headers.has('SetUp') || pgn.headers.has('FEN')) return null;
  const { base, inc } = parseTimeControl(g.time_control);
  const read = readMoves(pgn, base > 0);
  if (!read || !read.moves) return null;
  const side: Side = g.white.username.toLowerCase() === username.toLowerCase() ? 'w' : 'b';
  const me = side === 'w' ? g.white : g.black;
  const opp = side === 'w' ? g.black : g.white;
  const score = me.result === 'win' ? 1 : DRAW_CODES.has(me.result) ? 0.5 : 0;
  const code = score === 1 ? opp.result : me.result;
  const cls = (['bullet', 'blitz', 'rapid', 'daily'] as const).find((c) => c === g.time_class) ?? timeClassOf(g.time_control);
  const acc = g.accuracies;
  const t0 = stamp(pgn.headers.get('UTCDate'), pgn.headers.get('UTCTime'));
  return {
    id: idFrom(g.uuid ?? g.url, g.pgn),
    url: g.url ?? null,
    t: g.end_time,
    ...(t0 && { t0 }),
    tc: g.time_control,
    base,
    inc,
    cls,
    rated: g.rated,
    side,
    me: me.rating,
    opp: opp.rating,
    oppName: opp.username,
    score,
    end: END_BY_CODE[code] ?? 'autre',
    eco: pgn.headers.get('ECO') ?? null,
    opening: openingSlug(g.eco ?? pgn.headers.get('ECOUrl')),
    moves: read.moves,
    clk: read.clk,
    acc: acc ? (side === 'w' ? [acc.white, acc.black] : [acc.black, acc.white]) : null,
  };
}

function endFromText(text: string): EndKind {
  const t = text.toLowerCase();
  if (t.includes('checkmate')) return 'mat';
  if (t.includes('resign')) return 'abandon';
  if (t.includes('insufficient')) return 'materiel';
  if (t.includes('on time') || t.includes('time forfeit')) return 'temps';
  if (t.includes('abandon')) return 'quitte';
  if (t.includes('stalemate')) return 'pat';
  if (t.includes('repetition')) return 'repetition';
  if (t.includes('agree')) return 'accord';
  if (t.includes('50')) return 'cinquante';
  return 'autre';
}

const stamp = (date: string | undefined, time: string | undefined): number => {
  const d = date?.replace(/\./g, '-');
  const ms = d && !d.includes('?') ? Date.parse(`${d}T${time ?? '00:00:00'}Z`) : NaN;
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
};

export interface PgnImport {
  games: Game[];
  /** Pseudo reconnu (utile quand il n'a pas été donné). */
  username: string | null;
  /** Parties ignorées : variantes, positions de départ particulières, joueur absent. */
  skipped: number;
}

/** Pseudo présent dans le plus de parties. */
function mostFrequent(all: PgnGame<PgnNodeData>[]): string | null {
  const count = new Map<string, { name: string; n: number }>();
  for (const g of all) {
    for (const h of ['White', 'Black']) {
      const name = g.headers.get(h);
      if (!name || name === '?') continue;
      const c = count.get(name.toLowerCase()) ?? { name, n: 0 };
      c.n++;
      count.set(name.toLowerCase(), c);
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n)[0]?.name ?? null;
}

/** Lit un fichier PGN (export chess.com ou Lichess). */
export function fromPgn(text: string, username?: string | null): PgnImport {
  const all = parsePgn(text);
  const user = username || mostFrequent(all);
  const games: Game[] = [];
  let skipped = 0;
  for (const g of all) {
    const h = g.headers;
    const white = h.get('White') ?? '';
    const black = h.get('Black') ?? '';
    const variant = (h.get('Variant') ?? 'Standard').toLowerCase();
    const side: Side | null =
      user && white.toLowerCase() === user.toLowerCase() ? 'w' : user && black.toLowerCase() === user.toLowerCase() ? 'b' : null;
    const result = h.get('Result');
    if (!side || !result || result === '*' || h.has('FEN') || (variant !== 'standard' && variant !== 'chess')) {
      skipped++;
      continue;
    }
    const tc = h.get('TimeControl') ?? '-';
    const { base, inc } = parseTimeControl(tc);
    const read = readMoves(g, base > 0);
    if (!read?.moves) {
      skipped++;
      continue;
    }
    const site = h.get('Site') ?? '';
    const url = h.get('Link') ?? (site.startsWith('http') ? site : null);
    const score = result === '1/2-1/2' ? 0.5 : (result === '1-0') === (side === 'w') ? 1 : 0;
    const termination = h.get('Termination') ?? '';
    let end = endFromText(termination);
    if (end === 'autre') {
      // Lichess n'écrit que « Normal » : le dernier coup tranche.
      const mated = [...g.moves.mainline()].at(-1)?.san.endsWith('#');
      end = mated ? 'mat' : score === 0.5 ? 'accord' : 'abandon';
    }
    const t0 = stamp(h.get('UTCDate'), h.get('UTCTime'));
    const t = stamp(h.get('EndDate'), h.get('EndTime')) || t0 || stamp(h.get('Date'), h.get('StartTime'));
    const name = h.get('Opening');
    games.push({
      id: idFrom(url, `${white}|${black}|${t}|${read.moves}`),
      url,
      t,
      ...(t0 && { t0 }),
      tc,
      base,
      inc,
      cls: timeClassOf(tc),
      rated: !/casual|unrated/i.test(h.get('Event') ?? ''),
      side,
      me: Number(h.get(side === 'w' ? 'WhiteElo' : 'BlackElo')) || 0,
      opp: Number(h.get(side === 'w' ? 'BlackElo' : 'WhiteElo')) || 0,
      oppName: side === 'w' ? black : white,
      score,
      end,
      eco: h.get('ECO') ?? null,
      opening: openingSlug(h.get('ECOUrl')) ?? (name && name !== '?' ? slugFromName(name) : null),
      moves: read.moves,
      clk: read.clk,
      acc: null,
    });
  }
  return { games, username: user, skipped };
}

/** Secondes dépensées par le joueur au trait sur le demi-coup `ply`. */
export function timeSpent(g: Game, ply: number): number | null {
  if (!g.clk || ply >= g.clk.length || !g.base) return null;
  const before = ply >= 2 ? g.clk[ply - 2] : g.base * 10;
  return Math.max(0, (before + g.inc * 10 - g.clk[ply]) / 10);
}

/** Secondes restantes au joueur après le demi-coup `ply`. */
export const timeLeft = (g: Game, ply: number): number | null =>
  g.clk && ply < g.clk.length ? g.clk[ply] / 10 : null;
