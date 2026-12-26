/** Stockfish dans un Web Worker. Le fichier .wasm est chargé à côté du .js par le moteur lui-même. */
import { Engine, type Transport } from './uci';

const url = (): string => new URL('engine/stockfish-19-lite-single.js', document.baseURI).href;

export function browserEngine(hashMb = 32): Engine {
  const worker = new Worker(url());
  const transport: Transport = {
    send: (c) => worker.postMessage(c),
    onLine: (cb) => worker.addEventListener('message', (e: MessageEvent) => typeof e.data === 'string' && cb(e.data)),
    onFail: (cb) => worker.addEventListener('error', (e) => cb(e.message || 'Stockfish n’a pas démarré')),
    close: () => worker.terminate(),
  };
  return new Engine(transport, hashMb);
}

let shared: Engine | null = null;
/** Moteur partagé pour l'interface : vérifier un coup, jouer une finale, explorer une position. */
export function uiEngine(): Engine {
  if (!shared || shared.dead) shared = browserEngine(16);
  return shared;
}
