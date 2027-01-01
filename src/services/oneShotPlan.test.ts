import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { planOneShots, validatedFrameRegions } from './oneShotPlan';
import { detectAutoSlices } from './audioAnalyzer';
import { exportSlicesZip } from './audioConverter';
import { decodeWav } from '../../tools/wav-node.mts';
import type { SampleItem } from '../types/sample';
const pcm = (channels: Float32Array[], rate: number) =>
  ({
    sampleRate: rate,
    length: channels[0].length,
    duration: channels[0].length / rate,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
  }) as unknown as AudioBuffer;
function signal(rate: number) {
  return Float32Array.from({ length: Math.round(rate * 1.5) }, (_, i) => {
    const t = i / rate;
    return [0.13, 0.52, 0.9].some((start) => t >= start && t < start + 0.06)
      ? 1.05 * Math.sin(t * 2 * Math.PI * 800)
      : 0;
  });
}
describe('one-shot candidate planning', () => {
  it('refuses silence and DC rather than inventing a first hit; sustained signal is for review', () => {
    const dc = new Float32Array(96000).fill(0.1);
    expect(planOneShots(pcm([dc], 24000)).regions).toEqual([]);
    expect(detectAutoSlices(pcm([new Float32Array(1200)], 24000))).toEqual([]);
    const held = Float32Array.from({ length: 96000 }, (_, i) => 0.3 * Math.sin(i / 15));
    expect(planOneShots(pcm([held], 24000)).regions).toEqual([]);
  });
  it('detects 3 right-channel or antiphase pulses with stable nonoverlapping exact boundaries across rates', () => {
    let previous: number[] = [];
    for (const rate of [24000, 44100, 96000]) {
      const right = signal(rate),
        left = new Float32Array(right.length);
      const source = pcm([left, right], rate);
      const plan = planOneShots(source);
      expect(plan.regions).toHaveLength(3);
      expect(plan.regions).toEqual(planOneShots(source).regions);
      expect(detectAutoSlices(source, { sensitivity: 0.6 })).toEqual(plan.regions);
      const ranges = validatedFrameRegions(source, plan.regions);
      expect(ranges.every((r, i) => i === 0 || r.start >= ranges[i - 1].end)).toBe(true);
      const starts = plan.regions.map((r) => r.startSec);
      expect(starts.every((t, i) => Math.abs(t - [0.13, 0.52, 0.9][i]) < 0.015)).toBe(true);
      if (previous.length)
        expect(starts.every((t, i) => Math.abs(t - previous[i]) < 0.006)).toBe(true);
      previous = starts;
      const anti = pcm([right, Float32Array.from(right, (v) => -v)], rate);
      expect(planOneShots(anti).regions).toEqual(plan.regions);
    }
  });
  it('exports exact Float32 frames, rate, stereo, no gain/shaping, valid SHA manifest and no source mutation', async () => {
    const rate = 48000,
      right = signal(rate),
      left = new Float32Array(right.length);
    const source = pcm([left, right], rate);
    const before = Float32Array.from(right);
    const plan = planOneShots(source);
    const blob = await exportSlicesZip(
      {
        name: 'Probe',
        id: 'fixture',
        originalFileName: 'probe.wav',
        audioBuffer: source,
      } as SampleItem,
      plan.regions,
      plan.settings
    );
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const manifest = JSON.parse(await zip.file('Probe_slices/MANIFEST.json')!.async('string'));
    expect(manifest.source.rate).toBe(rate);
    expect(manifest.source.channels).toBe(2);
    expect(manifest.source.pcmSha256PerChannel).toHaveLength(2);
    expect(manifest.outputs).toHaveLength(3);
    for (const out of manifest.outputs) {
      const bytes = await zip.file(`Probe_slices/${out.fileName}`)!.async('nodebuffer');
      const wav = decodeWav(bytes)!;
      expect(wav.sampleRate).toBe(rate);
      expect(wav.bitDepth).toBe(32);
      expect(wav.channels[0]).toEqual(left.slice(out.startFrame, out.endFrameExclusive));
      expect(wav.channels[1]).toEqual(right.slice(out.startFrame, out.endFrameExclusive));
      expect(out.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(right).toEqual(before);
    await expect(
      exportSlicesZip({ name: 'Probe', audioBuffer: source } as SampleItem, [])
    ).rejects.toThrow('Aucune région');
  });
});

it('cap never folds unreviewed tail into final pad; rejects overlap and silence on manual export', () => {
  const source = pcm([signal(24000)], 24000);
  const full = planOneShots(source);
  const capped = planOneShots(source, { maxSlices: 1 });
  expect(capped.regions).toEqual(full.regions.slice(0, 1));
  expect(capped.warnings.some((w) => w.includes('Limite'))).toBe(true);
  expect(() =>
    validatedFrameRegions(source, [full.regions[0], { ...full.regions[0], id: 'duplicate' }])
  ).toThrow('Bornes');
  expect(() =>
    validatedFrameRegions(source, [{ ...full.regions[0], startSec: 0, endSec: 0.04 }])
  ).toThrow('sans signal');
});
