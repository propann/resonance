import { describe, expect, it } from 'vitest';

import { computeJournalCheckpoint, parseJournalEntries, snapshotJournalCheckpoint } from './manifestJournal';

const enc = (s: string) => new TextEncoder().encode(s);
const row = (name: string) => JSON.stringify({ path: '/x', fileName: name, name });

// N41 (P0): after a crash between snapshot publication and journal removal,
// the journal prefix already folded into the snapshot must NOT be replayed —
// otherwise an entry the snapshot removed comes back as a ghost.
describe('N41 — journal checkpoint in the snapshot', () => {

  it('replays only the journal bytes past the checkpoint', async () => {
    const journal = enc(`${row('folded.wav')}\n${row('new.wav')}\n`);
    const checkpoint = await computeJournalCheckpoint(enc(`${row('folded.wav')}\n`));
    const entries = await parseJournalEntries(journal, checkpoint);
    expect(entries.map((e) => e.name)).toEqual(['new.wav']);
  });

  it('legacy snapshot without checkpoint replays the whole journal (migration)', async () => {
    expect(snapshotJournalCheckpoint({ samples: [] })).toBeNull();
    const journal = enc(`${row('a.wav')}\n${row('b.wav')}\n`);
    const entries = await parseJournalEntries(journal, snapshotJournalCheckpoint({ samples: [], schemaVersion: 1 }));
    expect(entries.map((e) => e.name)).toEqual(['a.wav', 'b.wav']);
  });

  it('a folded tombstone is not resurrected (the ghost scenario)', async () => {
    // Snapshot folded the journal, then entry "gone.wav" was deleted from the
    // index — but the journal still carries it. Crash before journal removal.
    const journal = enc(`${row('gone.wav')}\n${row('kept.wav')}\n`);
    const checkpoint = await computeJournalCheckpoint(enc(`${row('gone.wav')}\n`));
    const entries = await parseJournalEntries(journal, checkpoint);
    expect(entries.map((e) => e.name)).toEqual(['kept.wav']);
    expect(entries.find((e) => e.name === 'gone.wav')).toBeUndefined();
  });

  it('refuses a journal whose prefix no longer matches the checkpoint hash', async () => {
    const checkpoint = await computeJournalCheckpoint(enc(`${row('a.wav')}\n`));
    const tampered = enc(`${row('evil.wav')}\n${row('b.wav')}\n`);
    await expect(parseJournalEntries(tampered, checkpoint)).rejects.toThrow('checkpoint');
  });

  it('refuses a journal shorter than the checkpoint offset', async () => {
    const checkpoint = await computeJournalCheckpoint(enc(`${row('a.wav')}\n${row('b.wav')}\n`));
    await expect(parseJournalEntries(enc(`${row('a.wav')}\n`), checkpoint)).rejects.toThrow('plus court');
  });

  it('rejects a malformed checkpoint carried by the snapshot', () => {
    expect(() => snapshotJournalCheckpoint({ journalCheckpoint: { offset: -1, sha256: 'ab'.repeat(32) } })).toThrow('invalide');
    expect(() => snapshotJournalCheckpoint({ journalCheckpoint: { offset: 3, sha256: 'zz' } })).toThrow('invalide');
    expect(snapshotJournalCheckpoint({ journalCheckpoint: null })).toBeNull();
  });

  it('checkpoint roundtrip: full journal at offset 0-length prefix yields no entries', async () => {
    const journal = enc(`${row('a.wav')}\n`);
    const checkpoint = await computeJournalCheckpoint(journal);
    expect(await parseJournalEntries(journal, checkpoint)).toEqual([]);
  });
});
