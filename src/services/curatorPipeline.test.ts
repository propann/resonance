/** « Ranger » sur un faux disque : aucun original ne part avant une copie vérifiée. */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyseOnThisThread } from './analysisWorker';
import { curateSample, transferCuratedItems, type CuratorItem, type CurationSettings } from './curatorPipeline';
import { resetDirectoryNameCache } from './localLibrary';
import { sampleFromBuffer } from './importedSample';

const SR = 48000;
const ROOT = '/fixture/biblio';
const JOURNAL = '_MANIFEST/resonance-library.journal.ndjson';
const settings: CurationSettings = {
  targetFormat: '24b48k', targetLufs: -14, loudnessMatch: true, trimSilence: false, namingPreset: 'splice_pro', prefix: 'AZ',
};

function kick(): AudioBuffer {
  const data = new Float32Array(SR * 0.4);
  for (let i = 0; i < data.length; i++) data[i] = 0.8 * Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (SR * 0.08));
  return { numberOfChannels: 1, length: data.length, sampleRate: SR, duration: data.length / SR, getChannelData: () => data } as unknown as AudioBuffer;
}

function prepared(id: string, bytes: string): CuratorItem {
  const buffer = kick();
  const sourcePath = `00_RECEPTION/${id}.wav`;
  const analysis = analyseOnThisThread(buffer, 'Kick Deep.wav', 1);
  const { item } = curateSample({ id, originalName: 'Kick Deep.wav', sourcePath }, buffer, false, analysis, 1, settings);
  return {
    id, source: 'library', originalName: 'Kick Deep.wav', duration: buffer.duration, sampleRate: 44100, bitDepth: 16, channels: 1,
    sourcePath, file: new File([bytes], `${id}.wav`, { lastModified: 1 }), ...item,
  } as CuratorItem;
}

function disk() {
  const files = new Map<string, Uint8Array>();
  const log: string[] = [];
  const bytesOf = (rel: string) => { const b = files.get(rel); if (!b) throw new Error(`ENOENT ${rel}`); return b; };
  const put = (rel: string, data: ArrayBuffer | Uint8Array) => { files.set(rel, new Uint8Array(data as ArrayBuffer).slice()); return true; };
  const fs = {
    lockLibraryMutation: vi.fn(async () => 'verrou'),
    unlockLibraryMutation: vi.fn(async () => true),
    stat: async (rel: string) => ({ exists: files.has(rel), isFile: files.has(rel), isDir: false, size: files.get(rel)?.length ?? 0, mtimeMs: 1 }),
    readDir: async (rel: string) => [...files.keys()].filter((f) => f.startsWith(`${rel}/`)).map((f) => ({ name: f.slice(rel.length + 1), isFile: true, isDir: false })),
    readFile: async (rel: string) => bytesOf(rel).slice().buffer,
    writeFileExclusive: vi.fn(async (rel: string, data: ArrayBuffer) => { log.push(`écrit ${rel}`); return put(rel, data); }),
    writeFileAtomic: async (rel: string, data: Uint8Array) => put(rel, data),
    appendFile: vi.fn(async (rel: string, data: Uint8Array) => {
      log.push('catalogue');
      const old = files.get(rel) ?? new Uint8Array();
      return put(rel, new Uint8Array([...old, ...data]));
    }),
    mkdirp: async () => true,
    remove: async (rel: string) => files.delete(rel),
    removeFileIfSha256: async (rel: string, sha: string) => createHash('sha256').update(bytesOf(rel)).digest('hex') === sha && files.delete(rel),
    rename: async (from: string, to: string) => { log.push(`original → ${to.split('/').slice(0, 2).join('/')}`); put(to, bytesOf(from)); return files.delete(from); },
  };
  (globalThis as { window?: unknown }).window = { resonanceFS: fs };
  const receive = async (item: CuratorItem) => put(item.sourcePath!, await item.file!.arrayBuffer());
  return { files, log, fs, receive };
}

afterEach(() => { delete (globalThis as { window?: unknown }).window; resetDirectoryNameCache(); });

describe('préparer un son', () => {
  it('donne nom, dossier et format de la convention, sans rien écrire', () => {
    const item = prepared('a', 'source-a');
    expect(item.status).toBe('ready');
    expect(item.type).toBe('kick');
    expect(item.targetFolderPath).toBe('/01_ONE_SHOTS/01_DRUMS/01_KICKS');
    expect(item.cleanName).toMatch(/^AZ_/);
    expect(item.sampleItem).toMatchObject({ sampleRate: 48000, bitDepth: 24, format: 'wav', isLoop: false });
  });

  it('un patch OP-1 reste un kit, rangé avec le matériel', () => {
    const buffer = kick();
    const analysis = analyseOnThisThread(buffer, 'kit.aif', 1);
    const { item } = curateSample({ id: 'k', originalName: 'kit.aif' }, buffer, true, analysis, 1, settings);
    expect(item).toMatchObject({ type: 'multi-sound', isLoop: false, targetFolderPath: '/03_HARDWARE/OP-1_DRUM_PATCHES' });
    expect(item.cleanName).toMatch(/^OP1_/);
  });
});

describe('ranger les sons préparés', () => {
  it('écrit, vérifie, note au catalogue, puis seulement met l’original de côté', async () => {
    const d = disk(), item = prepared('a', 'source-a');
    await d.receive(item);
    expect(await transferCuratedItems(ROOT, [item])).toEqual({ written: 1, removedCount: 1, duplicatesSkipped: 0 });
    expect(d.log).toHaveLength(3);
    expect(d.log[0]).toContain('écrit 01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_');
    expect(d.log.slice(1)).toEqual(['catalogue', 'original → _MANIFEST/masters']);
    const row = JSON.parse(new TextDecoder().decode(d.files.get(JOURNAL)).trim());
    // Le catalogue décrit le fichier écrit (48 kHz / 24 bits), pas la source.
    expect(row).toMatchObject({ sampleRate: 48000, bitDepth: 24, type: 'kick' });
    expect(d.fs.unlockLibraryMutation).toHaveBeenCalledOnce();
  });

  it('un doublon reste en réception et n’est pas écrit deux fois', async () => {
    const d = disk(), first = prepared('a', 'mêmes octets'), twin = prepared('b', 'mêmes octets');
    await d.receive(first); await d.receive(twin);
    expect(await transferCuratedItems(ROOT, [first, twin])).toEqual({ written: 1, removedCount: 1, duplicatesSkipped: 1 });
    expect(d.files.has(twin.sourcePath!)).toBe(true);
    expect(d.fs.writeFileExclusive).toHaveBeenCalledOnce();
  });

  it('deux sons différents du même nom ne s’écrasent pas', async () => {
    const d = disk(), a = prepared('a', 'un'), b = prepared('b', 'deux');
    await d.receive(a); await d.receive(b);
    await transferCuratedItems(ROOT, [a, b]);
    expect([...d.files.keys()].filter((f) => f.startsWith('01_ONE_SHOTS/'))).toHaveLength(2);
  });

  it.each([
    ['la copie est abîmée', (d: ReturnType<typeof disk>) => d.fs.writeFileExclusive.mockImplementation(async (rel) => { d.files.set(rel, new Uint8Array([1])); return true; })],
    ['le catalogue refuse l’écriture', (d: ReturnType<typeof disk>) => d.fs.appendFile.mockResolvedValue(false)],
  ])('si %s, l’original ne bouge pas et le verrou est rendu', async (_cas, casser) => {
    const d = disk(), item = prepared('a', 'source-a');
    await d.receive(item); casser(d);
    await expect(transferCuratedItems(ROOT, [item])).rejects.toThrow();
    expect(d.files.has(item.sourcePath!)).toBe(true);
    expect(d.fs.unlockLibraryMutation).toHaveBeenCalledOnce();
  });
});

it('un son importé ou enregistré reçoit la même fiche partout', () => {
  const sample = sampleFromBuffer(kick(), {
    id: 'i', name: 'Kick Deep', originalFileName: 'Kick Deep.wav', size: 1, blobUrl: '', folderId: 'f', folderPath: '/x', tags: ['mic'], slot: 3,
  });
  expect(sample).toMatchObject({ type: 'kick', isLoop: false, category: 'one-shot', sampleRate: SR, channels: 1 });
  expect(sample.tags).toContain('mic');
  expect(sample.ep133Slot).toBeLessThan(100);
});
