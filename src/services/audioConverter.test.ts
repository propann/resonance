import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { processBatchConvert } from './audioConverter';
import { hydrateManifestEntries } from './libraryManifest';
import type { BatchConvertSettings } from '../types/sample';

const input = hydrateManifestEntries(Array.from({ length: 3 }, (_, i) => ({ fileName: `AUDIT_${i}.wav`, sampleRate: 44100, duration: .01, type: 'kick', path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS' })));
const settings: BatchConvertSettings = { targetFormat: 'wav', sampleRate: 44100, bitDepth: 24, channels: 'original', hardwarePreset: 'studio', normalize: false, loudnessMatch: false, targetLufs: -18, targetPeakDb: -.5,
  removeDcOffset: false, trimSilence: false, silenceThresholdDb: -42, ep133StartingSlot: 1, splitByCategories: false, fileNamePattern: '{name}' };
const tone = () => {
  const data = Float32Array.from({ length: 441 }, (_, i) => i === 100 ? .5 : 0);
  return { length: data.length, sampleRate: 44100, numberOfChannels: 1, duration: .01, getChannelData: () => data } as unknown as AudioBuffer;
};

describe('batch conversion verifies sources before reporting completed files', () => {
  it('rejects the old empty ZIP and does not increment success progress', async () => {
    const progress: number[] = [];
    await expect(processBatchConvert(input, settings, n => progress.push(n))).rejects.toThrow('Son indisponible');
    expect(progress).toEqual([]);
  });
  it('resolves metadata lazily, emits exactly 3 WAV files', async () => {
    const reads: string[] = [];
    const progress: number[] = [];
    const blob = await processBatchConvert(input, settings, n => progress.push(n), async s => {
      reads.push(s.name);
      return { ...s, audioBuffer: tone() };
    });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toHaveLength(3);
    expect(reads).toHaveLength(3);
    expect(progress).toEqual([1, 2, 3]);
    const bytes = await zip.file(Object.keys(zip.files)[0])!.async('uint8array');
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe('RIFF');
    expect(bytes.byteLength).toBeGreaterThan(44);
  });
  it('rejects a partial batch and name collisions instead of silently overwriting', async () => {
    const progress: number[] = [];
    await expect(processBatchConvert(input, settings, n => progress.push(n), async s => {
      if (s.id === input[1].id) throw new Error('source absente');
      return { ...s, audioBuffer: tone() };
    })).rejects.toThrow('source absente');
    expect(progress).toEqual([1]);
    await expect(processBatchConvert(input, { ...settings, fileNamePattern: 'same' }, undefined,
      async s => ({ ...s, audioBuffer: tone() }))).rejects.toThrow('double');
  });
});
