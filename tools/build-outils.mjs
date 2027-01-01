/**
 * Compile les outils du menu « Outils » pour l'application installée (E15) :
 * un fichier autonome par outil dans build/outils, sans tsx ni node_modules.
 * La liste vient de desktop/main.cjs : un outil ajouté au menu suit tout seul.
 */
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = path.join(repo, 'build', 'outils');
const main = await readFile(path.join(repo, 'desktop/main.cjs'), 'utf8');
const scripts = [...new Set([...main.matchAll(/script: '(tools\/[^']+)'/g)].map((m) => m[1]))];
if (!scripts.length) throw new Error('Aucun outil trouvé dans desktop/main.cjs.');

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await Promise.all(scripts.map((script) => {
  const electron = script.endsWith('.cjs');
  const name = path.basename(script).replace(/\.mts$/, '.mjs');
  return build({
    entryPoints: [path.join(repo, script)],
    outfile: path.join(outdir, name),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: electron ? 'cjs' : 'esm',
    external: ['electron'],
    define: { 'import.meta.env': '{}' },
    // Un module CommonJS embarqué dans un fichier ESM a encore besoin de `require`.
    banner: electron ? {} : { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: 'warning',
  });
}));
console.log(`${scripts.length} outils compilés dans build/outils`);
