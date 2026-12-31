import { describe, expect, it } from 'vitest';

import { buildOp1Composite, type Op1DrumSlice } from './op1Composite';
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

  it('fills the whole 12 s budget even when the kit is much shorter', () => {
    const slices = [slice(tone(0.5), 0), slice(tone(0.25), 1)];
    const { audioBuffer, calculatedSlices } = buildOp1Composite(slices, {
      useMono: true,
      createBuffer: fakeBuffer,
    });
    // 2 real sounds + 22 placeholders (0.2 s each) = 5.15 s raw → stretched to 12 s.
    expect(calculatedSlices[23].endSec).toBeCloseTo(OP1_MAX_DRUM_SEC, 6);
    const total = calculatedSlices.reduce((a, s) => a + (s.endSec - s.startSec), 0);
    expect(total).toBeCloseTo(OP1_MAX_DRUM_SEC, 6);
    expect(audioBuffer.duration).toBeCloseTo(OP1_MAX_DRUM_SEC, 6);
    // the stretch is proportional: slice 0 is twice as long as slice 1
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
