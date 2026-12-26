/** Erreurs d'inattention : les mettre de côté, et accéder au tri. */
import { sortErrors } from '../lib/store/app';
import { clockText, plural, spentText } from '../lib/format';
import { filterGames } from '../lib/stats/profile';
import { toSort } from '../lib/training/flags';
import { refId } from '../lib/training/plan';
import type { ErrorRec, Game } from '../lib/types';
import { IconNext } from './Icons';
import { Button, Note } from './kit';
import { open } from './nav';
import { useApp } from './useApp';

/** Une séance de tri porte sur les dernières parties, tant qu'on s'en souvient. */
export const BATCH = 5;

/** Bouton sous une erreur. Une erreur reprise reste « à travailler » : le tri ne la proposera plus. */
export function SlipButton({ gameId, ply }: { gameId: string; ply: number }) {
  const id = refId({ gameId, ply });
  const aside = useApp((s) => s.flags[id]?.i === 1);
  if (!aside) {
    return (
      <Button kind="plain" onClick={() => sortErrors({ [id]: 1 })}>
        C’était de l’inattention
      </Button>
    );
  }
  return (
    <Note>
      Inattention : mise de côté. Elle ne compte plus dans ton bilan ni dans tes exercices.{' '}
      <button type="button" className="inline-btn" onClick={() => sortErrors({ [id]: 0 })}>
        La remettre
      </button>
    </Note>
  );
}

/** « Joué en 3 s, avec 7:12 à la pendule. » : de quoi se rappeler, sans rien suggérer. */
export function timeText(e: ErrorRec): string | null {
  if (e.spent === null) return null;
  const left = e.left === null ? '' : `, avec ${clockText(e.left)} à la pendule`;
  return `${e.spent < 10 ? `Joué en ${spentText(e.spent)}` : `Tu y as réfléchi ${spentText(e.spent)}`}${left}.`;
}

export function useToSort(): readonly { g: Game; e: ErrorRec }[] {
  const games = useApp((s) => s.games);
  const filter = useApp((s) => s.filter);
  const analyses = useApp((s) => s.analyses);
  const flags = useApp((s) => s.flags);
  const level = useApp((s) => s.profile?.level ?? 'avance');
  return toSort(filterGames(games, filter), analyses, flags, level, BATCH);
}

/** Ligne de liste qui ouvre le tri. */
export function SortRow() {
  const n = useToSort().length;
  return (
    <button type="button" onClick={() => open({ view: 'tri' })}>
      <span>
        Trier mes erreurs
        <small>{n ? `${plural(n, 'erreur')} récentes : inattention, ou à travailler ?` : 'Tout est trié'}</small>
      </span>
      <IconNext />
    </button>
  );
}
