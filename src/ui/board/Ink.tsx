import { memo } from 'react';
import type { Side } from '../../lib/types';
import { strokes, type Mark } from './marks';

const FILES = 'abcdefgh';

/** Calque au-dessus du plateau : coordonnées imprimées et traits de crayon. */
export const Ink = memo(function Ink({ side, marks, coords }: { side: Side; marks: readonly Mark[]; coords: boolean }) {
  if (!coords && !marks.length) return null;
  return (
    <svg className="ink" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
      {coords && (
        <g className="ink-coords">
          {Array.from({ length: 8 }, (_, i) => (
            <text key={`r${i}`} x={0.06} y={i + 0.27}>
              {side === 'w' ? 8 - i : i + 1}
            </text>
          ))}
          {Array.from({ length: 8 }, (_, i) => (
            <text key={`f${i}`} x={i + 0.94} y={7.92} textAnchor="end">
              {FILES[side === 'w' ? i : 7 - i]}
            </text>
          ))}
        </g>
      )}
      {marks.map((m) => (
        <g key={JSON.stringify(m)} className={`pencil pencil-${m.tone}`}>
          {strokes(m, side).map((d, i) => (
            <path key={i} d={d} pathLength={1} style={{ animationDelay: `${i * 0.22}s` }} />
          ))}
        </g>
      ))}
    </svg>
  );
});
