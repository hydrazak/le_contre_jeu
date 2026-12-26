import { useMemo, useState } from 'react';
import { worthAnalysing } from '../../lib/analysis/analyse';
import { ago, num, plural } from '../../lib/format';
import { openingFamily } from '../../lib/chesscom/openings';
import { filterGames } from '../../lib/stats/profile';
import type { Game, GameAnalysis } from '../../lib/types';
import { setGamesFilter, useGamesFilter } from '../gamesFilter';
import { IconClose } from '../Icons';
import { Button, Segmented } from '../kit';
import { open } from '../nav';
import { SortRow } from '../slips';
import { Status } from '../Status';
import { useApp } from '../useApp';
import { FilterPicker, ScreenHead } from './Head';

const STEP = 40;

export function GamesScreen() {
  const games = useApp((s) => s.games);
  const analyses = useApp((s) => s.analyses);
  const cls = useApp((s) => s.filter);
  const { result, opening } = useGamesFilter();
  const [shown, setShown] = useState(STEP);
  const list = useMemo(
    () =>
      filterGames(games, cls)
        .filter((g) => result === 'toutes' || g.score === (result === 'gagnees' ? 1 : result === 'perdues' ? 0 : 0.5))
        .filter((g) => !opening || (g.side === opening.side && openingFamily(g.opening) === opening.family))
        .reverse(),
    [games, cls, result, opening],
  );
  return (
    <main className="screen">
      <ScreenHead title="Parties" />
      <Status />
      <ul className="link-list">
        <li>
          <SortRow />
        </li>
      </ul>
      <div className="filters">
        <FilterPicker />
        <Segmented
          label="Résultat"
          options={[
            ['toutes', 'Toutes'],
            ['gagnees', 'Gagnées'],
            ['perdues', 'Perdues'],
            ['nulles', 'Nulles'],
          ]}
          value={result}
          onChange={(r) => {
            setGamesFilter({ result: r });
            setShown(STEP);
          }}
        />
        {opening && (
          <button type="button" className="chip-on" onClick={() => setGamesFilter({ opening: null })}>
            {opening.family}, {opening.side === 'w' ? 'blancs' : 'noirs'} <IconClose size={18} />
          </button>
        )}
      </div>
      <p className="games-head">
        <span>{plural(list.length, 'partie')}</span>
        {list.length > 0 && <span>Précision</span>}
      </p>
      <ul className="games">
        {list.slice(0, shown).map((g) => (
          <li key={g.id}>
            <GameRow g={g} a={analyses.get(g.id)} />
          </li>
        ))}
      </ul>
      {list.length > shown && (
        <Button kind="secondary" className="wide" onClick={() => setShown(shown + STEP)}>
          Voir {Math.min(STEP, list.length - shown)} parties de plus
        </Button>
      )}
    </main>
  );
}

export const resultText = (g: Game): string => (g.score === 1 ? '1' : g.score === 0 ? '0' : '½');
export const resultWord = (g: Game): string => (g.score === 1 ? 'Victoire' : g.score === 0 ? 'Défaite' : 'Nulle');

function GameRow({ g, a }: { g: Game; a: GameAnalysis | undefined }) {
  const gaffes = a?.counts.gaffe[0] ?? 0;
  return (
    <button type="button" className="game-row" onClick={() => open({ view: 'partie', id: g.id })}>
      <span className={`result result-${g.score === 1 ? 'win' : g.score === 0 ? 'loss' : 'draw'}`} aria-label={resultWord(g)}>
        {resultText(g)}
      </span>
      <span className="game-main">
        <span className="game-opening">{openingFamily(g.opening)}</span>
        <small>
          {g.side === 'w' ? 'Blancs' : 'Noirs'} contre {g.opp ? num(g.opp) : 'inconnu'}, {ago(g.t)}
        </small>
      </span>
      <span className="game-side">
        {a ? (
          <>
            {a.acc[0] !== null ? num(a.acc[0], 1) : '—'}
            <small className={gaffes ? 'red-text' : undefined}>{gaffes ? plural(gaffes, 'gaffe') : 'sans gaffe'}</small>
          </>
        ) : (
          <small className="muted">{worthAnalysing(g) ? 'à analyser' : 'trop courte'}</small>
        )}
      </span>
    </button>
  );
}
