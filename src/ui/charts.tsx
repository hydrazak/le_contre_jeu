/** Graphiques : courbes, barres et graphe d'évaluation. Chaque courbe a son tableau de chiffres. */
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = (): void => setWidth(Math.floor(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** Graduations rondes : 3 à 5 lignes. */
export function ticks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

export interface Point {
  t: number;
  v: number;
}

/** Une valeur par jour, la dernière : plusieurs parties le même jour ne font plus de pics sur la courbe. */
export function perDay(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  let day = '';
  for (const p of points) {
    const key = new Date(p.t * 1000).toDateString();
    if (key === day) out[out.length - 1] = p;
    else out.push(p);
    day = key;
  }
  return out;
}

export function LineChart({
  points,
  format,
  dateText,
  label,
  target,
  reference,
  height = 200,
  floor,
  ceil,
}: {
  points: readonly Point[];
  format: (v: number) => string;
  dateText: (t: number) => string;
  /** Description lue par les lecteurs d'écran. */
  label: string;
  target?: { v: number; text: string };
  reference?: { v: number; text: string };
  height?: number;
  floor?: number;
  ceil?: number;
}) {
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const values = points.map((p) => p.v);
  for (const l of [target, reference]) if (l) values.push(l.v);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = (max - min) * 0.12 || Math.max(1, Math.abs(max) * 0.05);
  const lo = Math.max(floor ?? -Infinity, min - pad);
  const hi = Math.min(ceil ?? Infinity, max + pad);
  const grid = ticks(lo, hi);
  const left = Math.max(...grid.map((g) => format(g).length)) * 7.2 + 10;
  const area = { x: left, y: 10, w: Math.max(10, width - left - 12), h: height - 38 };
  const t0 = points[0].t;
  const t1 = points[points.length - 1].t;
  const x = (t: number): number => area.x + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * area.w;
  const y = (v: number): number => area.y + (1 - (v - lo) / (hi - lo)) * area.h;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const last = points.length - 1;
  const shown = at ?? last;

  const seek = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(points[i].t) - px) < Math.abs(x(points[best].t) - px)) best = i;
    setAt(best);
  };
  const keys = (e: KeyboardEvent): void => {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -points.length, End: points.length }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(last, shown + step)));
  };

  return (
    <div className="chart" ref={box}>
      <p className="chart-read" aria-live="polite">
        <strong>{format(points[shown].v)}</strong> {dateText(points[shown].t)}
      </p>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onPointerMove={seek}
          onPointerDown={seek}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
          onKeyDown={keys}
          onBlur={() => setAt(null)}
        >
          {grid.map((g) => (
            <g key={g}>
              <line className="grid" x1={area.x} x2={area.x + area.w} y1={y(g)} y2={y(g)} />
              <text className="axis" x={area.x - 8} y={y(g) + 4.5} textAnchor="end">
                {format(g)}
              </text>
            </g>
          ))}
          <text className="axis" x={area.x} y={height - 6}>
            {dateText(t0)}
          </text>
          <text className="axis" x={area.x + area.w} y={height - 6} textAnchor="end">
            {dateText(t1)}
          </text>
          {[reference, target].map(
            (l, i) =>
              l && (
                <g key={i} className={i ? 'line-target' : 'line-ref'}>
                  <line x1={area.x} x2={area.x + area.w} y1={y(l.v)} y2={y(l.v)} />
                  <text className="axis" x={area.x + 4} y={y(l.v) - 6}>
                    {l.text}
                  </text>
                </g>
              ),
          )}
          <path className="area" d={`${path}L${x(t1).toFixed(1)} ${area.y + area.h}L${x(t0).toFixed(1)} ${area.y + area.h}Z`} />
          <path className="line" d={path} />
          {at !== null && <line className="cross" x1={x(points[at].t)} x2={x(points[at].t)} y1={area.y} y2={area.y + area.h} />}
          <circle className="dot" cx={x(points[shown].t)} cy={y(points[shown].v)} r={5} />
        </svg>
      )}
    </div>
  );
}

/** Barres « moi / mes adversaires » : ma barre est colorée, la leur est grise. */
export function PairBars({
  rows,
  format,
  onPick,
}: {
  rows: readonly { id: string; label: string; me: number; opp: number | null }[];
  format: (v: number) => string;
  onPick?: (id: string) => void;
}) {
  const max = Math.max(...rows.map((r) => Math.max(r.me, r.opp ?? 0)), 1e-9);
  return (
    <ul className="pair-bars">
      {rows.map((r) => {
        const body: ReactNode = (
          <>
            <span className="pair-label">{r.label}</span>
            <span className="pair-value">
              {format(r.me)}
              {r.opp !== null && <span className="muted"> / {format(r.opp)}</span>}
            </span>
            <span className="bar bar-me" style={{ width: `${(100 * r.me) / max}%` }} />
            {r.opp !== null && <span className="bar bar-opp" style={{ width: `${(100 * r.opp) / max}%` }} />}
          </>
        );
        return (
          <li key={r.id}>
            {onPick ? (
              <button type="button" onClick={() => onPick(r.id)}>
                {body}
              </button>
            ) : (
              <div>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Chances de gain des blancs au fil de la partie. Un appui place le plateau sur ce coup. */
export function EvalGraph({
  wins,
  ply,
  errors,
  onSeek,
  label,
}: {
  /** Chances de gain des blancs après chaque demi-coup (0 à 100), position de départ comprise. */
  wins: readonly number[];
  ply: number;
  errors: readonly { ply: number; big: boolean; aside: boolean }[];
  onSeek: (ply: number) => void;
  label: string;
}) {
  const [box, width] = useWidth();
  const height = 72;
  const n = Math.max(1, wins.length - 1);
  const x = (i: number): number => (i / n) * width;
  const y = (w: number): number => 4 + (1 - w / 100) * (height - 8);
  const path = wins.map((w, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(w).toFixed(1)}`).join('');
  const seek = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    onSeek(Math.max(0, Math.min(n, Math.round((px / width) * n))));
  };
  return (
    <div className="eval-graph" ref={box}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seek(e);
          }}
          onPointerMove={(e) => e.buttons > 0 && seek(e)}
        >
          <path className="eval-white" d={`${path}L${width} ${height}L0 ${height}Z`} />
          <line className="eval-mid" x1={0} x2={width} y1={y(50)} y2={y(50)} />
          <path className="eval-line" d={path} />
          {errors.map((e) => (
            <circle key={e.ply} className={`eval-dot ${e.aside ? 'aside' : ''}`} cx={x(e.ply + 1)} cy={y(wins[e.ply + 1] ?? 50)} r={e.big ? 5 : 3.5} />
          ))}
          <line className="eval-now" x1={x(ply)} x2={x(ply)} y1={0} y2={height} />
        </svg>
      )}
    </div>
  );
}

/** Tableau replié sous un graphique : les mêmes chiffres, lisibles par tous. */
export function Figures({ head, rows }: { head: readonly string[]; rows: readonly (readonly string[])[] }) {
  return (
    <details className="figures">
      <summary>Voir les chiffres</summary>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (k ? <td key={k}>{c}</td> : <th key={k} scope="row">{c}</th>))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
