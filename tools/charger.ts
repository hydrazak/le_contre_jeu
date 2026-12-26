/**
 * Prépare les parties d'un joueur pour la page claude.ai, qui ne peut pas joindre chess.com elle-même :
 * télécharge l'historique, l'analyse avec Stockfish, puis écrit les documents à déposer dans la base de la page.
 *
 * Usage : npx tsx tools/charger.ts <pseudo> <identifiant du compte dans la page> [--depuis AAAA/MM] [--analyses N]
 * --analyses N : n'analyse que les N parties les plus récentes ; la page fera le reste sur l'appareil.
 * Derrière un proxy, ajouter NODE_USE_ENV_PROXY=1.
 * Résultat dans chargement/<pseudo>/ : documents JSON, et ecritures.json (un groupe par appel d'écriture).
 * Interrompu, il reprend où il en était.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { ANALYSIS_VERSION } from '../src/lib/types';
import type { Game, GameAnalysis } from '../src/lib/types';
import { analyseGame, worthAnalysing } from '../src/lib/analysis/analyse';
import { fetchPlayer, syncGames } from '../src/lib/chesscom/api';
import type { Line } from '../src/lib/engine/uci';
import { batches } from '../src/lib/store/repo';
import { DEFAULT_SETTINGS, NODES } from '../src/lib/store/schema';
import { nodeEngine } from './node_engine';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(name);
  return i < 0 ? null : (args[i + 1] ?? '');
};
const [pseudo, uid] = args;
if (!pseudo || !uid || pseudo.startsWith('--') || uid.startsWith('--')) {
  console.error('Usage : npx tsx tools/charger.ts <pseudo> <identifiant du compte> [--depuis AAAA/MM] [--analyses N]');
  process.exit(1);
}

// chess.com demande aux programmes de se nommer.
const plainFetch = globalThis.fetch;
globalThis.fetch = (url, init) => plainFetch(url, { ...init, headers: { ...init?.headers, 'User-Agent': 'chess-games-importer/1.0' } });

const dir = resolve('chargement', pseudo.toLowerCase());
const docs = join(dir, 'docs');
mkdirSync(dir, { recursive: true });
const read = <T>(name: string, empty: T): T => (existsSync(join(dir, name)) ? (JSON.parse(readFileSync(join(dir, name), 'utf8')) as T) : empty);
const write = (name: string, value: unknown): void => writeFileSync(join(dir, name), JSON.stringify(value));

// 1. Parties
const player = await fetchPlayer(pseudo);
const since = flag('--depuis');
const games = new Map(read<Game[]>('parties.json', []).map((g) => [g.id, g]));
// Un mois antérieur à la demande passe pour déjà lu.
const start = read('mois.json', { months: {} as Record<string, number> });
if (since) for (let y = 2007; y <= Number(since.slice(0, 4)); y++) for (let m = 1; m <= 12; m++) {
  const key = `${y}/${String(m).padStart(2, '0')}`;
  if (key < since) start.months[key] ??= 4e9;
}
const { missed } = await syncGames(player.username, start, (list, state, p) => {
  for (const g of list) games.set(g.id, g);
  if (p.done % 12 && p.done !== p.total) return;
  write('parties.json', [...games.values()]);
  write('mois.json', state);
  console.log(`${p.done}/${p.total} mois, ${games.size} parties`);
});
if (missed.length) console.log(`mois refusés par chess.com, à redemander : ${missed.join(', ')}`);
const all = [...games.values()].sort((a, b) => b.t - a.t);
console.log(`${player.username} : ${all.length} parties`);

// 2. Analyse, les plus récentes d'abord
const analyses = new Map(read<GameAnalysis[]>('analyses.json', []).filter((a) => a.v >= ANALYSIS_VERSION).map((a) => [a.id, a]));
async function analyse(todo: Game[]): Promise<void> {
  const total = todo.length;
  const book = new Map<string, Line>();
  const t0 = Date.now();
  let done = 0;
  const worker = async (): Promise<void> => {
    let engine = nodeEngine(32);
    for (let g = todo.shift(); g; g = todo.shift()) {
      try {
        analyses.set(g.id, await analyseGame(g, engine, { nodes: NODES.rapide, signal: new AbortController().signal, book }));
      } catch (e) {
        console.error(`partie ${g.id} : ${e instanceof Error ? e.message : e}`);
        engine.close();
        engine = nodeEngine(32);
      }
      if (++done % 25 === 0 || done === total) {
        write('analyses.json', [...analyses.values()]);
        console.log(`${done}/${total} analysées, ${Math.round((Date.now() - t0) / 1000)} s`);
      }
    }
    engine.close();
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
}

const count = flag('--analyses');
const recent = all.filter(worthAnalysing).slice(0, count === null ? undefined : Number(count));
await analyse(recent.filter((g) => !analyses.has(g.id)));

// 3. Documents, dans le format de src/lib/store/repo.ts
rmSync(docs, { recursive: true, force: true });
mkdirSync(docs);
const root = `data/users/${uid}`;
const stamp = Date.now().toString(36).padStart(9, '0');
let serial = 0;
const list: { op: 'set'; path: string; file_path: string; size: number }[] = [];
const add = (path: string, body: object): void => {
  const file_path = join(docs, `${String(list.length).padStart(4, '0')}.json`);
  const text = JSON.stringify(body);
  writeFileSync(file_path, text);
  list.push({ op: 'set', path, file_path, size: Buffer.byteLength(text) });
};
const append = (name: string, items: readonly (Game | GameAnalysis)[]): void => {
  for (const lot of batches(items)) {
    const k = `${stamp}-${(serial++).toString(36).padStart(3, '0')}`;
    add(`${root}/jeux/${name}/${k}`, { k, list: lot });
  }
};
append('parties', all);
append('analyses', [...analyses.values()]);
add(`${root}/settings`, { v: { ...DEFAULT_SETTINGS, user: player.username } });

// Un appel d'écriture : 50 fichiers et 960 Kio au plus.
const groups: (typeof list)[] = [];
let size = Infinity;
for (const d of list) {
  if (size + d.size > 900_000 || groups[groups.length - 1].length >= 50) {
    groups.push([]);
    size = 0;
  }
  groups[groups.length - 1].push(d);
  size += d.size;
}
write('ecritures.json', groups.map((g) => g.map(({ size: _, ...d }) => d)));
console.log(`${list.length} documents en ${groups.length} appels : ${join(dir, 'ecritures.json')}`);
process.exit(0);
