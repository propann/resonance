import { describe, expect, it } from 'vitest';
import { hitProblem, measureHit, soundsAlike } from './hitQuality';

const RATE = 44100;
/** Une frappe qui décroît, posée à `at` secondes. */
const hit = (length: number, ...at: number[]) => {
  const out = new Float32Array(Math.round(length * RATE));
  for (const t of at) for (let i = Math.round(t * RATE), n = 0; i < out.length; i++, n++) out[i] += Math.sin(n * 0.05) * Math.exp(-n / (0.04 * RATE)) * 0.8;
  return out;
};

describe('qualité d’une frappe', () => {
  it('saute le silence avant l’attaque', () => {
    const measured = measureHit(hit(0.5, 0.04), RATE)!;
    expect(measured.start / RATE).toBeGreaterThan(0.034);
    expect(measured.start / RATE).toBeLessThanOrEqual(0.0405);
    expect(hitProblem(measured, 'kick', RATE)).toBeNull();
  });
  it('refuse un son à l’envers', () => {
    expect(hitProblem(measureHit(hit(0.4, 0).reverse(), RATE)!, 'snare', RATE)).not.toBeNull();
  });
  it('refuse deux coups et un départ très tardif', () => {
    expect(hitProblem(measureHit(hit(0.6, 0, 0.3), RATE)!, 'kick', RATE)).toBe('plusieurs coups');
    expect(hitProblem(measureHit(hit(0.6, 0.3), RATE)!, 'kick', RATE)).toBe('départ trop tardif');
  });
  it('coupe la queue inaudible et refuse le silence', () => {
    expect(measureHit(hit(2, 0), RATE)!.usefulSec).toBeLessThan(0.3);
    expect(measureHit(new Float32Array(RATE), RATE)).toBeNull();
  });
  it('reconnaît deux sons presque identiques', () => {
    const a = { dominant: 60, centroid: 120, low: 0.9, high: 0, ms: 300, peak: 1, dbfs: -12 };
    expect(soundsAlike(a, { ...a, centroid: 123 })).toBe(true);
    expect(soundsAlike(a, { ...a, dominant: 90 })).toBe(false);
  });
});
