import { KIT_PEAK_DBFS } from './audioTargets';
import { describe, expect, it } from 'vitest';

import { buildOp1Composite, inspectOp1Kit, type Op1DrumSlice } from './op1Composite';
import { OP1_MAX_DRUM_SEC, OP1_SAMPLE_RATE, OP1_VOLUME_UNITY } from './hardware/op1og';

/** Plain Float32Array-backed AudioBuffer double: what the Node tools pass in. */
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

function tone(seconds: number, sampleRate = 44100, freq = 440): AudioBuffer {
  const length = Math.floor(seconds * sampleRate);
  const buf = fakeBuffer(1, length, sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < length; i++) d[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / sampleRate);
  return buf;
}

function slice(buffer: AudioBuffer, index: number): Op1DrumSlice {
  return {
    id: `pad-${index}`,
    name: `Pad ${index + 1}`,
    type: 'other',
    startSec: 0,
    endSec: 0,
    pitch: 0,
    reverse: false,
    playmode: 0,
    volume: OP1_VOLUME_UNITY,
    audioBuffer: buffer,
  };
}

describe('buildOp1Composite (pure, buffer factory injected)', () => {
  it('lays 24 slices end to end inside the 12 s budget and stitches audio', () => {
    const slices = Array.from({ length: 24 }, (_, i) => slice(tone(1.0), i));
    const { audioBuffer, calculatedSlices } = buildOp1Composite(slices, {
      useMono: true,
      maxTotalDurationSec: OP1_MAX_DRUM_SEC,
      createBuffer: fakeBuffer,
    });

    expect(audioBuffer.sampleRate).toBe(OP1_SAMPLE_RATE);
    expect(audioBuffer.numberOfChannels).toBe(1);
    expect(calculatedSlices).toHaveLength(24);

    // 24 s of raw audio compacted into 12 s: every slice gets half a second.
    const total = calculatedSlices.reduce((a, s) => a + (s.endSec - s.startSec), 0);
    expect(total).toBeLessThanOrEqual(OP1_MAX_DRUM_SEC + 1e-9);
    expect(calculatedSlices[0].startSec).toBe(0);
    expect(calculatedSlices[23].endSec).toBeLessThanOrEqual(OP1_MAX_DRUM_SEC + 1e-9);
    for (let i = 1; i < 24; i++) {
      expect(calculatedSlices[i].startSec).toBeCloseTo(calculatedSlices[i - 1].endSec, 6);
    }

    // The stitched composite actually carries the tone, not silence.
    let peak = 0;
    const data = audioBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    expect(peak).toBeGreaterThan(0.3);
  });

  it('keeps 12 s PCM with spare silence outside natural marker windows', () => {
    const slices = [slice(tone(0.5), 0), slice(tone(0.25), 1)];
    const { audioBuffer, calculatedSlices } = buildOp1Composite(slices, {
      useMono: true,
      createBuffer: fakeBuffer,
    });
    // 2 real sounds retain their duration; empty marker windows are 1 frame.
    expect(calculatedSlices[23].endSec).toBeCloseTo(0.75 + 22 / OP1_SAMPLE_RATE, 6);
    expect(audioBuffer.duration).toBeCloseTo(OP1_MAX_DRUM_SEC, 6);
    // Original sample lengths and pitches are not stretched.
    const d0 = calculatedSlices[0].endSec - calculatedSlices[0].startSec;
    const d1 = calculatedSlices[1].endSec - calculatedSlices[1].startSec;
    expect(d0).toBeCloseTo(d1 * 2, 6);
  });

  it('fills missing pads with the default placeholder and never exceeds 24', () => {
    const { calculatedSlices } = buildOp1Composite([], { useMono: true, createBuffer: fakeBuffer });
    expect(calculatedSlices).toHaveLength(24);
    expect(calculatedSlices[0].name).toBe('Kick 1');
  });
});


describe('quality regression cases (synthetic signals only)', () => {
  const options = { useMono: true, createBuffer: fakeBuffer };
  const frequency = (b: AudioBuffer, t0: number, t1: number) => {
    const data = b.getChannelData(0);
    let n = 0;
    for (let i = Math.floor(t0 * b.sampleRate) + 1; i < Math.floor(t1 * b.sampleRate); i++) if (data[i - 1] < 0 && data[i] >= 0) n++;
    return n / (t1 - t0);
  };
  it('keeps 440 Hz in both short and over-budget sources, including rate conversion', () => {
    const short = buildOp1Composite(Array.from({ length: 24 }, (_, i) => slice(tone(.1, 48000), i)), options);
    const long = buildOp1Composite(Array.from({ length: 24 }, (_, i) => slice(tone(1), i)), options);
    expect(short.calculatedSlices[0].endSec).toBeCloseTo(.1, 5);
    expect(frequency(short.audioBuffer, .01, .09)).toBeGreaterThan(420);
    expect(frequency(short.audioBuffer, .01, .09)).toBeLessThan(460);
    expect(long.calculatedSlices[0].endSec).toBeCloseTo(.5, 5);
    expect(frequency(long.audioBuffer, .1, .4)).toBeGreaterThan(430);
    expect(frequency(long.audioBuffer, .1, .4)).toBeLessThan(450);
    expect(long.truncatedPads).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(long.calculatedSlices.every(s => s.endSec >= s.startSec && s.endSec <= 12)).toBe(true);
    expect(long.audioBuffer.length).toBe(529200);
  });
  it('applies volume=0 to audition but keeps PCM for the one hardware volume setting', () => {
    const r = buildOp1Composite([{ ...slice(tone(.2), 0), volume: 0 }], options);
    expect(r.audioBuffer.getChannelData(0).some(x => x !== 0)).toBe(false);
    expect(r.exportBuffer.getChannelData(0).some(x => Math.abs(x) > .3)).toBe(true);
  });
  it('prevents post-gain clipping with uniform attenuation, retains waveform dynamics', () => {
    const source = tone(.2);
    const s = { ...slice(source, 0), sampleItem: { loudnessGainDb: 20 } as never, volume: 32767 };
    const r = buildOp1Composite([s], { ...options, loudnessMatch: true });
    const preview = r.audioBuffer.getChannelData(0);
    const peak = preview.reduce((p, x) => Math.max(p, Math.abs(x)), 0);
    expect(peak).toBeLessThanOrEqual(Math.pow(10, KIT_PEAK_DBFS / 20) + 1e-6);
    expect(peak).toBeGreaterThan(.88);
    expect(preview.some(x => Math.abs(x) > .15 && Math.abs(x) < .3)).toBe(true);
  });
  it('uses the selected region, not the entire source, even on a rebuild', () => {
    const source = tone(.2);
    source.getChannelData(0).fill(0, 0, 4410);
    const first = buildOp1Composite([{ ...slice(source, 0), sourceStartSec: .1, sourceEndSec: .2 }], options);
    const again = buildOp1Composite(first.calculatedSlices, options);
    expect(first.calculatedSlices[0].endSec).toBeCloseTo(.1, 5);
    expect(first.audioBuffer.getChannelData(0).slice(400, 1000).some(x => Math.abs(x) > .2)).toBe(true);
    expect(again.audioBuffer.getChannelData(0).slice(400, 1000)).toEqual(first.audioBuffer.getChannelData(0).slice(400, 1000));
  });
  it('blocks empty, loaded silence and 24 aliases of one source; accepts 24 distinct sources', () => {
    const empty = buildOp1Composite([], options);
    expect(inspectOp1Kit(empty.audioBuffer, empty.calculatedSlices).ready).toBe(false);
    const one = tone(.1);
    const aliases = buildOp1Composite(Array.from({ length: 24 }, (_, i) => slice(one, i)), options);
    expect(inspectOp1Kit(aliases.audioBuffer, aliases.calculatedSlices)).toMatchObject({ ready: false, audible: 24, distinct: 1 });
    const silent = buildOp1Composite(Array.from({ length: 24 }, (_, i) => slice(fakeBuffer(1, 4410, 44100), i)), options);
    expect(inspectOp1Kit(silent.audioBuffer, silent.calculatedSlices)).toMatchObject({ ready: false, audible: 0 });
    const good = buildOp1Composite(Array.from({ length: 24 }, (_, i) => slice(tone(.1, 44100, 300 + i * 10), i)), options);
    expect(inspectOp1Kit(good.audioBuffer, good.calculatedSlices)).toMatchObject({ ready: true, audible: 24, distinct: 24 });
  });
});
