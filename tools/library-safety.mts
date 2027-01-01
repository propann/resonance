/**
 * library-safety — ce que tout outil qui écrit dans la bibliothèque partage
 * (S01, N41) : un seul verrou, un journal écrit AVANT chaque déplacement, et
 * des déplacements qui n'écrasent jamais rien.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { journalAfterCheckpoint, type JournalCheckpoint } from '../src/services/manifestJournal';

interface LibraryLock { token: string; root: string; lockPath: string }
const lockFile = createRequire(import.meta.url)('../desktop/libraryLock.cjs') as {
  acquireLibraryLock(root: string, label: string): Promise<LibraryLock>;
  releaseLibraryLock(lock: LibraryLock): Promise<void>;
};

export const SNAPSHOT_REL = '_MANIFEST/resonance-library.json';
export const JOURNAL_REL = '_MANIFEST/resonance-library.journal.ndjson';
const codeOf = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Le fichier de verrou est retiré même si l'outil sort par `process.exit`. */
export async function withLibraryLock<T>(root: string, label: string, action: () => Promise<T>): Promise<T> {
  const lock = await lockFile.acquireLibraryLock(root, label);
  const onExit = () => {
    try {
      if (JSON.parse(fs.readFileSync(lock.lockPath, 'utf8')).token === lock.token) fs.unlinkSync(lock.lockPath);
    } catch { /* déjà retiré, ou tenu par un autre : on n'y touche pas */ }
  };
  process.once('exit', onExit);
  try { return await action(); }
  finally { await lockFile.releaseLibraryLock(lock); process.removeListener('exit', onExit); }
}

/** Ajoute une ligne et attend qu'elle soit vraiment sur le disque. */
export async function appendDurable(file: string, entry: unknown): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const handle = await fsp.open(file, 'a');
  try {
    const before = (await handle.stat()).size;
    try { await handle.writeFile(JSON.stringify(entry) + '\n', 'utf8'); await handle.sync(); }
    catch (error) { await handle.truncate(before); await handle.sync(); throw error; }
  } finally { await handle.close(); }
}

/**
 * Déplace un fichier ordinaire vers un nom LIBRE. Même disque : lien physique,
 * sans recopie. Sinon copie exclusive, relue et comparée avant de retirer
 * l'original.
 */
export async function moveExclusive(from: string, to: string): Promise<void> {
  const st = await fsp.lstat(from);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error(`Fichier ordinaire attendu : ${from}`);
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try { await fsp.link(from, to); }
  catch (error) {
    if (codeOf(error) === 'EEXIST') throw error;
    await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    const [a, b] = [await fsp.readFile(from), await fsp.readFile(to)];
    if (!a.equals(b)) { await fsp.rm(to, { force: true }); throw new Error(`Copie différente, original conservé : ${from}`); }
  }
  await fsp.unlink(from);
}

/** Déplacement annoncé dans le journal avant, confirmé après. Après une
 * coupure, une ligne « prévu » sans « fait » dit exactement où regarder. */
export async function moveJournaled(root: string, journal: string, fromRel: string, toRel: string, extra: object = {}): Promise<void> {
  const base = { from: fromRel, to: toRel, at: new Date().toISOString(), ...extra };
  await appendDurable(journal, { ...base, state: 'prévu' });
  await moveExclusive(path.join(root, fromRel), path.join(root, toRel));
  await appendDurable(journal, { ...base, state: 'fait' });
}

/** Premier nom libre : ni sur le disque, ni déjà promis dans ce passage. */
export function freeRelName(root: string, dirRel: string, fileName: string, promised: Set<string>): string {
  const ext = path.extname(fileName), stem = fileName.slice(0, fileName.length - ext.length);
  for (let n = 1; ; n++) {
    const rel = `${dirRel.replace(/^\/|\/$/g, '')}/${stem}${n === 1 ? '' : `_${n}`}${ext}`;
    if (promised.has(rel.toLowerCase()) || fs.existsSync(path.join(root, rel))) continue;
    promised.add(rel.toLowerCase());
    return rel;
  }
}

export type ManifestEntry = Record<string, unknown>;
export const entryKey = (e: ManifestEntry) => `${String(e.path ?? '').replace(/^\//, '')}/${String(e.fileName ?? e.name ?? '')}`;

/** Catalogue + journal, tels que l'appli les lit. Une ligne abîmée arrête tout. */
export async function readManifest(root: string): Promise<{ entries: Map<string, ManifestEntry>; journalBytes: Buffer }> {
  const entries = new Map<string, ManifestEntry>();
  const read = async (rel: string) => {
    try { return await fsp.readFile(path.join(root, rel)); }
    catch (error) { if (codeOf(error) === 'ENOENT') return null; throw error; }
  };
  const snapshot = await read(SNAPSHOT_REL);
  let checkpoint: JournalCheckpoint | undefined;
  if (snapshot) {
    const parsed = JSON.parse(snapshot.toString('utf8'));
    if (!Array.isArray(parsed?.samples)) throw new Error('Manifeste invalide : aucune modification.');
    checkpoint = parsed.journalCheckpoint;
    for (const entry of parsed.samples) entries.set(entryKey(entry), entry);
  }
  const journalBytes = (await read(JOURNAL_REL)) ?? Buffer.alloc(0);
  const pending = new TextDecoder().decode(await journalAfterCheckpoint(journalBytes, checkpoint));
  for (const [i, line] of pending.split('\n').entries()) {
    if (!line.trim()) continue;
    let entry: unknown;
    try { entry = JSON.parse(line); } catch { entry = null; }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`Journal illisible à la ligne ${i + 1} : aucune modification.`);
    entries.set(entryKey(entry as ManifestEntry), entry as ManifestEntry);
  }
  return { entries, journalBytes };
}

/** Publie le catalogue d'un coup, puis retire le journal qu'il contient déjà.
 * Le catalogue retient ce qu'il a absorbé : une coupure entre les deux étapes
 * ne fait pas revenir d'anciennes lignes. */
export async function publishManifest(root: string, samples: ManifestEntry[], journalBytes: Buffer): Promise<void> {
  const target = path.join(root, SNAPSHOT_REL);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.part`;
  const value = {
    generatedAt: new Date().toISOString(), schemaVersion: 1,
    ...(journalBytes.length ? { journalCheckpoint: { bytes: journalBytes.length, sha256: sha256(journalBytes) } } : {}),
    samples,
  };
  try {
    const handle = await fsp.open(temp, 'wx');
    try { await handle.writeFile(JSON.stringify(value, null, 1)); await handle.sync(); } finally { await handle.close(); }
    await fsp.copyFile(target, `${target}.precedent`).catch((error) => { if (codeOf(error) !== 'ENOENT') throw error; });
    await fsp.rename(temp, target);
  } finally { await fsp.rm(temp, { force: true }); }
  await fsp.rm(path.join(root, JOURNAL_REL), { force: true });
}
