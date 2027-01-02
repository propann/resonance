import { describe, expect, it } from 'vitest';

import { encodeOp1DrumPatch, encodeOp1SamplerPatch, readOp1PatchMeta, OP1_SAMPLE_RATE } from './hardware/op1og';
import { assertAudibleExport, encodeOp1AiffPatch } from './op1Composite';

/** Minimal AudioBuffer lookalike for the pure encoder path. */
const buf = (rate: number, frames: number, fill = 0.25): AudioBuffer =>
  ({
    sampleRate: rate,
    length: frames,
    numberOfChannels: 1,
    duration: frames / rate,
    getChannelData: () => Float32Array.from({ length: frames }, (_, i) => fill * Math.sin(2 * Math.PI * 220 * i / rate)),
  }) as unknown as AudioBuffer;

const metaOf = async (blob: Blob) => readOp1PatchMeta(await blob.arrayBuffer());

// N13 (P0): encoding a 48 kHz source directly used to write a 44.1 kHz header
// over 48 kHz frames — announced 0.1088435 s for a 0.1 s source, "conforms".
describe('N13 — OP-1 AIFF export resamples really to 44.1 kHz or refuses', () => {

  it('a 48 kHz / 0.1 s source encodes as 44100 Hz / 4410 frames / 0.1 s', async () => {
    const blob = encodeOp1DrumPatch(buf(48000, 4800), [{ startSec: 0, endSec: 0.1 }], 'Test');
    const meta = await metaOf(blob);
    expect(meta.error).toBeUndefined();
    expect(meta.sampleRate).toBe(OP1_SAMPLE_RATE);
    expect(meta.frames).toBe(4410); // 0.1 s at 44.1 kHz, not 4800
    expect(meta.durationSec).toBeCloseTo(0.1, 3);
    expect(meta.conforms).toBe(true);
  });

  it('a 44.1 kHz source keeps its exact frame count', async () => {
    const blob = encodeOp1SamplerPatch(buf(44100, 4410), { name: 'S' });
    const meta = await metaOf(blob);
    expect(meta.frames).toBe(4410);
    expect(meta.durationSec).toBeCloseTo(0.1, 3);
    expect(meta.conforms).toBe(true);
  });

  it('an invalid source rate is refused, never silently encoded', () => {
    expect(() => encodeOp1DrumPatch(buf(0, 100), [], 'X')).toThrow();
    expect(() => encodeOp1SamplerPatch(buf(Number.NaN, 100), { name: 'X' })).toThrow();
  });
});

// N14 (P0): a truncated SSND chunk was reported as an error but still marked
// conforms=true.
describe('N14 — readOp1PatchMeta refuses truncated/invalid files as non-conforme', () => {

  it('a valid patch conforms', async () => {
    const meta = await metaOf(encodeOp1SamplerPatch(buf(44100, 4410), { name: 'S' }));
    expect(meta.conforms).toBe(true);
    expect(meta.error).toBeUndefined();
  });

  it('a truncated SSND is an error AND non-conforme', async () => {
    const bytes = new Uint8Array(await (await metaOf(encodeOp1SamplerPatch(buf(44100, 4410), { name: 'S' })) && encodeOp1SamplerPatch(buf(44100, 4410), { name: 'S' })).arrayBuffer());
    const cut = bytes.subarray(0, bytes.length - 10); // SSND data cut short
    const meta = readOp1PatchMeta(cut.buffer.slice(cut.byteOffset, cut.byteOffset + cut.byteLength));
    expect(meta.conforms).toBe(false);
    expect(meta.error).toBeTruthy();
  });

  it('a truncated chunk header mid-file is non-conforme too', async () => {
    const bytes = new Uint8Array(await encodeOp1SamplerPatch(buf(44100, 4410), { name: 'S' }).arrayBuffer());
    const cut = bytes.subarray(0, Math.floor(bytes.length / 2));
    const meta = readOp1PatchMeta(cut.buffer.slice(cut.byteOffset, cut.byteOffset + cut.byteLength));
    expect(meta.conforms).toBe(false);
    expect(meta.error).toBeTruthy();
  });
});

// N15 (P0): a quick-kit built from a silent source used to ship a "conforme"
// 12 s AIF with peak 0 through the engine path. The ready-export gate refuses
// it; the draft path (materializePack) keeps producing its structural AIF.
describe('N15 — common validity gate on ready exports, drafts stay allowed', () => {

  it('assertAudibleExport refuses a fully silent composite', () => {
    expect(() => assertAudibleExport(buf(44100, Math.floor(12 * 44100), 0))).toThrow(/audible/i);
  });

  it('assertAudibleExport accepts an audible composite', () => {
    expect(() => assertAudibleExport(buf(44100, Math.floor(12 * 44100), 0.25))).not.toThrow();
  });

  it('the draft path still encodes a silent buffer as a structural AIF (not ready)', async () => {
    const blob = encodeOp1AiffPatch(buf(44100, Math.floor(12 * 44100), 0), [], 'DraftKit');
    const meta = await metaOf(blob);
    expect(meta.conforms).toBe(true); // structurellement valide = brouillon, jamais "ready"
  });

  it('an audible buffer still encodes and conforms', async () => {
    const audible = buf(44100, Math.floor(12 * 44100), 0.25);
    const blob = encodeOp1AiffPatch(audible, [], 'AudibleKit');
    const meta = await metaOf(blob);
    expect(meta.conforms).toBe(true);
  });
});
