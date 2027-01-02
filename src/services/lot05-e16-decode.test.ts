import { beforeEach, describe, expect, it, vi } from 'vitest';

// Faux contexte realtime à 44,1 kHz (l'horloge de la machine de l'audit E16)
const realtimeCalls: string[] = [];
const fakeNode = () => ({
  gain: { value: 0, setValueAtTime: () => undefined },
  pan: { value: 0 },
  frequency: { value: 0 },
  type: '',
  fftSize: 0,
  smoothingTimeConstant: 0,
  connect: () => undefined,
});
const fakeCtx = {
  sampleRate: 44100,
  state: 'running',
  currentTime: 0,
  resume: () => Promise.resolve(),
  createGain: fakeNode,
  createAnalyser: fakeNode,
  createBiquadFilter: fakeNode,
  createStereoPanner: fakeNode,
  decodeAudioData: async (buf: ArrayBuffer) => {
    realtimeCalls.push('realtime');
    return { sampleRate: 44100, length: buf.byteLength / 4, numberOfChannels: 1, duration: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer;
  },
};

vi.mock('./audioGraph', () => ({
  audioGraph: { getContext: () => fakeCtx, getMasterInput: () => fakeNode() },
}));

// Faux OfflineAudioContext qui décode "au taux du fichier"
const offlineRates: number[] = [];
class FakeOfflineAudioContext {
  sampleRate: number;
  constructor(_channels: number, _length: number, sampleRate: number) { this.sampleRate = sampleRate; offlineRates.push(sampleRate); }
  decodeAudioData(buf: ArrayBuffer) {
    return Promise.resolve({ sampleRate: this.sampleRate, length: buf.byteLength / 4, numberOfChannels: 1, duration: 1, getChannelData: () => new Float32Array(1) } as unknown as AudioBuffer);
  }
}
(globalThis as unknown as { OfflineAudioContext: unknown }).OfflineAudioContext = FakeOfflineAudioContext;

const wav16 = (rate: number, frames = 64): ArrayBuffer => {
  const channels = 1;
  const dataSize = frames * channels * 2;
  const out = new Uint8Array(44 + dataSize);
  const v = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0);
  v.setUint32(4, 36 + dataSize, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8);
  out.set([0x66, 0x6d, 0x74, 0x20], 12);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36);
  v.setUint32(40, dataSize, true);
  return out.buffer;
};

// E16 (P0): a 96 kHz WAV must keep its real rate through decoding — never
// silently resampled to the 44.1 kHz context clock.
describe('E16 — decodeAudioData preserves the source WAV real sample rate', () => {

  beforeEach(() => { realtimeCalls.length = 0; offlineRates.length = 0; });

  it('decodes a 96 kHz WAV at 96 kHz via an offline context, not at 44.1 kHz', async () => {
    const { audioEngine } = await import('./audioEngine');
    const buffer = await audioEngine.decodeAudioData(wav16(96000));
    expect(offlineRates).toEqual([96000]);
    expect(realtimeCalls).toEqual([]);
    expect(buffer.sampleRate).toBe(96000);
  });

  it('decodes a 44.1 kHz WAV on the realtime context as before', async () => {
    const { audioEngine } = await import('./audioEngine');
    const buffer = await audioEngine.decodeAudioData(wav16(44100));
    expect(offlineRates).toEqual([]);
    expect(realtimeCalls).toEqual(['realtime']);
    expect(buffer.sampleRate).toBe(44100);
  });

  it('decodes a 48 kHz WAV at 48 kHz', async () => {
    const { audioEngine } = await import('./audioEngine');
    const buffer = await audioEngine.decodeAudioData(wav16(48000));
    expect(offlineRates).toEqual([48000]);
    expect(buffer.sampleRate).toBe(48000);
  });
});
