import { afterEach, describe, expect, it } from 'vitest';

import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';

import { tmpdir } from 'node:os';

import path from 'node:path';

import { spawnSync } from 'node:child_process';

import { createHash } from 'node:crypto';

import { encodeWav24, decodeWav } from '../../tools/wav-node.mts';

const roots: string[] = [];
const createRoot = () => { const r = mkdtempSync(path.join(tmpdir(), 'resonance-lot05-')); roots.push(r); mkdirSync(path.join(r, '00_RECEPTION')); return r; };
afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const probe = (frequency: number, duration = .12, amplitude = .25) =>
  encodeWav24([Float32Array.from({ length: Math.round(duration * 24000) }, (_, i) => amplitude * Math.sin(2 * Math.PI * frequency * i / 24000) * Math.exp(-i / (duration * 12000)))], 24000);
function place(root: string, name: string, bytes: Buffer) { const file = path.join(root, '00_RECEPTION', name); writeFileSync(file, bytes); return file; }
function run(root: string, ...args: string[]) { return spawnSync(process.execPath, ['--import', 'tsx', 'tools/machine-tri.mts', root, ...args], { encoding: 'utf-8' }); }
function journal(root: string) { return readFileSync(path.join(root, '_MANIFEST/resonance-library.journal.ndjson'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); }
const snapshot = (root: string) => JSON.parse(readFileSync(path.join(root, '_MANIFEST/resonance-library.json'), 'utf8'));

/** Append an ancillary LIST/INFO/INAM chunk carrying the sentinel (N32 fixture). */
const withListInfo = (base: Buffer, sentinel: string): Buffer => {
  const inamPayload = Buffer.from(sentinel + '\0', 'ascii');
  const inam = Buffer.alloc(8 + inamPayload.length + (inamPayload.length & 1));
  inam.write('INAM', 0, 'ascii'); inam.writeUInt32LE(inamPayload.length, 4); inamPayload.copy(inam, 8);
  const listPayload = Buffer.concat([Buffer.from('INFO', 'ascii'), inam]);
  const chunk = Buffer.alloc(8 + listPayload.length + (listPayload.length & 1));
  chunk.write('LIST', 0, 'ascii'); chunk.writeUInt32LE(listPayload.length, 4); listPayload.copy(chunk, 8);
  const out = Buffer.concat([base.subarray(0, 4), Buffer.alloc(4), base.subarray(8), chunk]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
};

describe('LOT 05 — N32 master ancillary chunks / N41 journal checkpoint', () => {

  it('N32: a WAV carrying LIST/INFO/INAM is never deleted; derivative journalled with both SHA-256', () => {
    const r = createRoot();
    const src = place(r, 'Kick_AUDT.wav', withListInfo(probe(70), 'AUDT'));
    expect(run(r, '--from', '00_RECEPTION', '--apply').status).toBe(0);
    // master conservé (jamais de destruction du master)
    expect(existsSync(src)).toBe(true);
    expect(readFileSync(src).includes(Buffer.from('AUDT'))).toBe(true);
    const rows = journal(r);
    expect(rows).toHaveLength(1);
    expect(String(rows[0].machine.masterKept)).toContain('LIST');
    expect(rows[0].machine.sourceSha256).toBe(digest(readFileSync(src)));
    // dérivé explicite, relu, vérifié
    const target = path.join(r, rows[0].path, rows[0].fileName);
    expect(existsSync(target)).toBe(true);
    const targetWav = decodeWav(readFileSync(target));
    expect(targetWav).toBeTruthy();
    expect(targetWav!.sampleRate).toBe(24000);
    expect(rows[0].machine.outputSha256).toBe(digest(readFileSync(target)));
    // reprise : le master conservé est reconnu (reprise idempotente N40), jamais supprimé
    const again = run(r, '--from', '00_RECEPTION', '--apply');
    expect(again.status).not.toBe(0); // refusés = exit 1, comme tout skip existant
    expect(again.stdout + again.stderr).toContain('déjà trié');
    expect(existsSync(src)).toBe(true);
    expect(existsSync(src)).toBe(true);
  });

  it('N32: a plain WAV (no ancillary chunks) is still moved, not kept', () => {
    const r = createRoot();
    const src = place(r, 'Kick_Plain.wav', probe(70));
    expect(run(r, '--from', '00_RECEPTION', '--apply').status).toBe(0);
    expect(existsSync(src)).toBe(false);
    const rows = journal(r);
    expect(rows).toHaveLength(1);
    expect(rows[0].machine.masterKept).toBeUndefined();
  });

  it('N41: rebuild-manifest writes a journal checkpoint; a crash-restored journal prefix is not replayed', () => {
    const r = createRoot();
    place(r, 'Kick_A.wav', probe(70));
    place(r, 'Snare_B.wav', probe(1200));
    expect(run(r, '--from', '00_RECEPTION', '--apply').status).toBe(0);
    const journalPath = path.join(r, '_MANIFEST/resonance-library.journal.ndjson');
    const journalBytes = readFileSync(journalPath);
    expect(run(r, '--rebuild-manifest').status).toBe(0);
    const snap = snapshot(r);
    expect(snap.samples).toHaveLength(2);
    expect(snap.schemaVersion).toBe(2);
    expect(snap.journalCheckpoint).toMatchObject({ offset: journalBytes.length });
    expect(/^[0-9a-f]{64}$/.test(snap.journalCheckpoint.sha256)).toBe(true);
    expect(existsSync(journalPath)).toBe(false);
    // crash simulé : le journal n'a pas été vidé après la publication du snapshot
    writeFileSync(journalPath, journalBytes);
    expect(run(r, '--rebuild-manifest').status).toBe(0);
    const snap2 = snapshot(r);
    expect(snap2.samples).toHaveLength(2); // aucun fantôme ressuscité
    // et un run --apply derrière ne voit aucun doublon fantôme
    const again = run(r, '--apply');
    expect(again.status).toBe(0);
  });

  it('N41: legacy snapshot (schemaVersion 1, no checkpoint) still replays the whole journal', () => {
    const r = createRoot();
    place(r, 'Kick_A.wav', probe(70));
    expect(run(r, '--from', '00_RECEPTION', '--apply').status).toBe(0);
    const journalPath = path.join(r, '_MANIFEST/resonance-library.journal.ndjson');
    const journalText = readFileSync(journalPath, 'utf8');
    // snapshot legacy à la main : pas de checkpoint
    mkdirSync(path.join(r, '_MANIFEST'), { recursive: true });
    const rows = journalText.trim().split('\n').map((l) => JSON.parse(l));
    writeFileSync(path.join(r, '_MANIFEST/resonance-library.json'), JSON.stringify({ schemaVersion: 1, samples: rows }));
    // le journal reste (crash) : il doit être rejoué en entier (rétrocompatibilité)
    expect(run(r, '--rebuild-manifest').status).toBe(0);
    expect(snapshot(r).samples).toHaveLength(1);
  });
});
