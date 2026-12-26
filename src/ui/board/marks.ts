/** Traits de crayon sur le plateau : flèches et cercles tracés à la main, toujours identiques pour un même coup. */
import { parseSquare } from 'chessops/util';
import type { Side } from '../../lib/types';
import { seeded } from '../../lib/training/session';

export type Tone = 'red' | 'blue' | 'ink';
export type Mark = { kind: 'arrow'; uci: string; tone: Tone } | { kind: 'ring'; square: string; tone: Tone };

export interface Point {
  x: number;
  y: number;
}

/** Case → colonne et rangée à l'écran (0 à 7), selon le camp en bas. */
export function cell(square: number, side: Side): Point {
  const file = square & 7;
  const rank = square >> 3;
  return side === 'w' ? { x: file, y: 7 - rank } : { x: 7 - file, y: rank };
}

const center = (name: string, side: Side): Point => {
  const { x, y } = cell(parseSquare(name) ?? 0, side);
  return { x: x + 0.5, y: y + 0.5 };
};

const f = (n: number): string => n.toFixed(3);
const at = (p: Point): string => `${f(p.x)} ${f(p.y)}`;

function arrow(a: Point, b: Point, random: () => number): string[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const n = { x: -u.y, y: u.x };
  const bend = (random() < 0.5 ? -1 : 1) * (0.035 + random() * 0.04) * len;
  const start = { x: a.x + u.x * 0.1 + n.x * (random() - 0.5) * 0.08, y: a.y + u.y * 0.1 + n.y * (random() - 0.5) * 0.08 };
  const tip = { x: b.x - u.x * 0.06, y: b.y - u.y * 0.06 };
  const mid = { x: (start.x + tip.x) / 2 + n.x * bend, y: (start.y + tip.y) / 2 + n.y * bend };
  const angle = Math.atan2(tip.y - mid.y, tip.x - mid.x);
  const wing = (turn: number, size: number): Point => ({
    x: tip.x - Math.cos(angle + turn) * size,
    y: tip.y - Math.sin(angle + turn) * size,
  });
  const left = wing(0.5 + random() * 0.08, 0.4 + random() * 0.06);
  const right = wing(-0.5 - random() * 0.08, 0.36 + random() * 0.06);
  return [`M${at(start)} Q${at(mid)} ${at(tip)}`, `M${at(left)} L${at(tip)} L${at(right)}`];
}

/** Cercle qui ne se referme pas tout à fait, comme au crayon. */
function ring(c: Point, random: () => number): string[] {
  const from = -2.4 + random() * 0.7;
  const steps = 16;
  const points = Array.from({ length: steps + 1 }, (_, i): Point => {
    const t = from + (i / steps) * Math.PI * 2.16;
    const r = 0.425 + (random() - 0.5) * 0.025 + i * 0.0016;
    return { x: c.x + Math.cos(t) * r * 1.02, y: c.y + Math.sin(t) * r * 0.97 };
  });
  let path = `M${at(points[0])}`;
  for (let i = 1; i < points.length; i++) {
    // Courbe de Catmull-Rom convertie en Bézier : passe par tous les points sans angle.
    const p0 = points[Math.max(0, i - 2)];
    const p1 = points[i - 1];
    const p2 = points[i];
    const p3 = points[Math.min(points.length - 1, i + 1)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    path += ` C${at(c1)} ${at(c2)} ${at(p2)}`;
  }
  return [path];
}

export function strokes(mark: Mark, side: Side): string[] {
  const random = seeded(JSON.stringify(mark));
  if (mark.kind === 'ring') return ring(center(mark.square, side), random);
  return arrow(center(mark.uci.slice(0, 2), side), center(mark.uci.slice(2, 4), side), random);
}
