import { describe, expect, it } from 'vitest';
import { decodeWav, encodeWav24 } from '../../tools/wav-node.mts';

/** Construit un WAV WAVE_FORMAT_EXTENSIBLE (0xFFFE) 24-bit, comme ffmpeg. */
function extensibleWav24(samples: number[], rate = 44100, channels = 1): Buffer {
  const bits = 24;
  const bps = bits / 8;
  const dataSize = samples.length * channels * bps;
  const fmtSize = 40;
  const buf = Buffer.alloc(12 + 8 + fmtSize + 8 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(4 + 8 + fmtSize + 8 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(fmtSize, 16);
  buf.writeUInt16LE(0xfffe, 20); // WAVE_FORMAT_EXTENSIBLE
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * channels * bps, 28);
  buf.writeUInt16LE(channels * bps, 32);
  buf.writeUInt16LE(bits, 34);
  buf.writeUInt16LE(22, 36); // cbSize
  buf.writeUInt16LE(bits, 38); // wValidBitsPerSample
  buf.writeUInt32LE(0, 40); // dwChannelMask
  // SubFormat GUID PCM {00000001-0000-0010-8000-00AA00389B71}
  buf.writeUInt32LE(1, 44);
  buf.writeUInt16LE(0, 48);
  buf.writeUInt16LE(0x0010, 50);
  buf.set([0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71], 52);
  buf.write('data', 60);
  buf.writeUInt32LE(dataSize, 64);
  samples.forEach((s, i) => buf.writeIntLE(Math.round(s * 8388608), 68 + i * bps, 3));
  return buf;
}

describe('decodeWav', () => {
  it('décode un WAV 16-bit PCM classique (roundtrip encodeWav24)', () => {
    const src = [new Float32Array([0, 0.5, -0.5, 1])];
    const wav = decodeWav(encodeWav24(src, 44100));
    expect(wav).not.toBeNull();
    expect(wav!.bitDepth).toBe(24);
    expect(wav!.codec).toBe(1);
    expect(wav!.channels[0][1]).toBeCloseTo(0.5, 4);
  });

  it('décode un WAV WAVE_FORMAT_EXTENSIBLE 24-bit (sortie ffmpeg pcm_s24le)', () => {
    const buf = extensibleWav24([0, 0.25, -0.25]);
    const wav = decodeWav(buf);
    expect(wav).not.toBeNull();
    expect(wav!.codec).toBe(1); // résolu via le SubFormat
    expect(wav!.bitDepth).toBe(24);
    expect(wav!.sampleRate).toBe(44100);
    expect(wav!.channels[0][1]).toBeCloseTo(0.25, 4);
    expect(wav!.channels[0][2]).toBeCloseTo(-0.25, 4);
  });

  it('refuse toujours un vrai codec non PCM (ex: 0xFFFE avec SubFormat inconnu)', () => {
    const buf = extensibleWav24([0, 0.5]);
    buf.writeUInt32LE(0x55, 44); // SubFormat bidon
    expect(decodeWav(buf)).toBeNull();
  });
});

it('refuses truncated, foreign and empty WAV rather than silently accepting part of a source', () => {
  const wav = encodeWav24([new Float32Array([0.3, -0.5, 0.7])], 24000);
  expect(wav.length % 2).toBe(0);
  expect(decodeWav(wav)?.channels[0].length).toBe(3);
  expect(decodeWav(wav.subarray(0, -3))).toBeNull();
  const alien = Buffer.from(wav); alien.write('NOPE', 8);
  expect(decodeWav(alien)).toBeNull();
  expect(decodeWav(encodeWav24([new Float32Array(0)], 24000))).toBeNull();
});
