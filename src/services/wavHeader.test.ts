import { describe, expect, it } from 'vitest';

import { readWavHeader } from './wavHeader';

import { encodeWav24 } from '../../tools/wav-node.mts';

const wav = (rate: number, channels: number, frames: number, bits = 24): Uint8Array => {
  if (bits === 24) return new Uint8Array(encodeWav24(Array.from({ length: channels }, () => new Float32Array(frames).fill(0.01)), rate));
  // 16-bit PCM hand-rolled
  const dataSize = frames * channels * 2;
  const out = new Uint8Array(44 + dataSize);
  const v = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  v.setUint32(4, 36 + dataSize, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  out.set([0x66, 0x6d, 0x74, 0x20], 12); // 'fmt '
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36); // data
  v.setUint32(40, dataSize, true);
  return out;
};

// E16 (P0): the real sample rate of a source must be readable from its header
// before any treatment, so a 96 kHz master is never mistaken for 44.1 kHz.
describe('E16 — readWavHeader reads the true WAV characteristics', () => {

  it('reads rate/channels/bits of 24-bit and 16-bit WAVs', () => {
    expect(readWavHeader(wav(96000, 2, 100))).toMatchObject({ sampleRate: 96000, channels: 2, bits: 24, codec: 1, dataSize: 100 * 2 * 3 });
    expect(readWavHeader(wav(44100, 1, 50, 16))).toMatchObject({ sampleRate: 44100, channels: 1, bits: 16, codec: 1 });
    expect(readWavHeader(wav(48000, 1, 10, 16))!.sampleRate).toBe(48000);
  });

  it('reads the 24-bit encoder output at its native rate', () => {
    const h = readWavHeader(new Uint8Array(encodeWav24([new Float32Array(240).fill(0.1)], 24000)));
    expect(h).toMatchObject({ sampleRate: 24000, channels: 1, bits: 24, codec: 1 });
  });

  it('refuses non-WAV and inconsistent headers', () => {
    expect(readWavHeader(new Uint8Array(10))).toBeNull();
    expect(readWavHeader(new TextEncoder().encode('not a wav at all.................'))).toBeNull();
    const bad = wav(44100, 2, 10, 16);
    new DataView(bad.buffer).setUint16(32, 7, true); // blockAlign incohérent
    expect(readWavHeader(bad)).toBeNull();
  });
});
