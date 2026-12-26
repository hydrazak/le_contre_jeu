/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Écrit le service worker avec la liste exacte des fichiers du build : l'app marche ensuite hors ligne. */
function offline(): Plugin {
  let outDir = 'dist';
  return {
    name: 'contre-jeu-offline',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const files: string[] = [];
      const visit = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) visit(path);
          else files.push(relative(outDir, path).split('\\').join('/'));
        }
      };
      visit(outDir);
      const kept = files.filter((f) => f !== 'sw.js' && !f.endsWith('COPYING.txt')).sort();
      const hash = createHash('sha256');
      for (const f of kept) hash.update(f).update(readFileSync(join(outDir, f)));
      const path = join(outDir, 'sw.js');
      const source = readFileSync(path, 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace("'__FILES__'", kept.map((f) => JSON.stringify(f)).join(', '));
      writeFileSync(path, source);
    },
  };
}

/**
 * Espaces insécables du français dans les textes de l'interface (« mot », 10 %, Prêt ?), posées au build :
 * les fichiers source gardent des espaces ordinaires. Une espace en remplace une autre, les positions ne bougent pas.
 */
function typography(): Plugin {
  const SPACE = /(?<=«) | (?=[»:;?!%])/g;
  return {
    name: 'contre-jeu-typographie',
    apply: 'build',
    enforce: 'post',
    transform(code, id) {
      // Les consignes données à Claude restent telles quelles.
      if (!/\/src\/(ui|lib)\//.test(id) || /\/src\/lib\/(coach|engine|store)\//.test(id)) return null;
      let out = code;
      const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (!node || typeof node !== 'object') return;
        const n = node as { type?: string; value?: unknown; start: number; end: number };
        if ((n.type === 'Literal' && typeof n.value === 'string') || n.type === 'TemplateElement') {
          const raw = code.slice(n.start, n.end).replace(SPACE, '\u00a0');
          out = out.slice(0, n.start) + raw + out.slice(n.end);
          return;
        }
        Object.values(node).forEach(visit);
      };
      visit(this.parse(code));
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  // Chemins relatifs : le même build marche à la racine d'un domaine, dans un sous-dossier ou sur claude.ai.
  base: './',
  plugins: [react(), typography(), offline()],
  build: { chunkSizeWarningLimit: 700, assetsInlineLimit: 0 },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});
