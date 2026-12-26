/** Stockfish pour Node : mêmes fichiers que l'app, lancés dans un processus séparé. */
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Engine } from '../src/lib/engine/uci';

const NAME = 'stockfish-19-lite-single';

/** Le moteur est du CommonJS : on le copie hors du projet (qui est en modules ES). */
function enginePath(): string {
  const dir = join(tmpdir(), 'contre-jeu-engine');
  mkdirSync(dir, { recursive: true });
  for (const ext of ['js', 'wasm']) {
    const to = join(dir, `${NAME}.${ext}`);
    if (!existsSync(to)) copyFileSync(new URL(`../public/engine/${NAME}.${ext}`, import.meta.url), to);
  }
  return join(dir, `${NAME}.js`);
}

export function nodeEngine(hashMb = 32): Engine {
  const child = spawn(process.execPath, [enginePath()], { stdio: ['pipe', 'pipe', 'ignore'] });
  const rl = createInterface({ input: child.stdout });
  return new Engine(
    {
      send: (c) => child.stdin.write(c + '\n'),
      onLine: (cb) => void rl.on('line', cb),
      close: () => void child.kill(),
    },
    hashMb,
  );
}
