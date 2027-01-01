import { describe, expect, it } from 'vitest';

import {
  coverFileName,
  coverRelPath,
  materializePack,
  requireReadyPack,
  packFileName,
  packFromSlices,
  validatePack,
  type Op1PackFile,
} from './op1Pack';
import { readOp1PatchMeta, OP1_MAX_DRUM_SEC } from './hardware/op1og';
import type { Op1DrumSlice } from './op1Composite';

function fakeBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    sampleRate,
    length,
    get duration() {
      return this.length / this.sampleRate;
    },
    numberOfChannels: channels,
    getChannelData: (c: number) => data[Math.min(c, channels - 1)],
  } as unknown as AudioBuffer;
}

function tone(seconds: number, freq = 220): AudioBuffer {
  const rate = 44100;
  const buf = fakeBuffer(1, Math.floor(seconds * rate), rate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = 0.4 * Math.sin((2 * Math.PI * freq * i) / rate);
  return buf;
}

const convention = {
  rows: { kick: 1, snare: 4, chat: 8, ohat: 10, clap: 6, tom: 12 },
  evidence: {},
  notes: [],
} as never;

function sliceWithSource(index: number, source: string, gainDb?: number): Op1DrumSlice {
  return {
    id: `pad-${index}`,
    name: source,
    type: 'kick',
    startSec: 0,
    endSec: 0,
    pitch: 0,
    reverse: false,
    playmode: 0,
    volume: 8192,
    audioBuffer: tone(0.5),
    sampleItem: { diskPath: source, loudnessGainDb: gainDb } as never,
  };
}

describe('pack de données OP-1', () => {
  it('packFromSlices ne garde que les pads avec une source valide', () => {
    const slices = [
      sliceWithSource(0, '01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_KCK_a.wav', -3.2),
      { ...sliceWithSource(1, ''), sampleItem: undefined }, // pas de source disque
      sliceWithSource(2, '../hors-racine.wav'), // source invalide
    ];
    const pack = packFromSlices('AZ_TEST_KIT', slices, convention);
    expect(pack.format).toBe('resonance-op1-pack');
    expect(pack.name).toBe('AZ_TEST_KIT');
    expect(pack.pads).toEqual([{ pad: 1, source: '01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_KCK_a.wav', gainDb: -3.2 }]);
    expect(validatePack(pack)).toEqual([]);
    expect(packFileName('AZ TEST KIT')).toBe('AZ_TEST_KIT.pack.json');
  });

  it('validatePack refuse les chemins qui sortent de la bibliothèque', () => {
    const pack = packFromSlices('K', [sliceWithSource(0, 'ok/AZ_a.wav')], convention);
    const bad = { ...pack, pads: [{ pad: 1, source: '../evil.wav' }] };
    expect(validatePack(bad).some((p) => p.includes('source invalide'))).toBe(true);
    const abs = { ...pack, pads: [{ pad: 1, source: 'C:/Windows/win.ini' }] };
    expect(validatePack(abs).some((p) => p.includes('source invalide'))).toBe(true);
    const dup = { ...pack, pads: [pack.pads[0], pack.pads[0]] };
    expect(validatePack(dup).some((p) => p.includes('double'))).toBe(true);
  });

  it('materializePack reconstruit un .aif conforme depuis les seules données du pack', async () => {
    const pack: Op1PackFile = {
      format: 'resonance-op1-pack',
      version: 1,
      name: 'AZ_TEST_KIT',
      target: 'op-1-drum-24',
      createdAt: '2026-12-31T00:00:00Z',
      loudnessTargetLufs: -18,
      pads: [
        { pad: 1, source: 'drums/kick.wav', gainDb: -2 },
        { pad: 4, source: 'drums/snare.wav', gainDb: 1.5 },
        { pad: 8, source: 'drums/hat.wav' },
        { pad: 99, source: 'drums/invalide.wav' }, // pad hors plage → refusé par validate
      ],
      convention,
    };
    // pad 99 invalide → on le retire pour ce test de matérialisation
    pack.pads = pack.pads.filter((p) => p.pad <= 24);
    pack.pads.push({ pad: 24, source: 'manquant.wav' });

    const sources: Record<string, AudioBuffer> = {
      'drums/kick.wav': tone(0.6, 60),
      'drums/snare.wav': tone(0.3, 1800),
      'drums/hat.wav': tone(0.2, 8000),
    };
    const mat = await materializePack(
      pack,
      async (src) => {
        const b = sources[src];
        if (!b) throw new Error('introuvable');
        return b;
      },
      fakeBuffer
    );

    expect(mat.missing).toEqual(['manquant.wav']);
    expect(mat.slices).toHaveLength(24);
    const bytes = new Uint8Array(await mat.aif.arrayBuffer());
    const meta = readOp1PatchMeta(bytes.buffer as ArrayBuffer);
    expect(meta.conforms).toBe(true);
    expect(meta.durationSec).toBeLessThanOrEqual(OP1_MAX_DRUM_SEC + 0.01);
    const json = meta.json as { start: number[]; end: number[]; type: string; name: string };
    expect(json.type).toBe('drum');
    expect(json.name).toBe('AZ_TEST_KIT');
    expect(json.start).toHaveLength(24);
    expect(json.end).toHaveLength(24);
    // la convention est remesurée sur le composite matérialisé
    expect(Object.keys(mat.convention.rows)).toHaveLength(6);
  });

  it('materializePack refuse un pack invalide', async () => {
    const pack = packFromSlices('K', [sliceWithSource(0, 'a.wav')], convention);
    const bad = { ...pack, format: 'autre' } as unknown as Op1PackFile;
    await expect(materializePack(bad, async () => tone(0.1), fakeBuffer)).rejects.toThrow('pack invalide');
  });
});

describe('pochette (cover) du pack', () => {
  it('accepte un chemin d\'image relatif valide et rejette le reste', () => {
    const pack = { format: 'resonance-op1-pack', version: 1, name: 'AZ_TEST', target: 'op-1-drum-24', createdAt: '', loudnessTargetLufs: -18, pads: [], convention: { rows: {}, evidence: {}, notes: [] } } as unknown as Op1PackFile;
    expect(validatePack({ ...pack, cover: '03_HARDWARE/OP-1_DRUM_PATCHES/covers/AZ_TEST.jpg' }, { draft: true })).toEqual([]);
    expect(validatePack({ ...pack, cover: '../evil.jpg' }, { draft: true }).length).toBeGreaterThan(0);
    expect(validatePack({ ...pack, cover: 'C:/abs/AZ_TEST.jpg' }, { draft: true }).length).toBeGreaterThan(0);
    expect(validatePack({ ...pack, cover: 'covers/AZ_TEST.exe' }, { draft: true }).length).toBeGreaterThan(0);
  });
  it('coverFileName / coverRelPath nomment selon le format vendeur', () => {
    expect(coverFileName('AZ_808_KIT')).toBe('AZ_808_KIT.jpg');
    expect(coverRelPath('AZ_808_KIT')).toBe('03_HARDWARE/OP-1_DRUM_PATCHES/covers/AZ_808_KIT.jpg');
  });
});


describe('pack v2 quality and editing', () => {
  it('retains the original v1 reader while v2 roundtrips pad settings into APPL', async () => {
    const edit = { ...sliceWithSource(0, 'audit/tone.wav'), pitch: 7, reverse: true, playmode: 1 as const, volume: 1234,
      sourceStartSec: .05, sourceEndSec: .2 };
    const pack = packFromSlices('AUDIT', [edit], convention, null);
    expect(pack.version).toBe(2);
    expect(pack.pads[0]).toMatchObject({ pitch: 7, reverse: true, playmode: 1, volume: 1234, sourceStartSec: .05, sourceEndSec: .2 });
    const mat = await materializePack(pack, async () => tone(.5), fakeBuffer);
    expect(mat.slices[0]).toMatchObject({ pitch: 7, reverse: true, playmode: 1, volume: 1234, sourceStartSec: .05, sourceEndSec: .2 });
    expect(mat.slices[0].endSec).toBeCloseTo(.15, 5);
    const meta = readOp1PatchMeta(await mat.aif.arrayBuffer());
    expect((meta.json as any).pitch[0]).toBe(7);
    expect((meta.json as any).volume[0]).toBe(1234);
    expect(validatePack({ ...pack, version: 1 })).toEqual([]);
    expect(validatePack({ ...pack, pads: [{ ...pack.pads[0], volume: NaN }] }).length).toBeGreaterThan(0);
  });
  it('does not confuse a structurally valid silence patch with a ready kit', async () => {
    const pack = packFromSlices('AUDIT', Array.from({ length: 24 }, (_, i) => sliceWithSource(i, `audit/${i}.wav`)), convention, null);
    const mat = await materializePack(pack, async () => { throw new Error('missing'); }, fakeBuffer);
    expect(mat.missing).toHaveLength(24);
    const meta = readOp1PatchMeta(await mat.aif.arrayBuffer());
    expect(meta.conforms).toBe(true);
    expect(mat.quality.ready).toBe(false);
    expect(() => requireReadyPack(mat)).toThrow('Kit incomplet');
  });
  it('loads one source once even if aliased; 24 names are not six distinct sources', async () => {
    const pack = packFromSlices('AUDIT', Array.from({ length: 24 }, (_, i) => sliceWithSource(i, 'audit/one.wav')), convention, null);
    let reads = 0;
    const mat = await materializePack(pack, async () => { reads++; return tone(.2); }, fakeBuffer);
    expect(reads).toBe(1);
    expect(mat.quality.distinct).toBe(1);
    expect(() => requireReadyPack(mat)).toThrow('Kit incomplet');
  });
});
