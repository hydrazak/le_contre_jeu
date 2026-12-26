/**
 * Compare notre détection de motifs aux étiquettes officielles de Lichess.
 * Usage : npx tsx tools/check_motifs.ts <tags.json> [--show motif]
 * tags.json : [[id, fen, "uci uci …", ["fork", …]], …] (fen avant le coup adverse).
 */
import { readFileSync } from 'node:fs';
import { posFromFen, playUci } from '../src/lib/chess/position';
import { balance, lastingGain, motifOf, walk } from '../src/lib/chess/motifs';
import type { Theme } from '../src/lib/types';

const OK: Record<string, string[]> = {
  pieceEnPrise: ['hangingPiece'],
  fourchette: ['fork'],
  clouage: ['pin'],
  enfilade: ['skewer'],
  decouverte: ['discoveredAttack', 'discoveredCheck', 'doubleCheck'],
  defenseur: ['deflection', 'capturingDefender', 'interference', 'overloading', 'attraction', 'xRayAttack'],
  piege: ['trappedPiece'],
  mat: ['mate'],
  couloir: ['backRankMate'],
  promotion: ['promotion', 'advancedPawn', 'underPromotion'],
};
const [file, flag, show] = process.argv.slice(2);
const rows: [string, string, string, string[]][] = JSON.parse(readFileSync(file, 'utf8'));
const mine: Record<string, { n: number; ok: number; wrong: Record<string, number> }> = {};
const official: Record<string, { n: number; ok: number; got: Record<string, number> }> = {};
let noGain = 0;
let shown = 0;
const t0 = performance.now();
for (const [id, fen, moves, tags] of rows) {
  const pos = posFromFen(fen);
  const [setup, ...solution] = moves.split(' ');
  const start = -balance(pos.board, pos.turn);
  playUci(pos, setup);
  const owed = start - balance(pos.board, pos.turn);
  const steps = walk(pos, solution, 30);
  const gain = lastingGain(steps, start, 30);
  const mate = steps[steps.length - 1].after.isCheckmate();
  if (!gain && !mate) {
    noGain++;
    continue;
  }
  const theme: Theme = motifOf(steps, mate ? null : gain, owed);
  const m = (mine[theme] ??= { n: 0, ok: 0, wrong: {} });
  m.n++;
  const good = OK[theme] ? OK[theme].some((t) => tags.includes(t)) : false;
  if (good) m.ok++;
  else for (const t of tags) m.wrong[t] = (m.wrong[t] ?? 0) + 1;
  if (!good && flag === '--show' && show === theme && shown++ < 12) console.log(id, fen, moves, tags.join(','));
  const kinds = Object.entries(OK).filter(([, ts]) => ts.some((t) => tags.includes(t))).map(([k]) => k);
  if (kinds.length === 1) {
    const o = (official[kinds[0]] ??= { n: 0, ok: 0, got: {} });
    o.n++;
    if (theme === kinds[0]) o.ok++;
    else o.got[theme] = (o.got[theme] ?? 0) + 1;
    if (flag === '--miss' && show === kinds[0] && theme !== kinds[0] && shown++ < 12) console.log(id, theme, fen, moves, tags.join(','));
  }
}
const top = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}:${v}`).join(' ');
console.log(`\n${rows.length} exercices, ${noGain} sans gain matériel ni mat, ${Math.round(performance.now() - t0)} ms`);
console.log('\nPRÉCISION (mon motif figure-t-il dans les étiquettes ?)');
for (const [k, v] of Object.entries(mine).sort((a, b) => b[1].n - a[1].n))
  console.log(k.padEnd(13), String(v.n).padStart(5), `${((100 * v.ok) / v.n).toFixed(0)} %`.padStart(6), ' sinon →', top(v.wrong));
console.log('\nRAPPEL (exercices n’ayant qu’un seul de mes motifs)');
for (const [k, v] of Object.entries(official).sort((a, b) => b[1].n - a[1].n))
  console.log(k.padEnd(13), String(v.n).padStart(5), `${((100 * v.ok) / v.n).toFixed(0)} %`.padStart(6), ' sinon →', top(v.got));
