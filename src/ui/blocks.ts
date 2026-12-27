/** Ce que l'interface montre d'une séance avant de la commencer. */
import { useEffect, useMemo, useState } from 'react';
import { getState, playerRating } from '../lib/store/app';
import { fenOf, movesOf, posAt, posFromFen, sideOf, type Notation } from '../lib/chess/position';
import { dateLong, num, plural } from '../lib/format';
import { THEME_PLURAL } from '../lib/training/labels';
import type { PlanSession } from '../lib/training/plan';
import { loadPuzzles, type Puzzle } from '../lib/training/puzzles';
import { buildBlocks, citedBy, drillSide, seeded, type Block, type Exercise, type SessionContext } from '../lib/training/session';
import type { Side } from '../lib/types';
import type { Mark } from './board/marks';
import { moveText, openingSpot, openingText, playOn, spotAt, turnText, type Spot } from './train/spot';
import { useApp } from './useApp';

const NO_PUZZLES: readonly Puzzle[] = [];

/** Exercices tactiques, chargés une fois. `null` tant qu'ils ne sont pas là. */
export function usePuzzles(): readonly Puzzle[] | null {
  const [list, setList] = useState<readonly Puzzle[] | null>(null);
  useEffect(() => {
    let on = true;
    loadPuzzles().then(
      (l) => on && setList(l),
      () => on && setList(NO_PUZZLES),
    );
    return () => {
      on = false;
    };
  }, []);
  return list;
}

export function makeBlocks(session: PlanSession, puzzles: readonly Puzzle[], seed: string): Block[] {
  const s = getState();
  if (!s.profile || !s.basis) return [];
  const ctx: SessionContext = {
    profile: s.basis,
    since: s.plan?.plan.filter === s.filter ? s.plan.plan.scope?.from : undefined,
    habits: s.profile.repeated,
    games: s.games,
    analyses: s.work,
    cards: s.cards,
    skills: s.skills,
    seen: s.seen,
    puzzles,
    rating: playerRating(),
    now: Math.floor(Date.now() / 1000),
    cited: citedBy(s.plan?.plan ?? null),
    random: seeded(seed),
  };
  return buildBlocks(session, ctx).filter((b) => b.exercises.length);
}

/** Blocs d'une séance du programme : stables tant qu'on ne s'est pas entraîné entre-temps. `null` : rien à préparer. */
export function useBlocks(index: number | null, puzzles: readonly Puzzle[] | null): Block[] | null {
  const plan = useApp((s) => s.plan);
  const cards = useApp((s) => s.cards);
  const seen = useApp((s) => s.seen);
  const flags = useApp((s) => s.flags);
  return useMemo(() => {
    const session = index === null ? undefined : plan?.plan.seances[index];
    if (!plan || !session || !puzzles) return null;
    return makeBlocks(session, puzzles, `${plan.plan.id}:${index}:${Object.keys(plan.done).length}`);
    // Les cartes, le tri et les exercices déjà vus changent le contenu, pas l'analyse en cours.
  }, [plan, index, puzzles, cards, seen, flags]);
}

export function blockText(b: Block): string {
  const n = b.exercises.length;
  switch (b.type) {
    case 'revision':
      return n === 1 ? 'Une de tes erreurs à rejouer' : `${n} de tes erreurs à rejouer`;
    case 'puzzles':
      return `${plural(n, 'exercice')} : ${b.theme ? THEME_PLURAL[b.theme].toLowerCase() : 'motifs variés'}`;
    case 'gaffe':
      return `${plural(n, 'coup')} à juger : sûr ou gaffe ?`;
    case 'ouverture':
      return `${plural(n, 'position')} d’ouverture`;
    case 'finale':
      return `${plural(n, 'finale')} contre Stockfish`;
    case 'conversion':
      return n === 1 ? 'Une position gagnante à conclure' : `${n} positions gagnantes à conclure`;
    case 'partie':
      return 'Une vraie partie, avec une seule règle';
  }
}

export interface Preview extends Spot {
  side: Side;
  marks: Mark[];
  text: string;
}

const whenAgainst = (g: { t: number; opp: number }): string => `le ${dateLong(g.t)}${g.opp ? ` contre ${num(g.opp)}` : ''}`;

/** Premier exercice, tel qu'il attend le joueur. */
export function previewOf(x: Exercise, notation: Notation): Preview {
  const { games, analyses } = getState();
  switch (x.kind) {
    case 'revision': {
      const g = games.find((y) => y.id === x.gameId)!;
      const e = analyses.get(g.id)!.errs.find((y) => y.ply === x.ply)!;
      const spot = spotAt(g, x.ply);
      return {
        ...spot,
        side: g.side,
        marks: [],
        text: `${turnText(spot.fen)}. Tu as joué ${moveText(spot.fen, e.played, notation)} ${whenAgainst(g)}. Trouve mieux.`,
      };
    }
    case 'puzzles': {
      const spot = playOn({ fen: x.puzzle.fen, last: null }, x.puzzle.moves[0]);
      const side = sideOf(posFromFen(spot.fen).turn);
      return { ...spot, side, marks: [], text: `${side === 'w' ? 'Les blancs' : 'Les noirs'} jouent et gagnent.` };
    }
    case 'gaffe': {
      const g = games.find((y) => y.id === x.gameId)!;
      const spot = spotAt(g, x.ply);
      const uci = movesOf(g.moves)[x.ply];
      return {
        ...spot,
        side: g.side,
        marks: [{ kind: 'arrow', uci, tone: 'ink' }],
        text: `Tu envisages ${moveText(spot.fen, uci, notation)}. Sûr ou gaffe ?`,
      };
    }
    case 'ouverture': {
      const m = x.mistake;
      const spot = openingSpot(m);
      return {
        ...spot,
        side: m.side,
        marks: [],
        text: `${openingText(m, notation)}, tu as joué ${m.n} fois ${moveText(spot.fen, m.played, notation)}. Trouve mieux.`,
      };
    }
    case 'finale':
      return { fen: x.drill.fen, last: null, side: drillSide(x.drill, posFromFen(x.drill.fen)), marks: [], text: `${x.drill.titre}, contre Stockfish.` };
    case 'conversion': {
      const g = games.find((y) => y.id === x.gameId)!;
      return { ...spotAt(g, x.ply), side: g.side, marks: [], text: `Position gagnante ${whenAgainst(g)}. Tu n’as pas gagné : reprends-la.` };
    }
    case 'partie':
      return { fen: fenOf(posAt('', 0)), last: null, side: 'w', marks: [], text: 'Une vraie partie sur chess.com, avec une seule règle à tenir.' };
  }
}
