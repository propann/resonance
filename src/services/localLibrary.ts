/**
 * Working-folder access. Backed by the Electron fs bridge (`desktopFS`); every
 * path is relative to the folder the user chose and is jailed to it in the main
 * process. In a plain browser build the bridge is absent and
 * `supportsLocalLibrary()` returns false.
 *
 * Function signatures keep a leading `root` argument for source compatibility,
 * but the authoritative root lives in the main process — the argument is only
 * used for display.
 */
import { checkpointOf, journalAfterCheckpoint } from './manifestJournal';
import { desktopFS, isDesktop } from './desktopBridge';

/** @deprecated the root is now a plain path string. */
export type DirectoryHandle = string;
export type LibraryRoot = string;

export interface WorkFolderAudioFile {
  file: File;
  /** Path relative to the working folder; used only after a successful transfer. */
  sourcePath: string;
}

/** A source file seen on disk, without its bytes. */
export interface WorkFolderAudioEntry {
  /** Path relative to the working folder. */
  sourcePath: string;
  name: string;
  size: number;
  mtimeMs: number;
}

export const LIBRARY_FOLDERS = [
  '00_RECEPTION',
  '01_ONE_SHOTS/01_DRUMS',
  '01_ONE_SHOTS/01_DRUMS/01_KICKS',
  '01_ONE_SHOTS/01_DRUMS/02_SNARES',
  '01_ONE_SHOTS/01_DRUMS/03_HATS',
  '01_ONE_SHOTS/01_DRUMS/04_CLAPS',
  '01_ONE_SHOTS/01_DRUMS/05_CYMBALS',
  '01_ONE_SHOTS/01_DRUMS/06_PERCS',
  '01_ONE_SHOTS/02_BASS_808',
  '01_ONE_SHOTS/03_MELODIC',
  '01_ONE_SHOTS/04_VOCALS',
  '01_ONE_SHOTS/05_FX_TEXTURES',
  '01_ONE_SHOTS/06_KITS_MULTI',
  '01_ONE_SHOTS/07_A_VERIFIER',
  '02_LOOPS/01_DRUM_LOOPS',
  '02_LOOPS/02_MELODIC_LOOPS',
  '02_LOOPS/03_VOCAL_LOOPS',
  '02_LOOPS/04_TEXTURES',
  '03_HARDWARE/OP-1_DRUM_PATCHES',
  '_MANIFEST',
] as const;

const MANAGED_TOP_LEVEL_FOLDERS = new Set([
  '00_RECEPTION',
  '01_ONE_SHOTS',
  '02_LOOPS',
  '03_HARDWARE',
  '_MANIFEST',
]);

// N28 : périmètre canonique du manifeste = les espaces triés uniquement.
// 03_HARDWARE (packs OP-1/EP-133) et 00_RECEPTION (non traité) n'en font
// jamais partie — un rebuild ne doit ni promouvoir la réception, ni réinscrire
// les patches hardware comme des samples.
const LIBRARY_SCAN_TOP = ['01_ONE_SHOTS', '02_LOOPS'] as const;

/** Ce que l'explorateur montre : les espaces triés ET les sons des machines.
 * Lecture seule — le manifeste, lui, garde le périmètre de LIBRARY_SCAN_TOP. */
const LIBRARY_VIEW_TOP = [...LIBRARY_SCAN_TOP, '03_HARDWARE'] as const;

const AUDIO_FILE = /\.(wav|mp3|ogg|flac|aif|aiff|m4a|webm)$/i;

// --- path helpers ------------------------------------------------------------

const j = (...parts: Array<string | undefined>): string =>
  parts
    .filter((p): p is string => !!p)
    .join('/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\//, '');

const baseName = (p: string): string => p.split('/').filter(Boolean).pop() ?? p;

/** Last path segment of a root, for display (handles both slash styles). */
export const folderDisplayName = (root: string): string =>
  root.split(/[/\\]/).filter(Boolean).pop() ?? root;
const dirName = (p: string): string => p.split('/').filter(Boolean).slice(0, -1).join('/');

async function bytesToFile(rel: string, expectedRoot?: string): Promise<File> {
  const fs = desktopFS();
  const buf = await fs.readFile(rel, expectedRoot);
  const stat = await fs.stat(rel, expectedRoot);
  return new File([buf], baseName(rel), { lastModified: stat.mtimeMs || Date.now() });
}

function cleanFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'sample.wav';
}

// --- root selection & restore ---------------------------------------------------

export function supportsLocalLibrary(): boolean {
  return isDesktop();
}

export async function ensureLibraryStructure(_root?: LibraryRoot): Promise<void> {
  const fs = desktopFS();
  for (const folder of LIBRARY_FOLDERS) await fs.mkdirp(folder);
}

export async function chooseLibraryRoot(): Promise<LibraryRoot> {
  if (!isDesktop()) throw new Error('Application de bureau requise pour choisir un dossier de travail.');
  const root = await desktopFS().pickRoot();
  if (!root) throw new DOMException('Sélection annulée', 'AbortError');
  await ensureLibraryStructure();
  return root;
}

export async function restoreLibraryRoot(): Promise<LibraryRoot | null> {
  if (!isDesktop()) return null;
  let saved: unknown;
  try {
    saved = await desktopFS().getSetting('libraryRoot');
  } catch (error) {
    console.error('[library] could not read the saved work folder', error);
    return null;
  }
  if (typeof saved !== 'string' || !saved) return null;

  let adopted: LibraryRoot | null = null;
  try {
    adopted = await desktopFS().setRoot(saved);
  } catch (error) {
    console.error('[library] saved work folder could not be re-adopted:', saved, error);
    return null;
  }
  if (!adopted) {
    console.warn('[library] saved work folder no longer exists:', saved);
    return null;
  }

  // Best-effort — a read-only or partially-populated folder should still open.
  try {
    await ensureLibraryStructure();
  } catch (error) {
    console.warn('[library] could not ensure the folder structure (read-only?)', error);
  }
  return adopted;
}

/** Re-point the main process at a root the caller already has (e.g. from the curator). */
export async function adoptLibraryRoot(root: LibraryRoot): Promise<LibraryRoot | null> {
  if (!isDesktop()) return null;
  return desktopFS().setRoot(root);
}

/** The sample id the user last worked on — restored on the next launch. */
export async function getLastSampleId(): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    const v = await desktopFS().getSetting('lastSampleId');
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

export function setLastSampleId(id: string | null): void {
  if (!isDesktop()) return;
  void desktopFS().setSetting('lastSampleId', id).catch(() => undefined);
}

/**
 * Watch the working folder for changes. Returns a cleanup function.
 * No-op in the browser build.
 */
export function watchWorkFolder(onChange: () => void): () => void {
  if (!isDesktop()) return () => undefined;
  const fs = desktopFS();
  const unsub = fs.onChange(onChange);
  void fs.watchStart();
  return () => {
    unsub();
    void fs.watchStop();
  };
}

// --- writing --------------------------------------------------------------------

/**
 * Names already taken in a destination folder, so a free name is found in
 * memory instead of one `stat` per candidate. Probing `name_2`, `name_3`, …
 * over IPC cost hundreds of round-trips per file once a folder held many
 * variants of the same generated name — it was the ingest's real bottleneck.
 */
const takenNamesByDir = new Map<string, Set<string>>();

/** Drop the cached listings; call it when a batch of writes starts. */
export function resetDirectoryNameCache(): void {
  takenNamesByDir.clear();
}

async function takenNames(dirRel: string, root?: LibraryRoot): Promise<Set<string>> {
  const cacheKey = JSON.stringify([root ?? null, dirRel]);
  const cached = takenNamesByDir.get(cacheKey);
  if (cached) return cached;
  // Names only: the destination folders hold hundreds of samples, and their
  // sizes are of no use here.
  const entries = await desktopFS().readDir(dirRel, { stats: false, expectedRoot: root }).catch(() => []);
  const names = new Set(entries.map((entry) => entry.name.toLowerCase()));
  takenNamesByDir.set(cacheKey, names);
  return names;
}

async function uniqueFileName(dirRel: string, desiredName: string, root?: LibraryRoot): Promise<string> {
  const fs = desktopFS();
  const clean = cleanFileName(desiredName);
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';

  const taken = await takenNames(dirRel, root);
  let candidate = clean;
  let index = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${stem}_${index++}${ext}`;
  }

  // The listing can be stale (a file added behind our back): confirm the one
  // name we settled on, and only then walk forward. Overwriting a file the
  // user just dropped is exactly what must never happen.
  while ((await fs.stat(j(dirRel, candidate), root)).exists) {
    taken.add(candidate.toLowerCase());
    candidate = `${stem}_${index++}${ext}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Ensures a managed subfolder exists and returns its relative path. */
export async function getDirectoryForPath(root: LibraryRoot, relPath: string): Promise<string> {
  const rel = j(relPath);
  await desktopFS().mkdirp(rel, root);
  return rel;
}

/**
 * Claim a free name in `dirRel` without writing anything. Lets a batch decide
 * every destination name first (cheap, sequential) and then write the files in
 * parallel without two of them racing for the same name.
 */
export async function reserveUniqueFileName(dirRel: string, fileName: string, root?: LibraryRoot): Promise<string> {
  return uniqueFileName(dirRel, fileName, root);
}

/** Write one blob to an already-reserved path. */
export async function writeFileAt(relPath: string, contents: Blob, root?: LibraryRoot): Promise<void> {
  const fs = desktopFS(), bytes = await contents.arrayBuffer();
  const ok = fs.writeFileExclusive ? await fs.writeFileExclusive(j(relPath), bytes, root) : await fs.writeFile(j(relPath), bytes, root);
  if (!ok) throw new Error('Écriture de source refusée.');
}

/**
 * Run `task` over `items` with at most `limit` in flight. Disk writes spend
 * their time waiting (IPC, the OS, the antivirus), so overlapping them is what
 * makes a batch land in seconds instead of minutes.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  task: (item: T, index: number) => Promise<void>
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) {
      await task(items[index], index);
    }
  };
  const results = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
  if (failed) throw failed.reason;
}

export async function writeUniqueFile(dirRel: string, fileName: string, contents: Blob, root?: LibraryRoot): Promise<string> {
  const name = await uniqueFileName(dirRel, fileName, root);
  await writeFileAt(j(dirRel, name), contents, root);
  return name;
}

export async function archiveIncomingFiles(root: LibraryRoot, files: File[]): Promise<string[]> {
  await desktopFS().mkdirp('00_RECEPTION', root);
  const written: string[] = [];
  for (const file of files) written.push(await writeUniqueFile('00_RECEPTION', file.name, file, root));
  return written;
}

// --- reading ------------------------------------------------------------------

/**
 * Metadata for every audio file anywhere in the working folder, skipping the
 * managed output areas (but keeping 00_RECEPTION). Directory listings only —
 * no file bytes are read, so this stays cheap enough for the background scan
 * even with hundreds of files waiting in 00_RECEPTION.
 */
export interface WorkFolderScan {
  entries: WorkFolderAudioEntry[];
  /** The walk stopped at `limit`: more files are waiting behind these. */
  truncated: boolean;
}

/**
 * Walk the drop zones for audio files, newest folder listings only — no file
 * bytes. `limit` stops the walk early, which matters: a working folder can
 * hold tens of thousands of files waiting in 00_RECEPTION, and a full walk of
 * those takes ~20 s. Ingestion works one batch at a time, so it only ever
 * needs the head of the list.
 */
export async function scanWorkFolderAudioEntries(
  root?: LibraryRoot,
  limit: number = Number.POSITIVE_INFINITY
): Promise<WorkFolderScan> {
  const fs = desktopFS();
  const out: WorkFolderAudioEntry[] = [];
  let truncated = false;

  // Breadth-first, on purpose: what the user just dropped at the top of the
  // folder is ingested before the depths of a sub-folder holding 40 000 files.
  // Depth-first meant a big "A_TRIER" swallowed every batch while the files in
  // plain sight never moved.
  const queue: string[] = [''];
  while (queue.length > 0 && out.length < limit) {
    const rel = queue.shift()!;
    // Names only: a drop folder can hold tens of thousands of files, and one
    // stat per entry there costs more than the whole rest of the scan.
    const entries = await fs.readDir(rel || '.', { stats: false, expectedRoot: root }).catch(() => []);
    for (const entry of entries) {
      const childRel = j(rel, entry.name);
      if (entry.isFile && AUDIO_FILE.test(entry.name)) {
        if (out.length >= limit) {
          truncated = true;
          break;
        }
        out.push({ sourcePath: childRel, name: entry.name, size: 0, mtimeMs: 0 });
      } else if (entry.isDir) {
        if (!rel && MANAGED_TOP_LEVEL_FOLDERS.has(entry.name) && entry.name !== '00_RECEPTION') continue;
        queue.push(childRel);
      }
    }
  }
  if (queue.length > 0) truncated = true;

  // Size and mtime make the entry key, so they are read for the handful of
  // entries that survive the limit — not for the whole backlog.
  await Promise.all(
    out.map(async (entry) => {
      const stat = await fs.stat(entry.sourcePath).catch(() => null);
      if (stat) {
        entry.size = stat.size;
        entry.mtimeMs = stat.mtimeMs;
      }
    })
  );
  return { entries: out, truncated };
}

/** Every audio file waiting in the drop zones. Prefer the bounded scan above. */
export async function listWorkFolderAudioEntries(
  root?: LibraryRoot
): Promise<WorkFolderAudioEntry[]> {
  return (await scanWorkFolderAudioEntries(root)).entries;
}

/** Stable identity of a source file: path + size + mtime. */
export const workFolderEntryKey = (entry: {
  sourcePath: string;
  size: number;
  mtimeMs: number;
}): string => `${entry.sourcePath}:${entry.size}:${entry.mtimeMs}`;

/**
 * Read the bytes of already-listed entries. Call it on the entries you are
 * about to hand to curation, never on a whole folder listing.
 */
/** Disk reads in flight at once: enough to keep the IPC bridge busy. */
const READ_CONCURRENCY = 8;

export async function readWorkFolderAudioFiles(
  entries: WorkFolderAudioEntry[]
): Promise<WorkFolderAudioFile[]> {
  const fs = desktopFS();
  const out: WorkFolderAudioFile[] = new Array(entries.length);
  let next = 0;

  const worker = async (): Promise<void> => {
    for (let index = next++; index < entries.length; index = next++) {
      const entry = entries[index];
      try {
        const buf = await fs.readFile(entry.sourcePath);
        out[index] = {
          file: new File([buf], entry.name, { lastModified: entry.mtimeMs }),
          sourcePath: entry.sourcePath,
        };
      } catch {
        // The listing is a snapshot: a file can be gone by the time we read it
        // (a previous batch just filed it). Skip it, never fail the batch.
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(READ_CONCURRENCY, entries.length) }, () => worker())
  );
  return out.filter(Boolean);
}

export async function readLibraryAudioFile(root: LibraryRoot, relativePath: string): Promise<File> {
  return bytesToFile(j(relativePath), root);
}

/** Size and date of a library file, or `undefined` when it is not there. */
export async function statLibraryFile(root: LibraryRoot, relativePath: string): Promise<{ size: number; mtimeMs: number } | undefined> {
  const { exists, isFile, size, mtimeMs } = await desktopFS().stat(j(relativePath), root);
  return exists && isFile ? { size, mtimeMs } : undefined;
}

export interface LibraryScanResult {
  totalSamples: number;
  folderCounts: Record<string, number>;
  /** Chemin relatif de chaque son réellement présent. */
  files: string[];
  /** Dossiers illisibles : on ne peut rien conclure sur ce qu'ils contiennent. */
  unreadable: string[];
}

export async function scanManagedLibrary(root: LibraryRoot): Promise<LibraryScanResult> {
  const fs = desktopFS();
  const folderCounts: Record<string, number> = {};
  const files: string[] = [];
  const unreadable: string[] = [];
  let totalSamples = 0;

  // Le scan ne compte que des noms : `stats: false` épargne un fs.stat par
  // fichier (74 000 appels séquentiels sur une grosse bibliothèque), et les
  // sous-dossiers se parcourent en parallèle — le disque local s'en nourrit.
  const scan = async (rel: string): Promise<number> => {
    let entries;
    try {
      entries = await fs.readDir(rel, { stats: false, expectedRoot: root });
    } catch (error) {
      // Une autre bibliothèque a été ouverte entre-temps : ce parcours ne vaut plus rien.
      if (/biblioth.que chang/.test(String(error))) throw error;
      unreadable.push(rel);
      return 0;
    }
    let count = 0;
    const subDirs: string[] = [];
    for (const entry of entries) {
      if (entry.isFile && AUDIO_FILE.test(entry.name)) {
        count++;
        files.push(j(rel, entry.name));
      } else if (entry.isDir) subDirs.push(entry.name);
    }
    const subCounts = await Promise.all(subDirs.map((name) => scan(j(rel, name))));
    for (const c of subCounts) count += c;
    folderCounts[rel] = count;
    return count;
  };

  for (const top of LIBRARY_VIEW_TOP) {
    totalSamples += await scan(top);
  }
  return { totalSamples, folderCounts, files, unreadable };
}

/** One audio file sitting in the managed library folders. */
export interface ManagedLibraryFile {
  /** Path relative to the working folder, e.g. `01_ONE_SHOTS/01_DRUMS/kick.wav`. */
  relPath: string;
  name: string;
  size: number;
  mtimeMs: number;
}

/** Every audio file the library actually holds, listings only (no bytes). */
export async function listManagedLibraryFiles(root?: LibraryRoot): Promise<ManagedLibraryFile[]> {
  const fs = desktopFS();
  const out: ManagedLibraryFile[] = [];

  const walk = async (rel: string): Promise<void> => {
    let entries;
    try {
      entries = await fs.readDir(rel, { expectedRoot: root });
    } catch (error) {
      if (/biblioth.que chang/.test(String(error))) throw error;
      return;
    }
    for (const entry of entries) {
      const childRel = j(rel, entry.name);
      if (entry.isFile && AUDIO_FILE.test(entry.name)) {
        out.push({ relPath: childRel, name: entry.name, size: entry.size, mtimeMs: entry.mtimeMs });
      } else if (entry.isDir) {
        await walk(childRel);
      }
    }
  };

  for (const top of LIBRARY_SCAN_TOP) await walk(top);
  return out;
}

/**
 * Move a library file into another managed folder, keeping its name unless the
 * destination already holds one: `Kick_01.wav` landing next to an existing
 * `Kick_01.wav` becomes `Kick_01_2.wav`. A bare rename overwrites the file
 * that was already there — on Windows as much as anywhere else — and the
 * sound it held is gone. Returns the path the file now has.
 */
export async function moveLibraryFileInto(
  fromRel: string,
  targetDirRel: string,
  name: string,
  root?: LibraryRoot
): Promise<string> {
  const fs = desktopFS();
  const dir = j(targetDirRel);
  await fs.mkdirp(dir, root);
  const finalName = await uniqueFileName(dir, name, root);
  const toRel = j(dir, finalName);
  if (fs.moveFileExclusive) {
    if (!(await fs.moveFileExclusive(j(fromRel), toRel, root))) throw new Error('Déplacement refusé.');
  } else await fs.rename(j(fromRel), toRel);
  return toRel;
}

/**
 * Read the first `bytes` of a library file. Falls back to the whole file when
 * the bridge is too old to slice.
 */
export async function readLibraryFileHead(relPath: string, bytes: number): Promise<Blob> {
  const fs = desktopFS();
  const rel = j(relPath);
  if (fs.readFilePart) return new Blob([await fs.readFilePart(rel, 0, bytes)]);
  return new Blob([await fs.readFile(rel)]);
}

/** Read one library file's bytes for hashing. */
export async function readLibraryFileBlob(relPath: string, root?: LibraryRoot): Promise<Blob> {
  return new Blob([await desktopFS().readFile(j(relPath), root)]);
}

// --- deletion / cleanup -----------------------------------------------------

export async function removeWorkFolderFiles(root: LibraryRoot, sourcePaths: string[]): Promise<number> {
  const fs = desktopFS();
  let removed = 0;
  for (const sourcePath of new Set(sourcePaths)) {
    const rel = j(sourcePath);
    try {
      if (await fs.remove(rel, root)) removed++; else continue;
    } catch {
      continue;
    }
    // Prune now-empty, non-managed parent folders. Emptiness is asked for
    // directly: listing the parent meant walking every sibling file, which on
    // a 40 000-file drop folder made each deletion take seconds.
    let parent = dirName(rel);
    while (parent && !MANAGED_TOP_LEVEL_FOLDERS.has(parent.split('/')[0])) {
      const empty = fs.isDirEmpty
        ? await fs.isDirEmpty(parent).catch(() => false)
        : (await fs.readDir(parent, { stats: false }).catch(() => [{ name: '' }])).length === 0;
      if (!empty) break;
      const removedParent = fs.removeEmptyDir ? await fs.removeEmptyDir(parent, root).catch(() => false) : await fs.remove(parent, root).catch(() => false);
      if (!removedParent) break;
      parent = dirName(parent);
    }
  }
  return removed;
}

/**
 * Auto-curation only: take the sources out of the drop folder once their filed
 * version is checked.
 *
 * The filed WAV is a *derivative* (rate, level, trimmed silence): the original
 * is moved to `_MANIFEST/masters`, never deleted (E16). Only a source whose
 * exact bytes were filed can go, since nothing would be lost.
 */
export async function retireWorkFolderSources(
  root: LibraryRoot,
  sources: ReadonlyMap<string, { sha: string; identicalCopy: boolean }>
): Promise<number> {
  const fs = desktopFS();
  let retired = 0;
  for (const [source, { sha, identicalCopy }] of sources) {
    const from = j(source);
    try {
      if (identicalCopy) {
        if (await fs.removeFileIfSha256?.(from, sha, root)) retired++;
        continue;
      }
      const master = `_MANIFEST/masters/${sha.slice(0, 12)}_${from.split('/').pop()}`;
      if ((await fs.stat(master, root)).exists) {
        const kept = await hashFileContent(await readLibraryFileBlob(master, root));
        if (kept === sha && (await fs.removeFileIfSha256?.(from, sha, root))) retired++;
        continue;
      }
      if ((await hashFileContent(await readLibraryFileBlob(from, root))) !== sha) continue;
      if (await fs.rename(from, master, root)) retired++;
    } catch { /* Source changed/inaccessible: leave it where it is. */ }
  }
  return retired;
}

/**
 * Remove samples from the work folder and prune their manifest entries — the
 * same contract the de-duplication tool applies to the copies it drops.
 */
export async function deleteLibrarySamples(
  root: LibraryRoot,
  relPaths: string[]
): Promise<{ removedFiles: number; prunedEntries: number }> {
  if (relPaths.length === 0) return { removedFiles: 0, prunedEntries: 0 };
  const lease = await acquireLibraryMutation(root);
  try {
    const manifest = await readLibraryManifest(root);
    const removedFiles = await removeWorkFolderFiles(root, [...new Set(relPaths)]);
    const doomed = new Set<string>();
    for (const rel of new Set(relPaths)) if (!(await desktopFS().stat(rel, root)).exists) doomed.add(rel);
    const kept = manifest.filter((entry) => !doomed.has(`${String(entry.path ?? '').replace(/^\//, '')}/${String(entry.fileName ?? entry.name ?? '')}`));
    const prunedEntries = manifest.length - kept.length;
    if (prunedEntries > 0) await replaceLibraryManifest(root, kept, lease);
    return { removedFiles, prunedEntries };
  } finally { await releaseLibraryMutation(lease); }
}

/**
 * Remove the folders left standing empty once their sounds have been filed.
 *
 * `00_RECEPTION` is walked too, and that is the point: a pack dropped there
 * ends up with every file transferred and a tree of empty directories behind
 * it, which reads as work still to do. The reception folder itself is spared,
 * along with every other folder the library creates at startup — they are
 * expected to be there whether or not they hold anything.
 */
export async function removeEmptyManagedFolders(root: LibraryRoot): Promise<number> {
  const fs = desktopFS();
  const protectedFolders = new Set<string>(LIBRARY_FOLDERS);
  let removed = 0;

  const clean = async (rel: string): Promise<boolean> => {
    let entries;
    try {
      entries = await fs.readDir(rel);
    } catch {
      return false;
    }
    let hasEntries = false;
    for (const entry of entries) {
      if (entry.isFile) {
        hasEntries = true;
        continue;
      }
      const childRel = j(rel, entry.name);
      const childEmpty = await clean(childRel);
      if (childEmpty && !protectedFolders.has(childRel)) {
        const removedChild = fs.removeEmptyDir ? await fs.removeEmptyDir(childRel, root).catch(() => false) : await fs.remove(childRel, root).catch(() => false);
        if (removedChild) removed++; else hasEntries = true;
      } else {
        hasEntries = true;
      }
    }
    return !hasEntries;
  };

  for (const top of ['00_RECEPTION', '01_ONE_SHOTS', '02_LOOPS', '03_HARDWARE']) await clean(top);
  return removed;
}

// --- manifest & settings (_MANIFEST/*.json) --------------------------------

const MANIFEST_FILE = '_MANIFEST/resonance-library.json';

/**
 * A work folder's manifest is a snapshot + append-only journal. The cache is
 * scoped to the authorized root and invalidated by external file changes.
 * Operations are serialized because the renderer shares a single bridge root.
 */
const MANIFEST_JOURNAL = '_MANIFEST/resonance-library.journal.ndjson';
const JOURNAL_COMPACT_THRESHOLD = 5000;
const manifestKey = (sample: Record<string, unknown>): string =>
  `${sample.path || ''}/${sample.fileName || sample.name || ''}`;

export interface LibraryMutationLease { root: LibraryRoot; token?: string; }
export async function acquireLibraryMutation(root: LibraryRoot): Promise<LibraryMutationLease> {
  const fs = desktopFS();
  return { root, token: fs.lockLibraryMutation ? await fs.lockLibraryMutation(root) : undefined };
}
export async function releaseLibraryMutation(lease: LibraryMutationLease): Promise<void> {
  if (lease.token && !(await desktopFS().unlockLibraryMutation?.(lease.token))) throw new Error('Verrou bibliothèque non libéré.');
}
async function usingMutationLease<T>(root: LibraryRoot, held: LibraryMutationLease | undefined, action: () => Promise<T>): Promise<T> {
  if (held) {
    if (held.root !== root) throw new Error('Verrou d’une autre bibliothèque.');
    return action();
  }
  const lease = await acquireLibraryMutation(root);
  try { return await action(); } finally { await releaseLibraryMutation(lease); }
}

type ManifestState = {
  root: LibraryRoot;
  index: Map<string, Record<string, unknown>>;
  journalEntryCount: number;
  stamp: string;
};
let manifestState: ManifestState | null = null;
let manifestQueue: Promise<void> = Promise.resolve();
function withManifest<T>(action: () => Promise<T>): Promise<T> {
  const task = manifestQueue.then(action);
  manifestQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function manifestStamp(root: LibraryRoot) {
  const fs = desktopFS();
  const [snapshot, journal] = await Promise.all([
    fs.stat(MANIFEST_FILE, root), fs.stat(MANIFEST_JOURNAL, root),
  ]);
  const stamp = JSON.stringify([snapshot.exists, snapshot.size, snapshot.mtimeMs, journal.exists, journal.size, journal.mtimeMs]);
  return { stamp, snapshot, journal };
}

type Snapshot = { samples: Array<Record<string, unknown>>; checkpoint?: unknown };
async function readSnapshot(root: LibraryRoot, exists: boolean): Promise<Snapshot> {
  if (!exists) return { samples: [] };
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(await desktopFS().readFile(MANIFEST_FILE, root)));
    if (!parsed || typeof parsed !== 'object' || !('samples' in parsed) || !Array.isArray(parsed.samples)) throw new Error('schema');
    if (parsed.samples.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) throw new Error('entrée');
    return { samples: parsed.samples as Snapshot['samples'], checkpoint: 'journalCheckpoint' in parsed ? parsed.journalCheckpoint : undefined };
  } catch {
    throw new Error('Manifeste illisible ou dossier changé : aucune réécriture autorisée.');
  }
}

async function readJournalSamples(root: LibraryRoot, exists: boolean, checkpoint?: unknown): Promise<Array<Record<string, unknown>>> {
  if (!exists) return [];
  const text = new TextDecoder().decode(
    await journalAfterCheckpoint(new Uint8Array(await desktopFS().readFile(MANIFEST_JOURNAL, root)), checkpoint)
  );
  const entries: Array<Record<string, unknown>> = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    try {
      const entry: unknown = JSON.parse(line);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('entrée');
      entries.push(entry as Record<string, unknown>);
    } catch { throw new Error(`Journal de manifeste illisible à la ligne ${index + 1} : aucune réécriture autorisée.`); }
  }
  return entries;
}

async function loadManifestState(root: LibraryRoot): Promise<ManifestState> {
  const before = await manifestStamp(root);
  if (manifestState?.root === root && manifestState.stamp === before.stamp) return manifestState;
  const snapshot = await readSnapshot(root, before.snapshot.exists);
  const journal = await readJournalSamples(root, before.journal.exists, snapshot.checkpoint);
  const after = await manifestStamp(root);
  if (before.stamp !== after.stamp) throw new Error('Manifeste modifié pendant sa lecture : relancez le contrôle.');
  const index = new Map<string, Record<string, unknown>>();
  for (const entry of snapshot.samples) index.set(manifestKey(entry), entry);
  for (const entry of journal) index.set(manifestKey(entry), entry);
  return (manifestState = { root, index, journalEntryCount: journal.length, stamp: after.stamp });
}

/** The snapshot is published before the journal is dropped, and remembers the
 * journal it absorbed: an interruption in between never revives old rows. */
async function compactManifest(root: LibraryRoot, index: Map<string, Record<string, unknown>>): Promise<ManifestState> {
  const fs = desktopFS();
  const journalCheckpoint = (await fs.stat(MANIFEST_JOURNAL, root)).exists
    ? await checkpointOf(new Uint8Array(await fs.readFile(MANIFEST_JOURNAL, root))) : undefined;
  const value = new TextEncoder().encode(JSON.stringify({ generatedAt: new Date().toISOString(), schemaVersion: 1, journalCheckpoint, samples: [...index.values()] }, null, 2));
  if (!(await fs.mkdirp(dirName(MANIFEST_FILE), root))) throw new Error('Dossier du manifeste non créé.');
  // The new desktop bridge publishes the snapshot atomically. Legacy test
  // bridges keep the old write method for backward compatibility only.
  const written = fs.writeFileAtomic ? await fs.writeFileAtomic(MANIFEST_FILE, value, root) : await fs.writeFile(MANIFEST_FILE, value, root);
  if (!written) throw new Error('Écriture du manifeste refusée.');
  if (!(await fs.remove(MANIFEST_JOURNAL, root))) throw new Error('Journal du manifeste non retiré : réessayez, les données restent présentes.');
  const stamp = (await manifestStamp(root)).stamp;
  return (manifestState = { root, index, journalEntryCount: 0, stamp });
}

/** Add/update records only after all corresponding bytes are written. */
export async function writeLibraryManifest(root: LibraryRoot, samples: Array<Record<string, unknown>>, held?: LibraryMutationLease): Promise<void> {
  if (samples.length === 0) return;
  return withManifest(() => usingMutationLease(root, held, async () => {
    try {
      const state = await loadManifestState(root);
      const fs = desktopFS();
      if (fs.appendFile) {
        const bytes = new TextEncoder().encode(`${samples.map((sample) => JSON.stringify(sample)).join('\n')}\n`);
        if (!(await fs.appendFile(MANIFEST_JOURNAL, bytes, root))) throw new Error('Journal non écrit : sources conservées.');
        for (const sample of samples) state.index.set(manifestKey(sample), sample);
        state.journalEntryCount += samples.length;
        state.stamp = (await manifestStamp(root)).stamp;
        if (state.journalEntryCount >= JOURNAL_COMPACT_THRESHOLD) await compactManifest(root, state.index);
      } else {
        const next = new Map(state.index);
        for (const sample of samples) next.set(manifestKey(sample), sample);
        await compactManifest(root, next);
      }
    } catch (error) { manifestState = null; throw error; }
  }));
}

export async function readLibraryManifest(root: LibraryRoot): Promise<Array<Record<string, unknown>>> {
  return withManifest(async () => [...(await loadManifestState(root)).index.values()]);
}

/** Replace precisely, only if the previous manifest is readable. */
export async function replaceLibraryManifest(root: LibraryRoot, samples: Array<Record<string, unknown>>, held?: LibraryMutationLease): Promise<void> {
  return withManifest(() => usingMutationLease(root, held, async () => {
    try {
      await loadManifestState(root);
      const index = new Map<string, Record<string, unknown>>();
      for (const sample of samples) index.set(manifestKey(sample), sample);
      await compactManifest(root, index);
    } catch (error) { manifestState = null; throw error; }
  }));
}

/** Ce qu'on peut encore lire d'un catalogue abîmé, sans rien modifier. */
export interface RecoveredManifest { entries: Array<Record<string, unknown>>; damaged: number }
async function readRecoverable(root: LibraryRoot): Promise<RecoveredManifest> {
  const stat = await manifestStamp(root);
  let damaged = 0;
  let snapshot: Snapshot = { samples: [] };
  try { snapshot = await readSnapshot(root, stat.snapshot.exists); } catch { damaged++; }
  const index = new Map(snapshot.samples.map((entry) => [manifestKey(entry), entry]));
  if (stat.journal.exists) {
    const bytes = new Uint8Array(await desktopFS().readFile(MANIFEST_JOURNAL, root));
    for (const line of new TextDecoder().decode(await journalAfterCheckpoint(bytes, snapshot.checkpoint)).split('\n')) {
      if (!line.trim()) continue;
      try {
        const entry: unknown = JSON.parse(line);
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('entrée');
        index.set(manifestKey(entry as Record<string, unknown>), entry as Record<string, unknown>);
      } catch { damaged++; }
    }
  }
  return { entries: [...index.values()], damaged };
}
export const readRecoverableManifest = (root: LibraryRoot): Promise<RecoveredManifest> => withManifest(() => readRecoverable(root));

/** Réparation : les anciens fichiers, même abîmés, sont copiés avant d'être
 * remplacés. `build` reçoit ce qui a pu être relu. */
export async function repairLibraryManifest(
  root: LibraryRoot,
  build: (recovered: RecoveredManifest) => Array<Record<string, unknown>>
): Promise<string | null> {
  return withManifest(() => usingMutationLease(root, undefined, async () => {
    manifestState = null;
    const fs = desktopFS();
    const samples = build(await readRecoverable(root));
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let backup: string | null = null;
    for (const file of [MANIFEST_FILE, MANIFEST_JOURNAL]) {
      if (!(await fs.stat(file, root)).exists) continue;
      const copy = `_MANIFEST/sauvegardes/${stamp}/${baseName(file)}`;
      const bytes = new Uint8Array(await fs.readFile(file, root));
      const written = fs.writeFileExclusive ? await fs.writeFileExclusive(copy, bytes, root) : await fs.writeFile(copy, bytes, root);
      if (!written) throw new Error('Sauvegarde refusée : catalogue inchangé.');
      backup = `_MANIFEST/sauvegardes/${stamp}`;
    }
    await compactManifest(root, new Map(samples.map((sample) => [manifestKey(sample), sample])));
    return backup;
  }));
}

/** Enregistre un choix de l'utilisateur (favori, découpe…) pour un son. */
export async function updateLibraryEntry(root: LibraryRoot, relPath: string, patch: Record<string, unknown>, fallback: Record<string, unknown>): Promise<void> {
  const entries = await readLibraryManifest(root);
  const wanted = relPath.toLowerCase();
  const current = entries.find((entry) => manifestKey(entry).replace(/^\//, '').toLowerCase() === wanted);
  await writeLibraryManifest(root, [{ ...(current ?? fallback), ...patch }]);
}

/** A renamed or re-downloaded source with identical bytes is still a duplicate. */
export async function getLibraryContentHashes(root: LibraryRoot): Promise<Set<string>> {
  return withManifest(async () => {
    const hashes = new Set<string>();
    for (const entry of (await loadManifestState(root)).index.values()) {
      if (typeof entry.contentHash === 'string') hashes.add(entry.contentHash);
    }
    return hashes;
  });
}

/** SHA-256 of the source bytes, as hex. Identity of the audio on disk. */
export async function hashFileContent(file: Blob): Promise<string | undefined> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch (error) {
    console.error('[library] hachage impossible', error);
    return undefined;
  }
}

export async function getProcessedSourceFingerprints(root: LibraryRoot): Promise<Set<string>> {
  return withManifest(async () => {
    const fingerprints = new Set<string>();
    for (const entry of (await loadManifestState(root)).index.values()) {
      if (typeof entry.sourceFingerprint === 'string') fingerprints.add(entry.sourceFingerprint);
    }
    return fingerprints;
  });
}
