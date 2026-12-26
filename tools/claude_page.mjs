/**
 * Version claude.ai : le même build, sans ce qui ne sert qu'à l'app installée
 * (service worker, manifeste, icônes d'écran d'accueil). À lancer après `vite build`.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const from = resolve('dist');
const to = resolve('dist-claude');
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
for (const f of ['sw.js', 'manifest.webmanifest', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) {
  rmSync(join(to, f), { force: true });
}
const page = join(to, 'index.html');
const html = readFileSync(page, 'utf8').replace(/^\s*<link rel="(?:icon|apple-touch-icon|manifest)"[^>]*>\n/gm, '');
writeFileSync(page, html);
console.log(`Page claude.ai prête dans ${to}`);
