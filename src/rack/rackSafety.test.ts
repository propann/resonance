/** Lot D du registre : rack, patchs, caches, MIDI et nommage. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rack, ensureWorklet, renderRackOffline } from './Rack';
import { registerModule } from './registry';
import { buildCarrier } from './useLiveRack';
import type { RackModuleDef } from './types';
import { cacheBlobUrl, cacheBuffer, cacheBytes, clearBufferCache, getCachedBlobUrl, getCachedBuffer } from '../services/audioBufferCache';
import { bindMidiAccess, type MidiAccessLike } from '../hooks/useMidiInput';
import { planBatchNaming } from '../services/sampleNamingConvention';
import { hydrateManifestEntries } from '../services/libraryManifest';
import { exportMultipleWavsAsZip } from '../services/audioConverter';
import { validatePack } from '../services/op1Pack';

const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
const ctx = { createGain: node, sampleRate: 44100 } as unknown as BaseAudioContext;
const build = vi.fn();
registerModule({ type: 'test.part', kind: 'insert', label: 'x', name: 'x', params: [], createNode: (...a: unknown[]) => build(...a) } as unknown as RackModuleDef);
const state = (...ids: string[]) => ({ version: 1, modules: ids.map((id) => ({ id, type: 'test.part', enabled: true, params: {} })) }) as never;
const part = () => ({ input: node(), output: node(), update: vi.fn(), dispose: vi.fn() });

describe('rack', () => {
  beforeEach(() => { build.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  it('dit quel module manque et refuse de rendre sans lui (N21)', async () => {
    build.mockResolvedValueOnce(part()).mockRejectedValue(new Error('worklet absent'));
    const rack = new Rack(ctx);
    await rack.setState(state('a', 'b'));
    expect(rack.moduleCount).toBe(1);
    expect(rack.failures).toEqual([{ id: 'b', type: 'test.part', message: 'worklet absent' }]);
    vi.stubGlobal('OfflineAudioContext', function () { return ctx; });
    const source = { sampleRate: 44100, numberOfChannels: 1, length: 10 } as AudioBuffer;
    await expect(renderRackOffline(state('b'), source)).rejects.toThrow('hors service');
  });

  it('libère ce qui arrive après la fermeture (N22)', async () => {
    const late = part();
    let finish!: (n: unknown) => void;
    build.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const rack = new Rack(ctx);
    const pending = rack.setState(state('a'));
    rack.dispose();
    finish(late);
    await pending;
    expect(rack.moduleCount).toBe(0);
    expect(late.dispose).toHaveBeenCalledTimes(1);
  });

  it('retente un worklet raté, une seule fois à la fois (N23)', async () => {
    const addModule = vi.fn().mockRejectedValueOnce(new Error('réseau')).mockResolvedValue(undefined);
    const audio = { audioWorklet: { addModule } } as unknown as BaseAudioContext;
    await expect(ensureWorklet(audio, 'u')).rejects.toThrow('réseau');
    await Promise.all([ensureWorklet(audio, 'u'), ensureWorklet(audio, 'u')]);
    expect(addModule).toHaveBeenCalledTimes(2);
  });

  it.each([24000, 96000])('allonge un son de %i Hz à quatre secondes justes (N12)', (rate) => {
    const made = { createBuffer: (_c: number, length: number, r: number) => { const d = new Float32Array(length); return { length, duration: length / r, getChannelData: () => d }; }, sampleRate: 44100 } as unknown as BaseAudioContext;
    const data = new Float32Array(rate * 3).fill(0.5);
    const carrier = buildCarrier(made, { sampleRate: rate, numberOfChannels: 1, duration: 3, length: data.length, getChannelData: () => data } as unknown as AudioBuffer, true)!;
    expect(carrier.duration).toBe(4);
    expect(carrier.getChannelData(0)[data.length - 1]).toBe(0.5);
  });
});

describe('patchs du rack (E04)', () => {
  it('garde les deux quand on enregistre en même temps', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    const { deleteRackPatch, listRackPatches, renameRackPatch, saveRackPatch } = await import('../services/rackPatches');
    await Promise.all([saveRackPatch('A', state('a')), saveRackPatch('B', state('b'))]);
    const [first, second] = await listRackPatches();
    await Promise.all([renameRackPatch(first.id, 'C'), deleteRackPatch(second.id), saveRackPatch('D', state('d'))]);
    expect((await listRackPatches()).map((p) => p.name).sort()).toEqual(['C', 'D']);
  });
});

describe('mémoire des sons (N03)', () => {
  const sound = (channels: number, seconds: number, rate: number) => ({ duration: seconds, length: seconds * rate, numberOfChannels: channels, sampleRate: rate }) as AudioBuffer;
  it('reste bornée en octets et rend les adresses des fichiers', () => {
    clearBufferCache();
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    for (let i = 0; i < 10000; i++) {
      cacheBuffer(`s${i}`, sound(2, 10, 96000));
      cacheBlobUrl(`s${i}`, `blob:${i}`, 1e6);
    }
    expect(cacheBytes()).toBeLessThanOrEqual(600 * 48000 * 8);
    expect(getCachedBuffer('s9999')).toBeDefined();
    expect(getCachedBlobUrl('s9999')?.url).toBe('blob:9999');
    expect(getCachedBlobUrl('s0')).toBeUndefined();
    const held = Array.from({ length: 10000 }, (_, i) => getCachedBlobUrl(`s${i}`)).filter(Boolean).length;
    expect(revoke).toHaveBeenCalledTimes(10000 - held);
    clearBufferCache();
    expect(revoke).toHaveBeenCalledTimes(10000);
    expect(cacheBytes()).toBe(0);
    revoke.mockRestore();
  });
});

describe('MIDI (N17, N18, N84)', () => {
  const port = (id: string) => ({ id, name: id, state: 'connected', onmidimessage: null as null | ((e: { data: Uint8Array }) => void) });
  const say = (p: ReturnType<typeof port>, ...data: number[]) => p.onmidimessage?.({ data: Uint8Array.from(data) });
  it('suit un clavier branché après coup, filtre le canal et relâche tout à la fin', () => {
    const a = port('a'), b = port('b');
    const inputs = new Map([['a', a]]);
    const access = { inputs, onstatechange: null } as unknown as MidiAccessLike;
    const press = vi.fn(), release = vi.fn(), report = vi.fn();
    const stop = bindMidiAccess(access, '', press, release, report, 2);
    say(a, 0x90, 60, 90); // canal 1 : ignoré
    expect(press).not.toHaveBeenCalled();
    inputs.set('b', b);
    access.onstatechange!();
    expect(report.mock.lastCall![0].ports).toHaveLength(2);
    say(b, 0x91, 61, 45);
    expect(press).toHaveBeenCalledWith(61, 45);
    stop();
    expect(release).toHaveBeenCalledWith(61);
    expect(b.onmidimessage).toBeNull();
  });
});

describe('nommage par lot (N59 à N61)', () => {
  const samples = hydrateManifestEntries(['x', 'x'].map((_, i) => ({ path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName: 'AZ_Kick_probe.wav', type: 'kick', sampleRate: 44100, id: i })));
  it('propose les vrais dossiers, des noms uniques en .wav, sans toucher aux sons', async () => {
    const before = JSON.stringify(samples);
    const plan = planBatchNaming(samples);
    expect(plan.every((p) => /^01_ONE_SHOTS\/01_DRUMS\/01_KICKS\/[^/]+\.wav$/.test(p.exportPath))).toBe(true);
    expect(new Set(plan.map((p) => p.exportPath)).size).toBe(2);
    expect(JSON.stringify(samples)).toBe(before);
    const data = new Float32Array(10).fill(0.1);
    const audioBuffer = { length: 10, sampleRate: 44100, numberOfChannels: 1, duration: 10 / 44100, getChannelData: () => data } as unknown as AudioBuffer;
    const zip = await exportMultipleWavsAsZip(plan.map((p) => ({ sample: p.sample, destinationPath: p.exportPath })), { resolveAudio: async (s) => ({ ...s, audioBuffer }) });
    expect(zip.size).toBeGreaterThan(100);
  });
});

describe('structure d’un pack (E05)', () => {
  const pack = {
    format: 'resonance-op1-pack', version: 2, name: 'K', target: 'op-1-drum-24', createdAt: '2027-01-01T00:00:00Z', loudnessTargetLufs: -18, pads: [],
    convention: { rows: { kick: 1, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 }, evidence: {}, notes: [] },
  };
  it('exige une convention complète et des réglages valides', () => {
    expect(validatePack(pack)).toEqual([]);
    for (const bad of [{ convention: undefined }, { convention: { ...pack.convention, rows: { kick: 99 } } }, { punch: { ratio: 'x' } }, { createdAt: 'hier' }, { loudnessTargetLufs: NaN }]) {
      expect(validatePack({ ...pack, ...bad })).not.toEqual([]);
    }
  });
});
