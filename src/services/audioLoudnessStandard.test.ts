import { describe, expect, it } from 'vitest';
import { calculateTruePeakDb, measureLufs } from './audioLoudnessStandard';

const tone = (rate: number, seconds: number, channels: number, hz: number, level: (t: number) => number, phase = 0) => {
  const data = Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 10 ** (level(i / rate) / 20) * Math.sin((2 * Math.PI * hz * i) / rate + phase));
  return { sampleRate: rate, length: data.length, duration: seconds, numberOfChannels: channels, getChannelData: () => data } as unknown as AudioBuffer;
};

describe('volume selon BS.1770 (signaux de l’EBU Tech 3341)', () => {
  it.each([44100, 48000, 96000])('1 kHz stéréo à -23 dBFS = -23 LUFS (%i Hz)', (rate) => {
    expect(measureLufs(tone(rate, 5, 2, 1000, () => -23))).toBeCloseTo(-23, 0);
    expect(measureLufs(tone(rate, 5, 2, 1000, () => -33))).toBeCloseTo(-33, 0);
  });
  it('ignore les passages faibles autour du son', () => {
    const level = (t: number) => (t < 10 || t >= 70 ? -36 : -23);
    expect(Math.abs(measureLufs(tone(48000, 80, 2, 1000, level)) + 23)).toBeLessThanOrEqual(0.1);
  });
  it('un son grave n’est plus cru 20 dB trop faible', () => {
    // À 60 Hz la norme retire 3 à 4 dB par rapport à 1 kHz ; l'ancien calcul en retirait plus de 20.
    expect(measureLufs(tone(44100, 1, 1, 60, () => -10)) - measureLufs(tone(44100, 1, 1, 1000, () => -10))).toBeGreaterThan(-4);
  });
  it('mesure un son court et reconnaît le silence', () => {
    expect(measureLufs(tone(44100, 0.1, 1, 1000, () => -10))).toBeCloseTo(-13, 0);
    expect(measureLufs(tone(44100, 1, 1, 1000, () => -Infinity))).toBe(-70);
  });
  it('voit une crête cachée entre deux échantillons', () => {
    const buffer = tone(48000, 0.2, 1, 12000, () => -6, Math.PI / 4);
    expect(Math.abs(calculateTruePeakDb(buffer) + 6)).toBeLessThanOrEqual(0.3);
  });
});
