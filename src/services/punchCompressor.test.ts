import { describe, expect, it } from 'vitest';

import { compressPunch, gainReductionDb, measurePunch, PUNCH_PRESET } from './punchCompressor';

const SR = 44100;

function sine(seconds: number, levelDb: number, freq = 100): Float32Array {
  const n = Math.floor(seconds * SR);
  const out = new Float32Array(n);
  const amp = Math.pow(10, levelDb / 20);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return out;
}

describe('gainReductionDb', () => {
  it('donne 0 sous le seuil moins la moitié du knee', () => {
    expect(gainReductionDb(-30, PUNCH_PRESET)).toBe(0);
  });
  it('donne over*(1-1/ratio) au-dessus du seuil plus la moitié du knee', () => {
    // -6 dBFS en entrée, seuil -18, ratio 6 → over = 12 → GR = 12 * 5/6 = 10
    expect(gainReductionDb(-6, PUNCH_PRESET)).toBeCloseTo(10, 6);
  });
  it('est croissante', () => {
    let prev = -Infinity;
    for (let l = -40; l <= 0; l += 1) {
      const g = gainReductionDb(l, PUNCH_PRESET);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
  });
});

describe('compressPunch', () => {
  it('comprime un sinus soutenu au niveau attendu (après le transitoire d\'attaque)', () => {
    const input = sine(1, -6); // crête -6 dBFS
    const out = compressPunch(input, SR);
    const m = measurePunch(input, SR);
    // GR max ≈ 10 dB (voir test gainReductionDb)
    expect(m.maxGainReductionDb).toBeCloseTo(10, 3);
    // la crête de sortie en régime établi ≈ -6 - 10 = -16 dBFS
    let peak = 0;
    for (let i = Math.floor(SR * 0.2); i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    // ±0,5 dB autour de -16 (la release fait légèrement remonter le gain entre deux crêtes)
    expect(20 * Math.log10(peak)).toBeCloseTo(-16, 0);
  });

  it('ne dépasse jamais le plafond, même avec un transitoire à 0 dBFS', () => {
    const input = new Float32Array(SR);
    input[Math.floor(SR / 2)] = 1.0; // impulsion pleine échelle au milieu
    const out = compressPunch(input, SR, { ...PUNCH_PRESET, lookaheadSec: 0.005 });
    let peak = 0;
    for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    const ceiling = Math.pow(10, PUNCH_PRESET.ceilingDb / 20);
    expect(peak).toBeLessThanOrEqual(ceiling + 1e-6);
    expect(20 * Math.log10(peak)).toBeLessThanOrEqual(PUNCH_PRESET.ceilingDb + 1e-3);
  });

  it('laisse le silence en silence', () => {
    const input = new Float32Array(SR);
    const out = compressPunch(input, SR);
    expect(out.every((v) => v === 0)).toBe(true);
  });

  it('est déterministe', () => {
    const a = sine(0.5, -10, 220);
    const b = compressPunch(a, SR);
    const c = compressPunch(a, SR);
    expect(b.length).toBe(c.length);
    for (let i = 0; i < b.length; i++) expect(b[i]).toBe(c[i]);
  });

  it('réduit le niveau RMS d\'un son fort et garde le buffer de même longueur', () => {
    const input = sine(0.5, -6, 150);
    const out = compressPunch(input, SR);
    expect(out.length).toBe(input.length);
    const m = measurePunch(input, SR);
    expect(m.rmsAfterDb).toBeLessThan(m.rmsBeforeDb);
  });

  it('retarde bien le signal du lookahead (le début reste à zéro)', () => {
    const input = new Float32Array(SR);
    input[100] = 0.9;
    const out = compressPunch(input, SR, { ...PUNCH_PRESET, lookaheadSec: 0.005 });
    // les premiers échantillons (avant 100 + lookahead) restent à 0
    const look = Math.floor(0.005 * SR);
    for (let i = 0; i < 100; i++) expect(out[i]).toBe(0);
    expect(Math.abs(out[100 + look])).toBeGreaterThan(0);
  });
});
