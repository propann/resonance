// @vitest-environment node
/** Lot B du registre : les vrais outils du terminal, sur une bibliothèque jetable. */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JOURNAL_REL, SNAPSHOT_REL, appendDurable, freeRelName, moveExclusive, publishManifest, readManifest, withLibraryLock } from '../../tools/library-safety.mts';
import { decodeWav, encodeWav24, nativeChunks } from '../../tools/wav-node.mts';
import { checkpointOf, journalAfterCheckpoint } from './manifestJournal';
import { entryFromPath, planManifestRebuild } from './manifestRebuilder';
import { classifySampleForLibrary } from './proFolderOrganizer';
import { detectLoopVsOneShot } from './audioAnalyzer';

let root: string;
beforeEach(async () => { root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resonance-outils-'))); });
afterEach(() => fs.rm(root, { recursive: true, force: true }));

const put = async (rel: string, bytes: Buffer | string) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), bytes);
};
const list = async (rel: string) => (await fs.readdir(path.join(root, rel))).sort();
const kick = (freq = 60, gain = 0.3, seconds = 0.2) =>
  encodeWav24([Float32Array.from({ length: Math.round(48000 * seconds) }, (_, i) => gain * Math.exp(-i / 3000) * Math.sin((2 * Math.PI * freq * i) / 48000))], 48000);
/** Ajoute un vrai bloc LIST/INFO, comme le font les éditeurs audio. */
const withInfo = (wav: Buffer) => {
  const info = Buffer.from('INFOINAM\x08\0\0\0MonNom\0\0', 'latin1');
  const head = Buffer.alloc(8);
  head.write('LIST', 0);
  head.writeUInt32LE(info.length, 4);
  const out = Buffer.concat([wav, head, info]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
};
const tool = (name: string, ...args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
  execFile(process.execPath, ['--import', 'tsx', `tools/${name}`, root, ...args], (error, out, err) =>
    resolve({ code: error ? Number(error.code) : 0, out: out + err }));
});
const KICKS = '01_ONE_SHOTS/01_DRUMS/01_KICKS';
const planned = (out: string) => out.split('\n').filter((l) => l.includes('→')).map((l) => l.trim());

describe('machine à trier', () => {
  it('annonce exactement ce qu’elle fera, garde l’original et ses informations (N32, N39)', async () => {
    const source = withInfo(kick());
    await put('00_RECEPTION/a/Kick_Deep.wav', source);
    await put('00_RECEPTION/b/Kick_Deep.wav', kick(70));
    const preview = await tool('machine-tri.mts', '--tout');
    expect(preview.code).toBe(0);
    expect(existsSync(path.join(root, KICKS))).toBe(false);
    const real = await tool('machine-tri.mts', '--apply', '--tout');
    expect(real.code).toBe(0);
    expect(planned(real.out)).toEqual(planned(preview.out));
    const filed = await list(KICKS);
    expect(filed).toHaveLength(2);
    const masters = await Promise.all((await list('_MANIFEST/masters')).map((n) => fs.readFile(path.join(root, '_MANIFEST/masters', n))));
    expect(masters.some((m) => m.equals(source))).toBe(true);
    const outputs = await Promise.all(filed.map((n) => fs.readFile(path.join(root, KICKS, n))));
    expect(outputs.filter((b) => Buffer.concat(nativeChunks(b)).includes('MonNom'))).toHaveLength(1);
    expect(outputs.every((b) => decodeWav(b))).toBe(true);
  }, 60000);

  it('signale un son déjà rangé mais illisible (N29)', async () => {
    await put(`${KICKS}/AZ_Kick_Casse.wav`, 'RIFFxxxxWAVEnope');
    const run = await tool('machine-tri.mts', '--apply');
    expect(run.code).toBe(1);
    expect(run.out).toContain('AZ_Kick_Casse.wav');
    const check = await tool('verifier-tri.mts');
    expect(check.code).toBe(1);
    expect(check.out).toContain('VERDICT intégrité : À CORRIGER');
  }, 60000);

  it('ne dit pas « tout va bien » quand le niveau est trop bas (N42)', async () => {
    await put(`${KICKS}/AZ_Kick_Faible.wav`, kick(60, 0.001));
    const check = await tool('verifier-tri.mts');
    expect(check.code).not.toBe(0);
    expect(check.out).toMatch(/VERDICT niveau\s*: (?!OK)/);
  }, 60000);
});

describe('un seul verrou, un catalogue sûr (S01, N41)', () => {
  it('refuse un outil pendant qu’un autre travaille', async () => {
    await put('00_RECEPTION/a/Kick_Deep.wav', kick());
    await withLibraryLock(root, 'essai', async () => {
      for (const name of ['machine-tri.mts', 'sort-library.mts']) {
        const run = await tool(name, '--apply');
        expect(run.code, name).not.toBe(0);
      }
    });
    expect(await list('00_RECEPTION/a')).toEqual(['Kick_Deep.wav']);
  }, 60000);

  it('ne ressuscite pas une ligne déjà intégrée après une coupure', async () => {
    const line = { path: `/${KICKS}`, fileName: 'retire.wav' };
    await appendDurable(path.join(root, JOURNAL_REL), line);
    const { entries, journalBytes } = await readManifest(root);
    expect(entries.size).toBe(1);
    await publishManifest(root, [], journalBytes);
    // Coupure avant le retrait du journal, puis un nouvel ajout.
    await fs.writeFile(path.join(root, JOURNAL_REL), journalBytes);
    expect((await readManifest(root)).entries.size).toBe(0);
    await appendDurable(path.join(root, JOURNAL_REL), { ...line, fileName: 'neuf.wav' });
    expect([...(await readManifest(root)).entries.values()].map((e) => e.fileName)).toEqual(['neuf.wav']);
    expect(existsSync(path.join(root, SNAPSHOT_REL))).toBe(true);
    // Un autre journal que celui absorbé est lu en entier.
    const other = new TextEncoder().encode('{"a":1}\n');
    expect(await journalAfterCheckpoint(other, await checkpointOf(journalBytes))).toEqual(other);
  });

  it('s’arrête sur une ligne abîmée sans rien écrire', async () => {
    await put(JOURNAL_REL, '{"path":"/x","fileName":"a.wav"}\n{cassé\n');
    await expect(readManifest(root)).rejects.toThrow('ligne 2');
  });

  it('ne déplace jamais sur un fichier existant', async () => {
    await put('a.wav', 'A');
    await put('b.wav', 'B');
    await expect(moveExclusive(path.join(root, 'a.wav'), path.join(root, 'b.wav'))).rejects.toThrow();
    expect(await fs.readFile(path.join(root, 'b.wav'), 'utf8')).toBe('B');
    expect(await fs.readFile(path.join(root, 'a.wav'), 'utf8')).toBe('A');
    const promised = new Set<string>();
    expect([freeRelName(root, '', 'b.wav', promised), freeRelName(root, '', 'b.wav', promised)]).toEqual(['/b_2.wav', '/b_3.wav']);
  });
});

describe('reconnaissance et réparation du catalogue (N34, N44, N45, S03)', () => {
  const clip = (duration: number) => ({ duration, length: duration * 1000, sampleRate: 1000, numberOfChannels: 1, getChannelData: () => new Float32Array(duration * 1000) }) as unknown as AudioBuffer;
  it('ne prend pas « system » pour un « stem »', () => {
    for (const name of ['system_alert', 'breakfast_hit']) expect(detectLoopVsOneShot(clip(0.12), name)).toMatchObject({ isLoop: false });
    const loop = detectLoopVsOneShot(clip(0.12), 'drum_loop');
    expect(loop.isLoop).toBe(true);
    expect(loop.loopBars).toBeUndefined();
  });
  it('ne confond pas numéro de prise et tempo, ni MP3 et WAV', () => {
    expect(entryFromPath(`${KICKS}/AZ_Kick_Prise_99.mp3`)).toMatchObject({ bpm: undefined, format: 'mp3', type: 'kick' });
    expect(entryFromPath('02_LOOPS/01_DRUM_LOOPS/AZ_Loop_Funk_99.wav').bpm).toBe(99);
  });
  it('range une boucle selon son type, pas selon la marque', () => {
    expect(classifySampleForLibrary({ name: 'VocalPack_Groove', type: 'kick', isLoop: true } as never).folderPath).toBe('/02_LOOPS/01_DRUM_LOOPS');
  });
  it('retire les lignes sans fichier mais garde celles d’un dossier illisible', () => {
    const row = (dir: string, fileName: string) => ({ path: `/${dir}`, fileName, lufs: -12 });
    const plan = planManifestRebuild(
      [row(KICKS, 'là.wav'), row(KICKS, 'parti.wav'), row('02_LOOPS/X', 'inconnu.wav')],
      { files: [`${KICKS}/là.wav`, `${KICKS}/nouveau.wav`], unreadable: ['02_LOOPS/X'] }
    );
    expect(plan).toMatchObject({ added: 1, missing: 1, onDisk: 2 });
    expect(plan.entries.map((e) => e.fileName)).toEqual(['là.wav', 'inconnu.wav', 'nouveau.wav']);
    expect(plan.entries[0].lufs).toBe(-12);
  });
});
