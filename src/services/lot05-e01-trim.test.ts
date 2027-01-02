import { describe, expect, it } from 'vitest';

import { audioBufferToWavBlob } from './audioConverter';

/** Stereo AudioBuffer lookalike: channel 0 = left, channel 1 = right. */
const stereo = (left: Float32Array, right: Float32Array): AudioBuffer =>
  ({
    length: left.length,
    sampleRate: 44100,
    numberOfChannels: 2,
    duration: left.length / 44100,
    getChannelData: (c: number) => (c === 0 ? left : right),
  }) as unknown as AudioBuffer;

const zeros = (n: number) => new Float32Array(n);

/** Parse the exported WAV: returns { frames, peakPerChannel[] }. */
const wavData = async (blob: Blob): Promise<{ frames: number; peak: number[] }> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const ascii = (from: number, to: number) => new TextDecoder('latin1').decode(bytes.subarray(from, to));
  expect(ascii(0, 4)).toBe('RIFF');
  let pos = 12;
  let channels = 0;
  let bits = 0;
  let dataStart = -1;
  let dataSize = 0;
  while (pos + 8 <= bytes.length) {
    const tag = ascii(pos, pos + 4);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = view.getUint32(pos + 4, true);
    if (tag === 'fmt ') { channels = view.getUint16(pos + 10, true); bits = view.getUint16(pos + 22, true); }
    if (tag === 'data') { dataStart = pos + 8; dataSize = size; break; }
    pos += 8 + size + (size & 1);
  }
  const bytesPerSample = bits / 8;
  const frames = dataSize / (channels * bytesPerSample);
  const peak = new Array<number>(channels).fill(0);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const o = dataStart + (i * channels + c) * bytesPerSample;
      const v = bits === 16 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getInt16(o, true) / 32768 : 0;
      if (Math.abs(v) > peak[c]) peak[c] = Math.abs(v);
    }
  }
  return { frames, peak };
};

// E01 (P0): the trim threshold must be computed on the effective mix decision
// or on the max across channels — an impulse present only on the right
// channel must never collapse the export to a silent frame.
describe('E01 — trimSilence sees every channel, never channel 0 alone', () => {

  it('monoSum keeps an impulse present only on the right channel', async () => {
    const left = zeros(400);
    const right = zeros(400);
    right[100] = 0.5;
    const { peak } = await wavData(audioBufferToWavBlob(stereo(left, right), {
      bitDepth: 16, monoSum: true, trimSilence: true, silenceThresholdDb: -48, removeDc: false,
    }));
    expect(peak[0]).toBeGreaterThan(0.3); // 0.5 * 0.707 pan-law
  });

  it('monoSum keeps an impulse present only on the left channel', async () => {
    const left = zeros(400);
    const right = zeros(400);
    left[100] = 0.5;
    const { peak } = await wavData(audioBufferToWavBlob(stereo(left, right), {
      bitDepth: 16, monoSum: true, trimSilence: true, silenceThresholdDb: -48, removeDc: false,
    }));
    expect(peak[0]).toBeGreaterThan(0.3);
  });

  it('stereo export (no monoSum) keeps the right channel impulse', async () => {
    const left = zeros(400);
    const right = zeros(400);
    right[250] = 0.5;
    const { peak } = await wavData(audioBufferToWavBlob(stereo(left, right), {
      bitDepth: 16, trimSilence: true, silenceThresholdDb: -48, removeDc: false,
    }));
    expect(peak[1]).toBeGreaterThan(0.3);
  });

  it('anti-phase stereo keeps both channels (no silent export)', async () => {
    const left = zeros(400);
    const right = zeros(400);
    left[100] = 0.5;
    right[100] = -0.5;
    const { peak } = await wavData(audioBufferToWavBlob(stereo(left, right), {
      bitDepth: 16, trimSilence: true, silenceThresholdDb: -48, removeDc: false,
    }));
    expect(peak[0]).toBeGreaterThan(0.3);
    expect(peak[1]).toBeGreaterThan(0.3);
  });

  it('a truly silent buffer still trims down to one silent frame', async () => {
    const { frames, peak } = await wavData(audioBufferToWavBlob(stereo(zeros(400), zeros(400)), {
      bitDepth: 16, monoSum: true, trimSilence: true, silenceThresholdDb: -48, removeDc: false,
    }));
    expect(frames).toBe(1);
    expect(peak[0]).toBe(0);
  });
});
