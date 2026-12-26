import { useLayoutEffect, useRef } from 'react';
import { lineToSan, localSan, numberedMoves, posFromFen, type Notation } from '../../lib/chess/position';
import { IconBack, IconNext } from '../Icons';
import type { Lines } from './useLines';

/** Sous l'échiquier : choisir la suite à montrer, puis la parcourir coup par coup. */
export function LineBar({ s, notation }: { s: Lines; notation: Notation }) {
  const row = useRef<HTMLDivElement>(null);
  const { line, lines, n, last } = s;

  // Le coup montré reste visible dans la rangée.
  useLayoutEffect(() => {
    const el = row.current;
    const now = el?.children[Math.max(0, n - 1)] as HTMLElement | undefined;
    if (el && now) el.scrollLeft = now.offsetLeft - (el.clientWidth - now.offsetWidth) / 2;
  }, [line?.id, n]);

  // Une seule suite d'un seul coup : rien à parcourir.
  if (!lines.length || (lines.length === 1 && (!line || last < 2))) return null;
  const pos = posFromFen(s.start.fen);
  return (
    <div className="suite">
      {lines.length > 1 && (
        <div className="suite-tabs" role="group" aria-label="Suite à montrer sur l’échiquier">
          {lines.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`suite-tab suite-${l.tone}${l === line ? ' on' : ''}`}
              aria-pressed={l === line}
              onClick={() => s.pick(l.id, 1)}
            >
              {l.name} <b>{localSan(lineToSan(pos, [l.moves[0]])[0], notation)}</b>
            </button>
          ))}
        </div>
      )}
      {line && (
        <div className="suite-line">
          <button type="button" className="icon-btn" aria-label="Coup précédent" disabled={n <= 0} onClick={() => s.step(-1)}>
            <IconBack />
          </button>
          <div className="suite-moves" ref={row} role="group" aria-label="Coups de la suite">
            {numberedMoves(pos, line.moves.slice(0, last), notation).map((text, i) => (
              <button
                key={i}
                type="button"
                className={i + 1 === n ? 'now' : ''}
                aria-current={i + 1 === n ? 'step' : undefined}
                onClick={() => s.pick(line.id, i + 1)}
              >
                {text}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" aria-label="Coup suivant" disabled={n >= last} onClick={() => s.step(1)}>
            <IconNext />
          </button>
        </div>
      )}
    </div>
  );
}
