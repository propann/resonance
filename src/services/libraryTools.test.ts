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

describe('corriger le rangement', () => {
  const CLAPS = '01_ONE_SHOTS/01_DRUMS/04_CLAPS', PERCS = '01_ONE_SHOTS/01_DRUMS/06_PERCS';
  const everything = async () => {
    const out: Record<string, string> = {};
    for (const rel of (await fs.readdir(path.join(root, '01_ONE_SHOTS'), { recursive: true, withFileTypes: true })).filter((e) => e.isFile())) {
      const full = path.join(rel.parentPath, rel.name);
      out[path.relative(root, full).replace(/\\/g, '/')] = (await fs.readFile(full)).toString('base64');
    }
    return out;
  };
  const row = (dir: string, name: string, extra = {}) => ({ path: `/${dir}`, fileName: `${name}.wav`, name, type: 'clap', ...extra });

  it('essai à blanc fidèle, sons des kits laissés, annulation complète', async () => {
    const rows = [
      row(CLAPS, 'AZ_Clap_VEH3_Percussion_120_Cm', { rating: 5, key: 'Cm' }),
      row(CLAPS, 'AZ_Clap_VEH3_Percussion_121'),
      row(CLAPS, 'AZ_Clap_VEH3_Clap_01'),
    ];
    for (const [i, r] of rows.entries()) await put(`${CLAPS}/${r.fileName}`, kick(60 + i));
    await put(`${PERCS}/AZ_Percussion_VEH3_Percussion_120.wav`, kick(90));
    await put('03_HARDWARE/OP-1_DRUM_PATCHES/K.pack.json', JSON.stringify({ pads: [{ pad: 1, source: `${CLAPS}/${rows[1].fileName}` }] }));
    await put(SNAPSHOT_REL, JSON.stringify({ samples: rows }));
    const before = await everything();

    const preview = await tool('corriger-rangement.mts');
    expect(preview.out).toContain('1 sons à déplacer');
    expect(preview.out).toContain('1 utilisés par un kit');
    expect(await everything()).toEqual(before);

    const real = await tool('corriger-rangement.mts', '--apply');
    expect(real.code, real.out).toBe(0);
    // Le nom libre déjà pris n'est pas écrasé ; la note musicale d'une frappe disparaît du nom.
    expect(await list(PERCS)).toEqual(['AZ_Percussion_VEH3_Percussion_120.wav', 'AZ_Percussion_VEH3_Percussion_120_2.wav']);
    expect(await list(CLAPS)).toEqual(['AZ_Clap_VEH3_Clap_01.wav', 'AZ_Clap_VEH3_Percussion_121.wav']);
    const moved = (await readManifest(root)).entries.get(`${PERCS}/AZ_Percussion_VEH3_Percussion_120_2.wav`);
    expect(moved).toMatchObject({ type: 'percussion', rating: 5 });
    expect(moved).not.toHaveProperty('key');

    const journal = /--annuler (\S+)/.exec(real.out)![1];
    const back = await tool('corriger-rangement.mts', '--annuler', journal);
    expect(back.code, back.out).toBe(0);
    expect(await everything()).toEqual(before);
    expect((await readManifest(root)).entries.get(`${CLAPS}/${rows[0].fileName}`)).toMatchObject({ rating: 5, key: 'Cm', type: 'clap' });
  }, 60000);

  it('applique une liste de décisions, même sortie d’une fausse boucle, et l’annule', async () => {
    const LOOPS = '02_LOOPS/02_MELODIC_LOOPS', FX = '01_ONE_SHOTS/05_FX_TEXTURES', CYM = '01_ONE_SHOTS/01_DRUMS/05_CYMBALS';
    const rows = [
      row(LOOPS, 'AZ_808_Track_58_Fm_161', { type: '808', category: 'loop', bpm: 161, key: 'Fm' }),
      row(LOOPS, 'AZ_Cymbal_Crash_001_173', { type: 'cymbal', category: 'loop', bpm: 173 }),
    ];
    for (const [i, r] of rows.entries()) await put(`${LOOPS}/${r.fileName}`, kick(60 + i));
    await put(SNAPSHOT_REL, JSON.stringify({ samples: rows }));
    const list = path.join(root, 'decisions.json');
    const write = (d: object[]) => fs.writeFile(list, JSON.stringify(d));
    const first = { fichier: `${LOOPS}/${rows[0].fileName}`, type: 'fx', raison: 'original retrouvé', nom: 'SFX_1025_Stores_58' };
    await write([first, { ...first }]);
    expect((await tool('corriger-rangement.mts', '--decisions', list, '--apply')).out).toContain('décidé deux fois');
    await write([first, { fichier: `${LOOPS}/${rows[1].fileName}`, type: 'cymbal', raison: 'une seule attaque' }]);
    const real = await tool('corriger-rangement.mts', '--decisions', list, '--apply');
    expect(real.code, real.out).toBe(0);
    const { entries } = await readManifest(root);
    expect(entries.get(`${FX}/AZ_Fx_SFX_1025_Stores_58.wav`)).toMatchObject({ type: 'fx', category: 'one-shot' });
    expect(entries.get(`${CYM}/AZ_Cymbal_Crash_001.wav`)).not.toHaveProperty('bpm');
    await tool('corriger-rangement.mts', '--annuler', /--annuler (\S+)/.exec(real.out)![1]);
    expect((await readManifest(root)).entries.get(first.fichier)).toMatchObject({ bpm: 161, key: 'Fm', category: 'loop' });
  }, 60000);

  it('range une boucle parmi les boucles sans perdre son tempo, et l’annule', async () => {
    const r = row('02_LOOPS/02_MELODIC_LOOPS', 'AZ_808_Slice_16_Gm_66', { type: '808', category: 'loop', bpm: 66, key: 'Gm' });
    const from = `02_LOOPS/02_MELODIC_LOOPS/${r.fileName}`, to = '02_LOOPS/01_DRUM_LOOPS/AZ_Loop_Slice_16_Gm_66.wav';
    await put(from, kick());
    await put(SNAPSHOT_REL, JSON.stringify({ samples: [r] }));
    const list = path.join(root, 'decisions.json');
    await fs.writeFile(list, JSON.stringify([{ fichier: from, boucle: 'toString', raison: 'x' }]));
    expect((await tool('corriger-rangement.mts', '--decisions', list, '--apply')).code).toBe(1);
    await fs.writeFile(list, JSON.stringify([{ fichier: from, boucle: 'batterie', raison: 'écoute IA' }]));
    const real = await tool('corriger-rangement.mts', '--decisions', list, '--apply');
    expect(real.code, real.out).toBe(0);
    const { entries } = await readManifest(root);
    expect(entries.get(to)).toMatchObject({ type: 'percussion', category: 'loop', bpm: 66, key: 'Gm' });
    await tool('corriger-rangement.mts', '--annuler', /--annuler (\S+)/.exec(real.out)![1]);
    expect((await readManifest(root)).entries.get(from)).toMatchObject({ type: '808', category: 'loop', bpm: 66 });
  }, 60000);

  it('ne touche à rien si un kit est illisible', async () => {
    const r = row(CLAPS, 'AZ_Clap_VEH3_Percussion_120');
    await put(`${CLAPS}/${r.fileName}`, kick());
    await put(SNAPSHOT_REL, JSON.stringify({ samples: [r] }));
    await put('03_HARDWARE/K.pack.json', '{');
    expect((await tool('corriger-rangement.mts', '--apply')).code).toBe(1);
    expect(await list(CLAPS)).toEqual([r.fileName]);
  }, 60000);
});
