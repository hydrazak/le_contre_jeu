/** Finales vérifiées par Stockfish, et parties jouées jusqu'au bout contre lui. */
import { afterAll, describe, expect, it } from 'vitest';
import { nodeEngine } from '../tools/node_engine';
import { fenOf, posFromFen, sideOf } from '../src/lib/chess/position';
import { DRILLS } from '../src/lib/training/drills';
import { Playout, moveCost, type Outcome } from '../src/lib/training/playout';
import { drillSide } from '../src/lib/training/session';

const engines = Array.from({ length: 4 }, () => nodeEngine(16));
afterAll(() => engines.forEach((e) => e.close()));
let turn = 0;
const engine = () => engines[turn++ % engines.length];

describe.concurrent('finales', () => {
  it.each(DRILLS.map((d) => [d.id, d] as const))('%s : l’objectif est atteignable', async (_id, d) => {
    const pos = posFromFen(d.fen);
    expect(fenOf(pos).split(' ')[0]).toBe(d.fen.split(' ')[0]);
    const [line] = await engine().search({ fen: d.fen }, { nodes: 1_500_000 });
    const mine = sideOf(pos.turn) === drillSide(d, pos) ? line.score : -line.score;
    if (d.goal === 'gagner') expect(mine, d.id).toBeGreaterThan(400);
    // Le mauvais fou est une nulle connue que le moteur évalue encore à +1 : la marge en tient compte.
    else expect(Math.abs(mine), d.id).toBeLessThan(d.id === 'mauvais-fou' ? 130 : 60);
  });
});

/** Joue la position en suivant le moteur, ou un coup imposé au premier tour. */
async function playThrough(id: string, first?: string): Promise<{ outcome: Outcome; moves: number }> {
  const d = DRILLS.find((x) => x.id === id)!;
  const e = engine();
  const p = new Playout({ fen: d.fen, side: drillSide(d, posFromFen(d.fen)), goal: d.goal, elo: null, until: d.until }, e);
  let outcome: Outcome = { state: 'encours' };
  if (!p.myTurn()) outcome = (await p.reply()).outcome;
  await p.ready();
  for (let k = 0; k < 70 && outcome.state === 'encours'; k++) {
    outcome = p.play((k === 0 && first) || p.hint()!);
    if (outcome.state === 'encours') outcome = (await p.reply()).outcome;
  }
  return { outcome, moves: p.moves.length };
}

describe.concurrent('jouer contre Stockfish', () => {
  it.each(['mat-dame', 'mat-tour', 'pion-sixieme', 'opposition-defense', 'dame-pion', 'tour-pion-plus'])('%s : bien jouer mène à la réussite', async (id) => {
    const { outcome } = await playThrough(id);
    expect(outcome.state).toBe('reussi');
  }, 120_000);

  it('repère le coup qui laisse échapper le gain', async () => {
    // Reculer le roi rend l'opposition : la position devient nulle.
    const { outcome } = await playThrough('opposition-attaque', 'e4e3');
    expect(outcome).toMatchObject({ state: 'rate', at: 0 });
  }, 120_000);

  it('mesure ce que coûte un coup', async () => {
    const fen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const e = engine();
    expect(await moveCost(e, fen, 'h5f7')).toMatchObject({ cost: 0 });
    const bad = await moveCost(e, fen, 'h5h6');
    expect(bad.cost).toBeGreaterThan(30);
    expect(bad.best).toBe('h5f7');
    expect(bad.reply[0]).toBe('g7h6');
  });
});
