/** Exercices tactiques (base Lichess, CC0) choisis par thème et par niveau. */
import type { Theme } from '../types';

export interface Puzzle {
  id: string;
  /** Position avant le coup de l'adversaire qui lance l'exercice. */
  fen: string;
  /** Premier coup : l'adversaire. Ensuite, un sur deux est à trouver. */
  moves: string[];
  rating: number;
  codes: string;
}

type Row = [string, string, string, number, string];

/** Lettres utilisées dans public/data/puzzles.json (voir tools/build_puzzles.py). */
export const THEME_CODES: Partial<Record<Theme, string>> = {
  pieceEnPrise: 'h',
  pion: 'h',
  fourchette: 'f',
  clouage: 'p',
  enfilade: 's',
  decouverte: 'd',
  defenseur: 'ra',
  piege: 't',
  mat: 'm',
  couloir: 'b',
  promotion: 'q',
  roi: 'k',
  calcul: 'cx',
  finale: 'PRBNQ',
};

/** Thèmes pour lesquels il existe assez d'exercices. */
export const PUZZLE_THEMES = Object.keys(THEME_CODES).filter((t) => t !== 'pion') as Theme[];

let cache: Promise<Puzzle[]> | null = null;

export function loadPuzzles(): Promise<Puzzle[]> {
  cache ??= fetch('data/puzzles.json')
    .then((r) => {
      if (!r.ok) throw new Error(`exercices introuvables (${r.status})`);
      return r.json() as Promise<Row[]>;
    })
    .then((rows) => rows.map(([id, fen, moves, rating, codes]) => ({ id, fen, moves: moves.split(' '), rating, codes })))
    .catch((e: unknown) => {
      cache = null;
      throw e;
    });
  return cache;
}

export interface Skill {
  /** Niveau estimé sur un thème, dans l'échelle des exercices Lichess. */
  r: number;
  n: number;
  ok: number;
}

/** Les exercices Lichess sont cotés plus haut que les classements chess.com. */
export const startSkill = (playerRating: number): Skill => ({
  r: Math.max(700, Math.min(2000, (playerRating || 1000) + 150)),
  n: 0,
  ok: 0,
});

export function updateSkill(s: Skill, puzzleRating: number, ok: boolean): Skill {
  const expected = 1 / (1 + 10 ** ((puzzleRating - s.r) / 400));
  // Grands pas au début, plus fins ensuite.
  const k = s.n < 10 ? 60 : s.n < 30 ? 36 : 22;
  return { r: Math.round(Math.max(500, Math.min(2800, s.r + k * ((ok ? 1 : 0) - expected)))), n: s.n + 1, ok: s.ok + (ok ? 1 : 0) };
}

/** Tire `count` exercices jamais vus, autour du niveau du joueur (réussite visée : trois sur quatre environ). */
export function pickPuzzles(
  all: readonly Puzzle[],
  theme: Theme | null,
  rating: number,
  seen: ReadonlySet<string>,
  count: number,
  random: () => number = Math.random,
): Puzzle[] {
  const codes = theme ? (THEME_CODES[theme] ?? null) : null;
  const target = rating - 150;
  const fits = (p: Puzzle) => !codes || [...codes].some((c) => p.codes.includes(c));
  for (const span of [100, 200, 350, 600, 5000]) {
    const pool = all.filter((p) => Math.abs(p.rating - target) <= span && !seen.has(p.id) && fits(p));
    if (pool.length < count && span < 5000) continue;
    const out: Puzzle[] = [];
    while (out.length < count && pool.length) out.push(...pool.splice(Math.floor(random() * pool.length), 1));
    return out.sort((a, b) => a.rating - b.rating);
  }
  return [];
}
