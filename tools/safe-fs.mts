/**
 * safe-fs — primitives de sécurité des données pour les outils Resonance
 * (LOT 01, registre PR #6 : E07/E08/E10, S01/S02, N37, N46).
 *
 * Règles : aucun master n'est jamais supprimé avant qu'une copie dérivée
 * vérifiée existe ; écriture exclusive (tmp + renommage) ; empreintes
 * SHA-256 ; confinement réel sous la racine ; staging avant publication.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

/** SHA-256 d'un fichier (hex). */
export async function sha256File(file: string): Promise<string> {
  const buf = await fsp.readFile(file);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Confine un chemin sous `root` (résolution réelle des liens, Windows
 * compris). Lance si `p` sort du périmètre. N37.
 */
export function assertInside(root: string, p: string): string {
  const realRoot = fs.realpathSync(root);
  const realP = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(realRoot, path.relative(root, p));
  const rel = path.relative(realRoot, realP);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Chemin hors périmètre refusé : ${p} (racine ${realRoot})`);
  }
  return realP;
}

/** Refuse tout composant symlink/jonction sur le chemin (N37). */
export async function assertNoSymlinkComponents(root: string, p: string): Promise<void> {
  const realRoot = fs.realpathSync(root);
  let cur = realRoot;
  const rel = path.relative(realRoot, path.resolve(root, p));
  for (const part of rel.split(path.sep)) {
    if (!part || part === '.') continue;
    cur = path.join(cur, part);
    try {
      const st = await fsp.lstat(cur);
      if (st.isSymbolicLink()) throw new Error(`Lien symbolique refusé : ${cur}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return; // pas encore créé
      throw e;
    }
  }
}

/**
 * Remplace `src` par `tmp` de façon sûre : tmp doit exister et être vérifié
 * par l'appelant (décodage + empreinte). On ne supprime jamais src avant que
 * la copie ne soit en place et relue. S02.
 */
export async function replaceVerified(src: string, tmp: string, verify: (file: string) => Promise<boolean>): Promise<void> {
  if (!(await verify(tmp))) throw new Error(`Copie non vérifiée, original conservé : ${tmp}`);
  const bak = src + '.bak-avant-remplacement';
  let hadSrc = fs.existsSync(src);
  if (hadSrc) {
    try { await fsp.rename(src, bak); } catch { hadSrc = false; }
  }
  try {
    await fsp.rename(tmp, src);
  } catch (e) {
    if (hadSrc) await fsp.rename(bak, src).catch(() => {});
    throw e;
  }
  // src en place et relu : on peut retirer l'ancien
  if (await verify(src)) {
    if (hadSrc) await fsp.rm(bak, { force: true }).catch(() => {});
  } else {
    if (hadSrc) { await fsp.rm(src, { force: true }).catch(() => {}); await fsp.rename(bak, src); }
    throw new Error(`Remplacement non vérifié en relecture, original restauré : ${src}`);
  }
}

/**
 * Extraction avec staging (E10) : on extrait dans `<dest>.staging-<pid>`,
 * on vérifie le code retour ET l'inventaire, puis on publie par renommage.
 * Aucun marqueur de succès sur un partiel : en cas d'échec le staging est
 * supprimé et `done` n'est pas touché.
 */
export async function extractToStaging(
  sevenZip: string,
  archive: string,
  dest: string,
  run: (cmd: string, args: string[]) => { status: number | null; stderr?: string }
): Promise<{ ok: boolean; count: number; error?: string }> {
  const staging = `${dest}.staging-${process.pid}`;
  await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
  await fsp.mkdir(staging, { recursive: true });
  const r = run(sevenZip, ['x', '-y', `-o${staging}`, archive]);
  if (r.status !== 0) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    return { ok: false, count: 0, error: String(r.stderr ?? `exit ${r.status}`) };
  }
  const count = await countFiles(staging);
  if (count === 0) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    return { ok: false, count: 0, error: 'archive vide' };
  }
  await fsp.rm(dest, { recursive: true, force: true }).catch(() => {});
  try {
    await fsp.rename(staging, dest);
  } catch (e) {
    return { ok: false, count, error: `publication échouée : ${(e as Error).message}` };
  }
  return { ok: true, count };
}

export async function countFiles(dir: string): Promise<number> {
  let n = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) stack.push(path.join(d, e.name));
      else if (e.isFile()) n++;
    }
  }
  return n;
}

/** Énergie AC (sans la composante continue) — N46 : un DC seul n'est pas un son. */
export function acPeak(ch: Float32Array): number {
  let mean = 0;
  for (let i = 0; i < ch.length; i++) mean += ch[i];
  mean /= ch.length || 1;
  let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i] - mean));
  return peak;
}
