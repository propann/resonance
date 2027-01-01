/**
 * Library de-duplication: finds files whose bytes are identical, keeps one
 * copy of each and removes the rest (with the matching manifest entries).
 *
 * Only files that share a size can possibly be duplicates, so hashing is
 * limited to those groups — a 500-file library usually means hashing a few
 * dozen files instead of all of them. Nothing is deleted by the scan; removal
 * is a separate, explicit step.
 */
import {
  acquireLibraryMutation,
  hashFileContent,
  listManagedLibraryFiles,
  readLibraryFileBlob,
  readLibraryFileHead,
  readLibraryManifest,
  releaseLibraryMutation,
  removeWorkFolderFiles,
  replaceLibraryManifest,
  runWithConcurrency,
  writeLibraryManifest,
  type LibraryMutationLease,
  type LibraryRoot,
  type ManagedLibraryFile,
} from './localLibrary';

/** Files hashed at once during a de-duplication scan. */
const HASH_CONCURRENCY = 8;
/** Bytes read to fingerprint a file before deciding to read it whole. */
const HEAD_BYTES = 64 * 1024;

export interface DuplicateGroup {
  hash: string;
  /** The copy that stays. */
  keep: ManagedLibraryFile;
  /** The copies to remove. */
  duplicates: ManagedLibraryFile[];
}

export interface DedupeScan {
  groups: DuplicateGroup[];
  /** Files examined in total. */
  scanned: number;
  /** Files whose bytes had to be read. */
  hashed: number;
  /** Bytes reclaimed if every duplicate is removed. */
  reclaimedBytes: number;
}

/** Files grouped by exact size; a group of one cannot hold a duplicate. */
export function groupBySize(files: ManagedLibraryFile[]): ManagedLibraryFile[][] {
  const bySize = new Map<number, ManagedLibraryFile[]>();
  for (const file of files) {
    const bucket = bySize.get(file.size);
    if (bucket) bucket.push(file);
    else bySize.set(file.size, [file]);
  }
  return [...bySize.values()].filter((bucket) => bucket.length > 1);
}

const stemOf = (name: string): string => name.replace(/\.[^/.]+$/, '');

/**
 * True when this copy only exists because its name was taken: dropping a
 * trailing `_2`/`_3` lands exactly on another file of the same group. Checking
 * against the group matters — a trailing number is usually a BPM
 * (`..._Drumloop_Cmaj_171.wav`), not a collision suffix.
 */
export function isCollisionCopy(file: ManagedLibraryFile, group: ManagedLibraryFile[]): boolean {
  const match = stemOf(file.name).match(/^(.*)_(\d{1,2})$/);
  if (!match) return false;
  return group.some((other) => other.relPath !== file.relPath && stemOf(other.name) === match[1]);
}

/**
 * Which copy survives: never one that was pushed aside by a name collision,
 * then the oldest file, then the shortest name. Deterministic, so a scan run
 * twice proposes the same thing.
 */
export function pickKeeper(files: ManagedLibraryFile[]): ManagedLibraryFile {
  const byAge = (a: ManagedLibraryFile, b: ManagedLibraryFile) =>
    a.mtimeMs - b.mtimeMs ||
    stemOf(a.name).length - stemOf(b.name).length ||
    a.relPath.localeCompare(b.relPath);
  const originals = files.filter((file) => !isCollisionCopy(file, files));
  return [...(originals.length > 0 ? originals : files)].sort(byAge)[0];
}

/** Split one same-size bucket into duplicate groups, by content hash. */
export function groupByHash(
  hashes: Map<string, string>,
  bucket: ManagedLibraryFile[]
): DuplicateGroup[] {
  const byHash = new Map<string, ManagedLibraryFile[]>();
  for (const file of bucket) {
    const hash = hashes.get(file.relPath);
    if (!hash) continue;
    const group = byHash.get(hash);
    if (group) group.push(file);
    else byHash.set(hash, [file]);
  }
  return [...byHash.entries()]
    .filter(([, files]) => files.length > 1)
    .map(([hash, files]) => {
      const keep = pickKeeper(files);
      return { hash, keep, duplicates: files.filter((f) => f.relPath !== keep.relPath) };
    });
}

/**
 * Scan the library for identical files. `onProgress` reports hashing progress
 * so a long pass can show something moving.
 */
export async function scanLibraryDuplicates(
  root: LibraryRoot,
  onProgress?: (done: number, total: number) => void
): Promise<DedupeScan> {
  const files = await listManagedLibraryFiles(root);
  const buckets = groupBySize(files);
  const candidates = buckets.flat();

  // Two passes, because a 200 000-file library is 40 Go of audio and reading
  // all of it to find duplicates is not an option:
  //  1. fingerprint the head of each same-size file (cheap, eliminates almost
  //     every unique file);
  //  2. hash in full only the files that still look alike.
  let done = 0;
  const total = candidates.length;
  const heads = new Map<string, string>();
  await runWithConcurrency(candidates, HASH_CONCURRENCY, async (file) => {
    const head = await hashFileContent(await readLibraryFileHead(file.relPath, HEAD_BYTES)).catch(
      () => undefined
    );
    if (head) heads.set(file.relPath, head);
    done++;
    if (done % 50 === 0 || done === total) onProgress?.(done, total);
  });

  const suspects = buckets.flatMap((bucket) =>
    groupByHash(heads, bucket).flatMap((group) => [group.keep, ...group.duplicates])
  );

  const hashes = new Map<string, string>();
  let hashed = 0;
  await runWithConcurrency(suspects, HASH_CONCURRENCY, async (file) => {
    const hash = await hashFileContent(await readLibraryFileBlob(file.relPath)).catch(() => undefined);
    if (hash) hashes.set(file.relPath, hash);
    hashed++;
    if (hashed % 25 === 0 || hashed === suspects.length) onProgress?.(total, total);
  });

  const groups = buckets.flatMap((bucket) => groupByHash(hashes, bucket));
  const reclaimedBytes = groups.reduce(
    (total, group) => total + group.duplicates.reduce((sum, file) => sum + file.size, 0),
    0
  );
  return { groups, scanned: files.length, hashed: suspects.length, reclaimedBytes };
}

export interface DedupeResult {
  removedFiles: number;
  prunedEntries: number;
  /** E09 : copies conservées (octets divergents au moment de l'action). */
  retained: { relPath: string; reason: string }[];
  /** E09 : transaction annulée (inventaire de packs impossible). */
  aborted: string | null;
}

const entryPath = (entry: Record<string, unknown>): string =>
  `${String(entry.path ?? '').replace(/^\//, '')}/${String(entry.fileName ?? entry.name ?? '')}`;

/**
 * Remove the duplicate copies and their manifest entries, and stamp the kept
 * copy with its content hash so the ingestion never files it again.
 */
/** Sources référencées par les packs (03_HARDWARE/OP-1_DRUM_PATCHES/*.pack.json). */
/**
 * E09 : inventaire des sources référencées par les packs — FAIL-CLOSED.
 * Un pack illisible, un dossier de packs inaccessible : l'inventaire est
 * réputé IMPOSSIBLE et la transaction entière est annulée (« échec
 * d'inventaire = aucune suppression »). On ne devine jamais qu'un fichier
 * est orphelin.
 */
async function collectProtectedPackSources(root: LibraryRoot): Promise<{ ok: boolean; protectedPaths: Set<string>; error?: string }> {
  const out = new Set<string>();
  let fs: ReturnType<typeof import('./desktopBridge').desktopFS> | null = null;
  try {
    fs = (await import('./desktopBridge')).desktopFS();
  } catch {
    return { ok: false, protectedPaths: out, error: 'pont disque indisponible' };
  }
  let entries: Awaited<ReturnType<typeof fs.readDir>>;
  try {
    entries = await fs.readDir('03_HARDWARE/OP-1_DRUM_PATCHES', { stats: false });
  } catch {
    // Aucun dossier de packs : rien ne référence les sons (racine sans kits).
    return { ok: true, protectedPaths: out };
  }
  for (const e of entries) {
    if (!e.isFile || !/\.pack\.json$/i.test(e.name)) continue;
    try {
      const buf = await fs.readFile(`03_HARDWARE/OP-1_DRUM_PATCHES/${e.name}`);
      const pack = JSON.parse(new TextDecoder().decode(buf));
      for (const pad of pack.pads ?? []) if (typeof pad?.source === 'string') out.add(pad.source);
    } catch {
      return { ok: false, protectedPaths: out, error: `pack illisible : ${e.name}` };
    }
  }
  void root;
  return { ok: true, protectedPaths: out };
}

export async function removeDuplicateGroups(
  root: LibraryRoot,
  groups: DuplicateGroup[]
): Promise<DedupeResult> {
  const empty: DedupeResult = { removedFiles: 0, prunedEntries: 0, retained: [], aborted: null };
  if (groups.length === 0) return empty;

  // E09 : l'inventaire des références se fait AVANT l'action, et son échec
  // annule tout — un pack illisible ne rend jamais un fichier « orphelin ».
  const inventory = await collectProtectedPackSources(root);
  if (!inventory.ok) {
    return { ...empty, aborted: `inventaire des packs impossible (${inventory.error ?? 'raison inconnue'}) — aucune suppression` };
  }
  const protectedPaths = inventory.protectedPaths;

  // E09 : la transaction passe sous le verrou de mutation de la
  // bibliothèque (quand le pont le propose). Le bail est TRANSMIS aux
  // écritures du manifeste — le verrou n'est pas réentrant côté pont, le
  // reprendre ici bloquerait la transaction pour toujours.
  const lease: LibraryMutationLease = await acquireLibraryMutation(root);
  const fs = (await import('./desktopBridge')).desktopFS();
  try {
    const retained: { relPath: string; reason: string }[] = [];
    const confirmed = new Set<string>();

    const shaOf = async (rel: string): Promise<string | null> => {
      try {
        const buf = await fs.readFile(rel, root);
        // WebCrypto (browser-safe) : ce module vit aussi dans le bundle UI.
        return (await hashFileContent(new Blob([buf]))) ?? null;
      } catch {
        return null;
      }
    };

    for (const group of groups) {
      // Le survivant doit encore porter l'empreinte du groupe : s'il a
      // changé, la preuve de duplication ne tient plus — tout le groupe
      // est conservé.
      const keepSha = await shaOf(group.keep.relPath);
      if (keepSha !== group.hash) {
        retained.push({ relPath: group.keep.relPath, reason: 'survivant modifié depuis le scan' });
        continue;
      }
      for (const dup of group.duplicates) {
        const rel = dup.relPath;
        if (rel.startsWith('03_HARDWARE/')) {
          retained.push({ relPath: rel, reason: 'sous 03_HARDWARE' });
          continue;
        }
        if (protectedPaths.has(rel)) {
          retained.push({ relPath: rel, reason: 'référencé par un pack' });
          continue;
        }
        // E09 : chaque doublon est RELEVU juste avant l'action — un fichier
        // modifié entre le scan et ici est conservé, jamais supprimé.
        const dupSha = await shaOf(rel);
        if (dupSha !== group.hash) {
          retained.push({ relPath: rel, reason: dupSha === null ? 'illisible au moment de l’action' : 'octets modifiés depuis le scan' });
          continue;
        }
        if (fs.removeFileIfSha256) {
          try {
            if (await fs.removeFileIfSha256(rel, group.hash, root)) confirmed.add(rel);
            else retained.push({ relPath: rel, reason: 'SHA divergent à la suppression' });
          } catch {
            retained.push({ relPath: rel, reason: 'échec de la suppression vérifiée' });
          }
        } else {
          // Pont sans suppression vérifiée : on ne supprime QUE ce qu'on
          // vient de relire et hacher (la relecture est la preuve).
          try {
            const again = await shaOf(rel);
            if (again !== group.hash) {
              retained.push({ relPath: rel, reason: 'SHA divergent à la suppression' });
            } else if (await fs.remove(rel, root)) {
              confirmed.add(rel);
            } else {
              retained.push({ relPath: rel, reason: 'échec de suppression' });
            }
          } catch {
            retained.push({ relPath: rel, reason: 'échec de suppression' });
          }
        }
      }
    }

    // La purge du manifeste suit les suppressions CONFIRMÉES — jamais la
    // liste demandée (des copies retenues doivent garder leur entrée).
    const manifest = await readLibraryManifest(root);
    const kept = manifest.filter((entry) => !confirmed.has(entryPath(entry)));
    const prunedEntries = manifest.length - kept.length;
    if (prunedEntries > 0) await replaceLibraryManifest(root, kept, lease);

    // Record the hash of every survivor: that is what stops a re-import.
    const hashByPath = new Map(groups.map((group) => [group.keep.relPath, group.hash]));
    const stamped = kept
      .filter((entry) => hashByPath.has(entryPath(entry)))
      .map((entry) => ({ ...entry, contentHash: hashByPath.get(entryPath(entry)) }));
    if (stamped.length > 0) await writeLibraryManifest(root, stamped, lease);

    return { removedFiles: confirmed.size, prunedEntries, retained, aborted: null };
  } finally {
    // Le bail est relâché même en échec : un verrou qui survit à la
    // transaction gèlerait toute la bibliothèque.
    await releaseLibraryMutation(lease);
  }
}

