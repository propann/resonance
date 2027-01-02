/**
 * N41 — journal checkpoint inside the manifest snapshot.
 *
 * The manifest is a snapshot plus an append-only journal. The snapshot is
 * published BEFORE the journal is dropped; a crash in between leaves a journal
 * whose lines are already folded into the snapshot. Replaying the whole
 * journal would resurrect entries the snapshot deliberately removed
 * (tombstones) — a ghost. So the snapshot records a checkpoint of the journal
 * (byte offset + SHA-256 of the prefix), and readers only replay the journal
 * BEYOND that offset. Legacy snapshots without a checkpoint replay the whole
 * journal (offset 0), which is the historical behaviour.
 */

export interface JournalCheckpoint {
  offset: number;
  sha256: string;
}

const toHex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Checkpoint of the current journal bytes: its full length and prefix hash. */
export async function computeJournalCheckpoint(journal: Uint8Array): Promise<JournalCheckpoint> {
  return { offset: journal.byteLength, sha256: toHex(await crypto.subtle.digest('SHA-256', journal as BufferSource)) };
}

/** Read and validate the optional checkpoint carried by a snapshot. */
export function snapshotJournalCheckpoint(snapshot: unknown): JournalCheckpoint | null {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return null;
  const cp = (snapshot as { journalCheckpoint?: unknown }).journalCheckpoint;
  if (cp === undefined || cp === null) return null;
  if (
    typeof cp !== 'object' || Array.isArray(cp) ||
    !Number.isInteger((cp as JournalCheckpoint).offset) || (cp as JournalCheckpoint).offset < 0 ||
    typeof (cp as JournalCheckpoint).sha256 !== 'string' || !/^[0-9a-f]{64}$/.test((cp as JournalCheckpoint).sha256)
  ) throw new Error('journalCheckpoint du snapshot invalide.');
  return cp as JournalCheckpoint;
}

/**
 * Parse the journal, replaying only the bytes past the snapshot checkpoint.
 * A prefix that no longer matches the checkpoint hash means the journal was
 * truncated or rewritten outside the lock — refuse the read.
 */
export async function parseJournalEntries(journalBytes: Uint8Array, checkpoint: JournalCheckpoint | null): Promise<Array<Record<string, unknown>>> {
  let start = 0;
  let prefixLines = 0;
  if (checkpoint) {
    if (checkpoint.offset > journalBytes.byteLength) {
      throw new Error('Journal plus court que le checkpoint du snapshot : lecture refusée.');
    }
    const prefix = journalBytes.subarray(0, checkpoint.offset);
    if (toHex(await crypto.subtle.digest('SHA-256', prefix as BufferSource)) !== checkpoint.sha256) {
      throw new Error('Le préfixe du journal ne correspond pas au checkpoint du snapshot : lecture refusée.');
    }
    prefixLines = new TextDecoder().decode(prefix).split('\n').filter((l) => l.trim()).length;
    start = checkpoint.offset;
  }
  const text = new TextDecoder().decode(journalBytes.subarray(start));
  const entries: Array<Record<string, unknown>> = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    let entry: unknown;
    try { entry = JSON.parse(line); } catch { throw new Error(`Journal de manifeste illisible à la ligne ${prefixLines + index + 1} : aucune réécriture autorisée.`); }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`Journal de manifeste illisible à la ligne ${prefixLines + index + 1} : entrée invalide.`);
    entries.push(entry as Record<string, unknown>);
  }
  return entries;
}
