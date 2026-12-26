/**
 * Fabrique les parties d'exemple (public/data/demo.json).
 *
 * Débuts : vraies parties humaines anonymes de la base Lichess (CC0). Fins, pendules, classements et
 * adversaires : simulés. L'app les présente toujours comme des parties d'exemple.
 * Usage : npx tsx tools/make_demo.ts <puzzles.csv> [nombre de parties] [nœuds]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chessops/chess';
import { parseSan } from 'chessops/san';
import { analyseGame } from '../src/lib/analysis/analyse';
import { lineToSan, legalMove, uciOf } from '../src/lib/chess/position';
import { winPct } from '../src/lib/chess/score';
import { fromApi, type ApiGame } from '../src/lib/chesscom/parse';
import type { Line } from '../src/lib/engine/uci';
import type { Game, GameAnalysis, Side } from '../src/lib/types';
import { nodeEngine } from './node_engine';

const USER = 'joueur_exemple';
const [csv, countArg = '72', nodesArg = '60000'] = process.argv.slice(2);
const COUNT = Number(countArg);
const NODES = Number(nodesArg);

/** Générateur pseudo-aléatoire à graine : le fichier est reproductible. */
let seed = 20261225;
const rnd = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const gauss = (): number => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

/** Répertoire du joueur d'exemple : [couleur, début, code ECO, identifiant chess.com, part]. */
const REPERTOIRE: [Side, string, string, string, number][] = [
  ['w', 'e4 e5 Nf3 Nc6 Bc4 Bc5', 'C50', 'Giuoco-Piano-Game', 0.13],
  ['w', 'e4 e5 Nf3 Nc6 Bc4 Nf6', 'C55', 'Italian-Game-Two-Knights-Defense', 0.11],
  ['w', 'e4 e5 Nf3 d6', 'C41', 'Philidor-Defense', 0.05],
  ['w', 'e4 c5', 'B20', 'Sicilian-Defense', 0.1],
  ['w', 'e4 d5', 'B01', 'Scandinavian-Defense', 0.06],
  ['w', 'e4 e6', 'C00', 'French-Defense', 0.05],
  ['b', 'e4 c5 Nf3', 'B27', 'Sicilian-Defense', 0.17],
  ['b', 'e4 c5', 'B20', 'Sicilian-Defense', 0.09],
  ['b', 'd4 d5 c4 e6', 'D30', 'Queens-Gambit-Declined', 0.09],
  ['b', 'd4 d5 Bf4', 'D00', 'Queens-Pawn-Opening-Accelerated-London-System', 0.08],
  ['b', 'd4 d5', 'D00', 'Queens-Pawn-Opening', 0.07],
];

const starts = readFileSync(csv, 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((l) => l.split(',')[2])
  .map((pgn) => pgn.replace(/\d+\.+\s*/g, '').trim().split(/\s+/))
  .filter((sans) => sans.length >= 30 && sans.length <= 70);

const used = new Set<string>();
function pickStart(prefix: string): string[] {
  const want = prefix.split(' ');
  for (let tries = 0; tries < 20000; tries++) {
    const sans = starts[Math.floor(rnd() * starts.length)];
    const key = sans.join(' ');
    if (!used.has(key) && want.every((s, i) => sans[i] === s)) {
      used.add(key);
      return sans;
    }
  }
  throw new Error(`aucun début pour ${prefix}`);
}

const ADJ = ['Vif', 'Calme', 'Rusé', 'Discret', 'Solide', 'Pressé'].map((s) => s.normalize('NFD').replace(/[̀-ͯ]/g, ''));
const NOUN = ['Cavalier', 'Fou', 'Pion', 'Roque', 'Gambit', 'Tempo', 'Echec', 'Damier'];

interface Draft {
  side: Side;
  eco: string;
  slug: string;
  sans: string[];
  end: number;
  level: number;
}

type Engine = ReturnType<typeof nodeEngine>;

/** Joue comme un amateur : choisit parmi plusieurs coups, avec d'autant plus d'écart que le niveau est bas. */
async function finish(engine: Engine, d: Draft): Promise<{ ucis: string[]; result: '1-0' | '0-1' | '1/2-1/2'; how: string }> {
  const pos = Chess.default();
  const ucis: string[] = [];
  for (const san of d.sans) {
    const m = parseSan(pos, san);
    if (!m) break;
    ucis.push(uciOf(pos, m));
    pos.play(m);
  }
  let bad = { w: 0, b: 0 };
  while (!pos.isEnd() && ucis.length < 150) {
    const lines: Line[] = await engine.search({ moves: ucis }, { nodes: 3000, multipv: 5 });
    const turn = pos.turn === 'white' ? 'w' : 'b';
    const best = winPct(lines[0].score);
    bad[turn] = best < 6 ? bad[turn] + 1 : 0;
    if (bad[turn] >= 3 && rnd() < 0.45) return { ucis, result: turn === 'w' ? '0-1' : '1-0', how: 'resigned' };
    const loose = turn === d.side ? 7 + 9 * (1 - d.level) : 12;
    const weights = lines.map((l) => Math.exp((winPct(l.score) - best) / loose));
    let r = rnd() * weights.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < weights.length - 1 && (r -= weights[i]) > 0) i++;
    const m = legalMove(pos, lines[i].moves[0])!;
    ucis.push(uciOf(pos, m));
    pos.play(m);
  }
  if (pos.isCheckmate()) return { ucis, result: pos.turn === 'white' ? '0-1' : '1-0', how: 'checkmated' };
  if (pos.isStalemate()) return { ucis, result: '1/2-1/2', how: 'stalemate' };
  return { ucis, result: '1/2-1/2', how: pos.isInsufficientMaterial() ? 'insufficient' : 'agreed' };
}

const clock = (ds: number): string => {
  const s = ds / 10;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

interface Finished extends Draft {
  ucis: string[];
  result: '1-0' | '0-1' | '1/2-1/2';
  how: string;
  clk: number[];
}

/** Pendules : on joue vite au début, on réfléchit au milieu, et le joueur d'exemple se précipite parfois. */
function addClocks(d: Draft, f: { ucis: string[]; result: Finished['result']; how: string }): Finished {
  const left = { w: 6000, b: 6000 };
  const clk: number[] = [];
  let { ucis, result, how } = f;
  for (let k = 0; k < ucis.length; k++) {
    const side: Side = k % 2 ? 'b' : 'w';
    const mine = side === d.side;
    const mean = k < 12 ? 28 : k < 60 ? (mine ? 120 : 112) : 80;
    let spent = mean * Math.exp(0.75 * gauss());
    if (mine && k > 14 && rnd() < 0.2) spent = 8 + rnd() * 22;
    spent = Math.min(spent, left[side] * 0.25 + 4);
    left[side] -= Math.round(spent);
    if (left[side] <= 0) {
      ucis = ucis.slice(0, k);
      result = side === 'w' ? '0-1' : '1-0';
      how = 'timeout';
      break;
    }
    clk.push(Math.max(1, left[side]));
  }
  // Quelques longues parties se perdent à la pendule.
  if (how === 'resigned' && ucis.length > 80 && rnd() < 0.35) how = 'timeout';
  return { ...d, ucis, result, how, clk };
}

const WORDS: Record<string, string> = {
  checkmated: 'by checkmate',
  resigned: 'by resignation',
  timeout: 'on time',
};

function toApi(f: Finished, index: number, me: number, opp: number, oppName: string): ApiGame {
  const sans = lineToSan(Chess.default(), f.ucis);
  const white = f.side === 'w' ? USER : oppName;
  const black = f.side === 'w' ? oppName : USER;
  const winner = f.result === '1-0' ? white : f.result === '0-1' ? black : null;
  const end = new Date(f.end * 1000);
  const start = new Date((f.end - 900) * 1000);
  const day = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '.');
  const hour = (d: Date) => d.toISOString().slice(11, 19);
  const body = sans.map((san, k) => `${Math.floor(k / 2) + 1}${k % 2 ? '...' : '.'} ${san} {[%clk ${clock(f.clk[k])}]}`).join(' ');
  const url = `https://www.chess.com/game/live/${900000000 + index}`;
  const headers: [string, string][] = [
    ['Event', 'Live Chess'],
    ['Site', 'Chess.com'],
    ['Date', day(start)],
    ['Round', '-'],
    ['White', white],
    ['Black', black],
    ['Result', f.result],
    ['ECO', f.eco],
    ['ECOUrl', `https://www.chess.com/openings/${f.slug}`],
    ['UTCDate', day(start)],
    ['UTCTime', hour(start)],
    ['WhiteElo', String(f.side === 'w' ? me : opp)],
    ['BlackElo', String(f.side === 'w' ? opp : me)],
    ['TimeControl', '600'],
    ['Termination', winner ? `${winner} won ${WORDS[f.how]}` : `Game drawn by ${f.how}`],
    ['EndDate', day(end)],
    ['EndTime', hour(end)],
    ['Link', url],
  ];
  const code = (side: Side): string => (winner === null ? f.how : (f.result === '1-0') === (side === 'w') ? 'win' : f.how);
  return {
    url,
    pgn: `${headers.map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${body} ${f.result}\n`,
    time_control: '600',
    end_time: f.end,
    rated: true,
    time_class: 'rapid',
    rules: 'chess',
    white: { username: white, rating: f.side === 'w' ? me : opp, result: code('w') },
    black: { username: black, rating: f.side === 'w' ? opp : me, result: code('b') },
    eco: `https://www.chess.com/openings/${f.slug}`,
  };
}

async function main(): Promise<void> {
  const t0 = performance.now();
  const extra = Math.ceil(COUNT * 1.45);
  const last = Date.UTC(2026, 11, 20, 20) / 1000;
  const drafts: Draft[] = Array.from({ length: extra }, (_, i) => {
    let r = rnd() * REPERTOIRE.reduce((a, x) => a + x[4], 0);
    const line = REPERTOIRE.find((x) => (r -= x[4]) <= 0) ?? REPERTOIRE[0];
    return { side: line[0], eco: line[2], slug: line[3], sans: pickStart(line[1]), end: 0, level: i / extra };
  });
  const engines = Array.from({ length: 4 }, () => nodeEngine());
  const done: Finished[] = new Array(extra);
  // Le hasard est tiré dans l'ordre des parties : une seule file pour rester reproductible.
  for (let i = 0; i < extra; i++) done[i] = addClocks(drafts[i], await finish(engines[0], drafts[i]));
  console.log(`${extra} parties terminées en ${((performance.now() - t0) / 1000).toFixed(0)} s`);

  // Un joueur qui progresse : on écarte des défaites, surtout parmi les dernières parties.
  const lost = (f: Finished) => (f.result === '1-0') !== (f.side === 'w') && f.result !== '1/2-1/2';
  const kept = [...done];
  while (kept.length > COUNT) {
    const from = Math.floor(kept.length * 0.25);
    const losses = kept.map((f, i) => ({ f, i })).filter(({ f, i }) => i >= from && lost(f));
    const share = kept.filter(lost).length / kept.length;
    const pool = losses.length && share > 0.4 ? losses : kept.map((f, i) => ({ f, i }));
    kept.splice(pool[Math.floor(rnd() * pool.length)].i, 1);
  }

  // Séances de une à cinq parties, étalées sur cinq mois.
  let t = last - 150 * 86400;
  let i = 0;
  while (i < kept.length) {
    const size = Math.min(kept.length - i, 1 + Math.floor(rnd() * 5));
    let at = t + Math.floor(rnd() * 4 * 3600);
    for (let j = 0; j < size; j++, i++) {
      at += 700 + Math.floor(rnd() * 900);
      kept[i].end = at;
    }
    t += Math.floor((150 * 86400 * size) / kept.length);
  }

  let rating = 1082;
  const games: Game[] = kept.map((f, k) => {
    const opp = Math.round(rating + gauss() * 45);
    const score = f.result === '1/2-1/2' ? 0.5 : lost(f) ? 0 : 1;
    rating = Math.round(rating + 17 * (score - 1 / (1 + 10 ** ((opp - rating) / 400))));
    const name = `${NOUN[Math.floor(rnd() * NOUN.length)]}${ADJ[Math.floor(rnd() * ADJ.length)]}${10 + Math.floor(rnd() * 89)}`;
    const g = fromApi(toApi(f, k, rating, opp, name), USER);
    if (!g) throw new Error(`partie ${k} illisible`);
    return { ...g, url: null };
  });

  const analyses: GameAnalysis[] = new Array(games.length);
  let next = 0;
  await Promise.all(
    engines.map(async (e) => {
      for (let k = next++; k < games.length; k = next++) analyses[k] = await analyseGame(games[k], e, { nodes: NODES });
    }),
  );
  for (const e of engines) e.close();
  const out = new URL('../public/data/demo.json', import.meta.url);
  writeFileSync(out, JSON.stringify({ user: USER, games, analyses }));
  const w = games.filter((g) => g.score === 1).length;
  const n = games.filter((g) => g.score === 0.5).length;
  console.log(
    `${games.length} parties : ${w} victoires, ${n} nulles, ${games.length - w - n} défaites, classement ${games[0].me} → ${games.at(-1)!.me}, ${((performance.now() - t0) / 1000).toFixed(0)} s`,
  );
}

await main();
