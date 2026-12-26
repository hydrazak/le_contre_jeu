import { num } from '../lib/format';
import { parseRef } from '../lib/training/plan';
import { getState } from '../lib/store/app';
import type { Side } from '../lib/types';
import { Diagram } from './board/Diagram';
import { open } from './nav';
import { moveText, spotAt, type Spot } from './train/spot';
import { useApp } from './useApp';

/** Petit diagramme d'une de mes erreurs. Ouvre la partie. */
export function ErrorDiagram({ id }: { id: string }) {
  const { gameId, ply } = parseRef(id);
  const { games, analyses } = getState();
  const g = games.find((x) => x.id === gameId);
  const e = analyses.get(gameId)?.errs.find((x) => x.ply === ply);
  if (!g || !e) return null;
  return <MoveDiagram spot={spotAt(g, ply)} side={g.side} played={e.played} best={e.best} drop={e.drop} open={{ id: gameId, ply }} />;
}

/** En rouge le coup joué, en bleu le bon. */
export function MoveDiagram({
  spot,
  side,
  played: bad,
  best: good,
  drop,
  open: target,
}: {
  spot: Spot;
  side: Side;
  played: string;
  best: string;
  drop: number;
  open: { id: string; ply: number };
}) {
  const notation = useApp((s) => s.settings.notation);
  const played = moveText(spot.fen, bad, notation);
  const best = moveText(spot.fen, good, notation);
  return (
    <button type="button" className="error-diagram" onClick={() => open({ view: 'partie', ...target })}>
      <Diagram
        fen={spot.fen}
        side={side}
        marks={[
          { kind: 'arrow', uci: good, tone: 'blue' },
          { kind: 'arrow', uci: bad, tone: 'red' },
        ]}
        label={`Joué : ${played}. Meilleur : ${best}.`}
      />
      <span>
        {played} <span className="muted">au lieu de</span> {best.replace(/^\d+(\.|…)/, '')}
      </span>
      <small>{num(drop)} points perdus</small>
    </button>
  );
}
