/**
 * Porte de qualité locale (N67) : types, style, tests, compilation et outils,
 * sans service payant. Écrit le résultat et les empreintes dans build/qualite.json.
 *
 *   npm run qualite
 */
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = (pkg, file) => path.join(repo, 'node_modules', pkg, file);
const run = (name, ...args) => new Promise((resolve) => {
  const started = Date.now();
  let out = '';
  const child = spawn(process.execPath, args, { cwd: repo });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { out += d; });
  child.on('close', (code) => {
    const seconds = Math.round((Date.now() - started) / 1000);
    console.log(`${code === 0 ? 'OK     ' : 'ÉCHEC  '}${name} (${seconds} s)`);
    if (code !== 0) console.log(out.split('\n').slice(-40).join('\n'));
    resolve({ name, ok: code === 0, seconds });
  });
});

const checks = await Promise.all([
  run('types', bin('typescript', 'bin/tsc'), '--noEmit'),
  run('style', bin('eslint', 'bin/eslint.js'), '.', '--quiet'),
  run('tests 1/2', bin('vitest', 'vitest.mjs'), 'run', '--shard=1/2'),
  run('tests 2/2', bin('vitest', 'vitest.mjs'), 'run', '--shard=2/2'),
]);
checks.push(...await Promise.all([
  run('compilation', bin('vite', 'bin/vite.js'), 'build'),
  run('outils embarqués', 'tools/build-outils.mjs'),
]));

const sha = {};
const hash = async (rel) => { sha[rel] = createHash('sha256').update(await readFile(path.join(repo, rel))).digest('hex'); };
await hash('package-lock.json');
for (const dir of ['dist', 'build/outils', 'release']) {
  if (!existsSync(path.join(repo, dir))) continue;
  for (const entry of await readdir(path.join(repo, dir), { withFileTypes: true })) {
    if (entry.isFile()) await hash(`${dir}/${entry.name}`);
  }
}
const git = (...args) => { try { return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim(); } catch { return null; } };
const ok = checks.every((c) => c.ok);
await mkdir(path.join(repo, 'build'), { recursive: true });
await writeFile(path.join(repo, 'build/qualite.json'), JSON.stringify({
  date: new Date().toISOString(), node: process.version, commit: git('rev-parse', 'HEAD'), modifie: Boolean(git('status', '--porcelain')), ok, checks, sha256: sha,
}, null, 2));
console.log(ok ? 'Tout est bon.' : 'Des contrôles ont échoué.');
process.exitCode = ok ? 0 : 1;
