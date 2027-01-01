/** Lot C du registre : conversion, formats OP-1 / EP-133 et lecture. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioBufferToWavBlob } from './audioConverter';
import { resampleBuffer, resampleChannel } from './resample';
import { calculateTruePeakDb } from './audioLoudnessStandard';
import { decodeNativeWav } from './nativeWav';
import { allocateEp133Slots, ep133SlotRange } from './hardware/ep133';
import { encodeOp1DrumPatch, encodeOp1SamplerPatch, readOp1PatchMeta, writeOp1Aiff } from './hardware/op1og';
import {
  OP1_SYNTH_FRAMES, decodeSynthPatchAudio, defaultSynthPatchJson, encodeOp1SynthPatch, fitSynthFrames,
  readOp1SynthPatchInfo, synthPatchProblem,
} from './op1SynthPatch';
import { renderRegionChannels } from '../components/waveform/gainEnvelope';

const audio = (rate: number, ...channels: Float32Array[]) => ({
  sampleRate: rate, length: channels[0].length, duration: channels[0].length / rate,
  numberOfChannels: channels.length, getChannelData: (c: number) => channels[c],
}) as unknown as AudioBuffer;
const sine = (freq: number, rate: number, seconds: number, gain = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => gain * Math.sin((2 * Math.PI * freq * i) / rate));
const rms = (data: Float32Array) => Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
const middle = (data: Float32Array) => data.subarray(Math.floor(data.length * 0.1), Math.floor(data.length * 0.9));
const wav = async (blob: Blob) => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { bytes, decoded: decodeNativeWav(bytes, true)! };
};

describe('rééchantillonnage filtré (E12, N73)', () => {
  it('retire ce qui dépasse la bande de sortie', () => {
    const out = resampleChannel(sine(30000, 96000, 0.2), 96000, 44100);
    expect(rms(middle(out))).toBeLessThan(0.5e-4); // > 75 dB sous l'entrée
  });
  it.each([[96000, 44100], [48000, 44100], [44100, 48000], [22050, 44100]])('garde niveau, durée et hauteur de %i vers %i', (from, to) => {
    const out = resampleChannel(sine(1000, from, 0.2), from, to);
    expect(out.length).toBe(Math.round(0.2 * to));
    const wanted = sine(1000, to, 0.2);
    const error = Math.max(...middle(out.map((v, i) => Math.abs(v - wanted[i]))));
    expect(error).toBeLessThan(2e-4);
  });
  it('laisse une constante intacte et garde l’attaque', () => {
    const out = resampleChannel(new Float32Array(4800).fill(0.5), 48000, 44100);
    expect(Math.max(...out.map((v) => Math.abs(v - 0.5)))).toBeLessThan(1e-5);
  });
  it('rend la source elle-même sans changement de taux, refuse un taux absurde', () => {
    const source = audio(44100, sine(100, 44100, 0.01));
    expect(resampleBuffer(source, 44100)).toBe(source);
    for (const rate of [0, -1, NaN, 1e9]) expect(() => resampleBuffer(source, rate)).toThrow('invalide');
  });
  it('sert aussi au calage des patchs synthé', () => {
    const { left } = fitSynthFrames(audio(96000, sine(30000, 96000, 0.2)));
    expect(rms(left.subarray(1000, 7000))).toBeLessThan(1e-4);
    expect(left.subarray(8820).every((v) => v === 0)).toBe(true);
  });
});

describe('écriture WAV (E01, E02)', () => {
  const impulse = () => { const d = new Float32Array(400); d[200] = 0.5; return d; };
  const none = () => new Float32Array(400);
  it.each([
    ['droite seule', none(), impulse(), 0.25],
    ['gauche seule', impulse(), none(), 0.25],
    ['stéréo', impulse(), impulse(), 0.5],
  ])('retire le silence sans perdre le son : %s', async (_n, left, right, peak) => {
    const { decoded } = await wav(audioBufferToWavBlob(audio(44100, left, right), { monoSum: true, trimSilence: true, removeDc: false }));
    expect(decoded.channels[0]).toHaveLength(1);
    expect(decoded.channels[0][0]).toBeCloseTo(peak, 3);
    const stereo = await wav(audioBufferToWavBlob(audio(44100, left, right), { trimSilence: true, removeDc: false }));
    expect(Math.max(...stereo.decoded.channels.map((c) => c[0]))).toBeCloseTo(0.5, 3);
  });
  it('garde la durée entière quand tout est sous le seuil ou en opposition de phase', async () => {
    const opposed = audio(44100, impulse(), impulse().map((v) => -v));
    for (const source of [opposed, audio(44100, none(), none())]) {
      const { decoded } = await wav(audioBufferToWavBlob(source, { monoSum: true, trimSilence: true }));
      expect(decoded.channels[0]).toHaveLength(400);
    }
  });
  it.each([1, 3, 441])('complète les données impaires : %i trame(s)', async (frames) => {
    for (const bitDepth of [16, 24, 32] as const) {
      const { bytes, decoded } = await wav(audioBufferToWavBlob(audio(44100, new Float32Array(frames).fill(0.25)), { bitDepth, removeDc: false }));
      expect(bytes.length % 2).toBe(0);
      expect(new DataView(bytes.buffer).getUint32(4, true) + 8).toBe(bytes.length);
      expect(decoded.channels[0]).toHaveLength(frames);
      expect(decoded.channels[0][0]).toBeCloseTo(0.25, 3);
    }
  });
  it('refuse des bornes vides', () => {
    expect(() => audioBufferToWavBlob(audio(44100, none()), { startSec: 1, endSec: 0.5 })).toThrow('bornes');
  });
});

describe('emplacements EP-133 (E03)', () => {
  const s = (type: string, ep133Slot?: number, category = 'one-shot') => ({ type, category, isLoop: category === 'loop', ep133Slot }) as never;
  it('place chaque son dans la plage de son dossier, sans doublon', () => {
    const places = allocateEp133Slots([s('snare', 1), s('hihat', 2), s('clap', 100), s('snare', 100), s('kick', 5), s('kick', 5), s('kick', undefined, 'loop')]);
    for (const { slot, folder } of places) {
      const { first, last } = ep133SlotRange(folder);
      expect(slot).toBeGreaterThanOrEqual(first);
      expect(slot).toBeLessThanOrEqual(last);
    }
    expect(new Set(places.map((p) => p.slot)).size).toBe(places.length);
    expect(places[2].slot).toBe(100);
    expect(places[6].folder).toContain('900-999');
  });
  it('suit le numéro de départ demandé', () => {
    expect(allocateEp133Slots([s('snare'), s('hihat')], 500).map((p) => p.slot)).toEqual([500, 501]);
  });
  it('refuse un dépassement au lieu de réécrire', () => {
    expect(() => allocateEp133Slots([s('snare'), s('hihat')], 999)).toThrow('impossibles');
    expect(() => allocateEp133Slots(Array.from({ length: 100 }, () => s('kick')))).toThrow('Trop de sons');
  });
});

describe('patchs OP-1 (N13, N14, N69 à N72)', () => {
  const pads = [{ startSec: 0, endSec: 0.1 }];
  it('convertit vraiment une source 48 kHz', async () => {
    const source = audio(48000, sine(1000, 48000, 0.1));
    for (const blob of [encodeOp1DrumPatch(source, pads, 'k'), encodeOp1SamplerPatch(source, { name: 'k' })]) {
      const meta = readOp1PatchMeta(await blob.arrayBuffer());
      expect(meta).toMatchObject({ conforms: true, frames: 4410, sampleRate: 44100 });
    }
  });
  it('ne déclare jamais conforme un fichier abîmé', async () => {
    const good = await encodeOp1DrumPatch(audio(44100, sine(440, 44100, 0.1)), pads, 'k').arrayBuffer();
    expect(readOp1PatchMeta(good).conforms).toBe(true);
    for (const cut of [1, 20, 4000]) expect(readOp1PatchMeta(good.slice(0, good.byteLength - cut))).toMatchObject({ conforms: false, error: expect.any(String) });
    const shifted = good.slice(0);
    const bytes = new Uint8Array(shifted);
    const ssnd = Buffer.from(bytes).indexOf('SSND');
    new DataView(shifted).setUint32(ssnd + 8, 64, false);
    expect(readOp1PatchMeta(shifted).conforms).toBe(false);
    const json = readOp1PatchMeta(good).json!;
    for (const end of [[1, 2], Array(24).fill(-1), Array(24).fill(2 ** 32)]) {
      expect(readOp1PatchMeta(await writeOp1Aiff(new Float32Array(100), { ...json, end }).arrayBuffer()).conforms).toBe(false);
    }
  });
  const meta = () => defaultSynthPatchJson('p', 440);
  const patch = async () => {
    const tone = new Float32Array(OP1_SYNTH_FRAMES).fill(0.25);
    return new Uint8Array(await encodeOp1SynthPatch(tone, tone, meta()).arrayBuffer());
  };
  it('refuse un patch synthé tronqué ou d’un codec inconnu, lit un offset valide', async () => {
    const bytes = await patch();
    expect(readOp1SynthPatchInfo(bytes)?.frames).toBe(OP1_SYNTH_FRAMES);
    const short = bytes.slice(0, 1152);
    expect(readOp1SynthPatchInfo(short)).toBeNull();
    expect(decodeSynthPatchAudio(short)).toBeNull();
    const float = bytes.slice();
    float.set(new TextEncoder().encode('fl32'), Buffer.from(float).indexOf('sowt'));
    expect(readOp1SynthPatchInfo(float)).toBeNull();
    expect(decodeSynthPatchAudio(float)).toBeNull();
    const offset = bytes.slice();
    new DataView(offset.buffer).setUint32(Buffer.from(offset).indexOf('SSND') + 8, 4, false);
    expect(decodeSynthPatchAudio(offset)).toBeNull();
  });
  it('refuse des réglages impossibles à l’écriture comme à la lecture', () => {
    for (const bad of [{ base_freq: -440 }, { adsr: [] }, { synth_version: 99 }, { knobs: [-1, 0, 0, 0, 0, 0, 0, 0] }, { type: 'drum' }]) {
      expect(synthPatchProblem({ ...meta(), ...bad })).toEqual(expect.any(String));
      const silence = new Float32Array(OP1_SYNTH_FRAMES);
      expect(() => encodeOp1SynthPatch(silence, silence, { ...meta(), ...bad } as never)).toThrow('refusé');
    }
    expect(synthPatchProblem(meta())).toBeNull();
  });
});

describe('zone de l’onde (N16)', () => {
  const zone = (startSec: number, endSec: number) => renderRegionChannels([new Float32Array(100).fill(1)], 100, { startSec, endSec, points: [], fadeInMs: 0, fadeOutMs: 0 });
  it('refuse une zone inversée, vide ou hors du son', () => {
    for (const [a, b] of [[0.5, 0.2], [0.5, 0.5], [2, 3], [NaN, 1]]) expect(() => zone(a, b)).toThrow('Zone');
    expect(zone(0.2, 0.5)[0]).toHaveLength(30);
  });
});

describe('lecteur (N07 à N11)', () => {
  const sources: Array<Record<string, any>> = [];
  const gains: number[] = [];
  let now = 0;
  let engine: typeof import('./audioEngine').audioEngine;
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1, setValueAtTime: (v: number) => gains.push(v) }, frequency: { value: 0 }, pan: { value: 0 } });
  const ctx = {
    get currentTime() { return now; },
    createGain: node, createBiquadFilter: node, createStereoPanner: node,
    createAnalyser: () => ({ ...node(), fftSize: 0 }),
    createBuffer: (n: number, length: number, rate: number) => {
      const made = audio(rate, ...Array.from({ length: n }, () => new Float32Array(length)));
      return Object.assign(made, { copyToChannel: (data: Float32Array, c: number) => made.getChannelData(c).set(data) });
    },
    createBufferSource: () => {
      const s: Record<string, any> = { playbackRate: { value: 1 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      sources.push(s);
      return s;
    },
  };
  const clip = () => audio(1000, Float32Array.from({ length: 1000 }, (_, i) => (i === 0 ? 0.5 : i === 999 ? -0.25 : 0)));
  const last = () => sources.at(-1)!;
  beforeEach(async () => {
    vi.resetModules();
    sources.length = 0; gains.length = 0; now = 0;
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.doMock('./audioGraph', () => ({ audioGraph: { getContext: () => ctx, getMasterInput: node } }));
    engine = (await import('./audioEngine')).audioEngine;
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('./audioGraph'); });

  it('annonce la fin naturelle', () => {
    const seen: boolean[] = [];
    engine.subscribe((s) => seen.push(s.isPlaying));
    engine.play(clip(), 'a');
    last().onended();
    expect(seen.at(-1)).toBe(false);
  });
  it('suit la vitesse réelle et la garde au repérage', () => {
    engine.play(clip(), 'a', { pitchSemitones: 12, loudnessGainDb: -6 });
    now = 0.2;
    engine.pause();
    expect(engine.getState().currentTime).toBeCloseTo(0.4);
    engine.play(clip(), 'a', { pitchSemitones: 12, loudnessGainDb: -6 });
    engine.seek(0.3);
    expect(last().playbackRate.value).toBe(2);
    expect(gains.at(-1)).toBeCloseTo(10 ** (-6 / 20));
    expect(last().start).toHaveBeenCalledWith(0, 0.3, 0.7);
  });
  it('retrouve le son d’origine après deux inversions', () => {
    engine.play(clip(), 'a', { reverse: false });
    now = 0.25;
    engine.toggleReverse();
    expect(last().buffer.getChannelData(0)[0]).toBe(-0.25);
    expect(last().start.mock.calls[0][1]).toBeCloseTo(0.75);
    engine.toggleReverse();
    expect(last().buffer.getChannelData(0)[0]).toBe(0.5);
  });
  it('met en pause à l’intérieur de la boucle, et la garde au repérage', () => {
    engine.play(clip(), 'a', { startSec: 0.25, endSec: 0.5, loop: true });
    now = 0.45;
    engine.seek(0.3);
    expect(last()).toMatchObject({ loopStart: 0.25, loopEnd: 0.5 });
    now = 0.45 + 0.4; // 0,3 + 0,4 = 0,7 → 0,45 dans la boucle
    engine.pause();
    expect(engine.getState().currentTime).toBeCloseTo(0.45);
  });
  it('décode un WAV à sa vraie fréquence (E16)', async () => {
    const bytes = await audioBufferToWavBlob(audio(96000, sine(1000, 96000, 0.01)), { bitDepth: 24 }).arrayBuffer();
    const buffer = await engine.decodeAudioData(bytes).catch((e) => e);
    expect(buffer.sampleRate).toBe(96000);
    expect(buffer.length).toBe(960);
  });
});

it('lit les vieux WAV sains : 8 bits, octet de bourrage absent ; refuse un son tronqué', () => {
  const old = (bits: number, data: number[]) => {
    const out = new Uint8Array(44 + data.length), view = new DataView(out.buffer);
    [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']].forEach(([at, tag]) => [...String(tag)].forEach((ch, i) => { out[Number(at) + i] = ch.charCodeAt(0); }));
    view.setUint32(4, out.length - 8, true); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 22050, true); view.setUint32(28, 22050 * bits / 8, true); view.setUint16(32, bits / 8, true); view.setUint16(34, bits, true);
    view.setUint32(40, data.length, true); out.set(data, 44);
    return out;
  };
  const eight = old(8, [128, 255, 0]);
  expect([...decodeNativeWav(eight)!.channels[0]]).toEqual([0, 127 / 128, -1]);
  new DataView(eight.buffer).setUint32(4, eight.length - 7, true); // bourrage annoncé, absent
  expect(decodeNativeWav(eight)?.channels[0]).toHaveLength(3);
  expect(decodeNativeWav(eight, true)).toBeNull();
  expect(decodeNativeWav(old(16, [1, 2, 3, 4]).subarray(0, 47))).toBeNull();
});

it('la crête rapide est exactement celle du calcul complet', () => {
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const sounds = [
    sine(11025, 44100, 0.1).map((v, i) => v * Math.exp(-i / 900)),
    Float32Array.from({ length: 5001 }, (_, i) => noise() * Math.exp(-i / 700)),
    Float32Array.from({ length: 300 }, () => noise() * 0.01),
    Float32Array.from([1, -1, 1]), sine(50, 44100, 0.05),
  ];
  for (const sound of sounds) {
    const full = Math.max(...Array.from(sound, Math.abs), ...Array.from(resampleChannel(sound, 44100, 176400), Math.abs));
    expect(calculateTruePeakDb(audio(44100, sound))).toBe(Math.round(20 * Math.log10(full) * 10) / 10);
  }
});
