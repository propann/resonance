/**
 * Decoded audio, kept for a while.
 *
 * Selecting a sample read its file over IPC and decoded it, every time —
 * including the sample you were on ten seconds ago. Nothing was kept, so
 * moving back and forth through a folder paid the full cost at each step.
 *
 * The cache is bounded by how much audio it holds rather than by how many
 * entries: a hundred kicks and a hundred four-minute loops are not the same
 * amount of memory, and a library like this one holds both.
 */

/** How much is kept, decoded audio and source files together (N03). */
const MAX_BYTES = 600 * 48000 * 2 * 4;

/** Size in memory: a 96 kHz stereo second weighs four times a 48 kHz mono one. */
const bufferBytes = (buffer: AudioBuffer): number =>
  (buffer.length * buffer.numberOfChannels || buffer.duration * 48000 * 2) * 4;

/** What the file looked like when it was read, to notice a replacement (N05). */
export interface SourceStamp {
  size: number;
  mtimeMs: number;
}

/** A relative source name is only unique inside its authorized library. */
export const libraryAudioCacheKey = (root: string, relativePath: string): string => JSON.stringify([root, relativePath]);

interface Entry {
  buffer?: AudioBuffer;
  blob?: { url: string; size: number };
  stamp?: SourceStamp;
  bytes: number;
  /** Bumped on every hit, so the least recently wanted goes first. */
  used: number;
}

const entries = new Map<string, Entry>();
let clock = 0;
let heldBytes = 0;

const weigh = (entry: Entry): number => (entry.buffer ? bufferBytes(entry.buffer) : 0) + (entry.blob?.size ?? 0);

/** Forget one sound: its audio, and the URL that keeps its file in memory. */
export function dropCached(key: string): void {
  const entry = entries.get(key);
  if (!entry) return;
  if (entry.blob) URL.revokeObjectURL(entry.blob.url);
  heldBytes -= entry.bytes;
  entries.delete(key);
}

/** Add to an entry, then make room by dropping whole entries, oldest use first. */
function keep(key: string, change: Partial<Entry>): void {
  const entry: Entry = { bytes: 0, ...entries.get(key), ...change, used: ++clock };
  heldBytes -= entry.bytes;
  entry.bytes = weigh(entry);
  heldBytes += entry.bytes;
  entries.set(key, entry);
  while (heldBytes > MAX_BYTES && entries.size > 1) {
    let oldest = '';
    let use = Infinity;
    for (const [other, { used }] of entries) if (other !== key && used < use) { use = used; oldest = other; }
    dropCached(oldest);
  }
}

export const cacheBytes = (): number => heldBytes;

/** What the cache is holding, for a status line or a test. */
export const cacheStats = (): { count: number; seconds: number } => {
  let count = 0;
  let seconds = 0;
  for (const { buffer } of entries.values()) if (buffer) { count++; seconds += buffer.duration; }
  return { count, seconds: Math.round(seconds) };
};

/** The decoded audio for a path, if it is still around. */
export function getCachedBuffer(key: string): AudioBuffer | undefined {
  const entry = entries.get(key);
  if (!entry?.buffer) return undefined;
  entry.used = ++clock;
  return entry.buffer;
}

export const getCachedStamp = (key: string): SourceStamp | undefined => entries.get(key)?.stamp;

/**
 * Keep a decoded buffer under `key`, evicting the least recently used until
 * the cache is back under its budget.
 *
 * A buffer heavier than the whole budget is not kept at all: caching it would
 * evict everything else to hold one sound that will not fit anyway.
 */
export function cacheBuffer(key: string, buffer: AudioBuffer, stamp?: SourceStamp): void {
  if (!key || bufferBytes(buffer) > MAX_BYTES) return;
  keep(key, { buffer, stamp });
}

/**
 * The object URL and byte size that came with a decoded file. They live and
 * die with the buffer: the URL is released when the entry is dropped.
 */
export function cacheBlobUrl(key: string, url: string, size: number): void {
  const entry = entries.get(key);
  // No audio kept under this key: nothing would ever release the URL.
  if (!entry?.buffer) return URL.revokeObjectURL(url);
  // Replacing an entry without releasing the old URL leaks the file it holds.
  if (entry.blob && entry.blob.url !== url) URL.revokeObjectURL(entry.blob.url);
  keep(key, { blob: { url, size } });
}

export const getCachedBlobUrl = (key: string): { url: string; size: number } | undefined =>
  entries.get(key)?.blob;

/** Forget everything. Used when the working folder changes underneath us. */
export function clearBufferCache(): void {
  for (const key of [...entries.keys()]) dropCached(key);
  clock = 0;
}
