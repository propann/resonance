import { describe, expect, it } from 'vitest';
import { computeWaveColumns, computeWaveViewport } from './waveEnvelope';

/** Carré de période 2 : +1, -1, +1, -1… */
function square(length: number, amplitude = 1): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = i % 2 === 0 ? amplitude : -amplitude;
  return out;
}

/** Sinusoïde à 440 Hz, 44 100 Hz, amplitude donnée. */
function sine(length: number, freq = 440, sr = 44100, amplitude = 1): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / sr);
  return out;
}

describe('computeWaveViewport', () => {
  it('affiche tout le sample au zoom 1', () => {
    const v = computeWaveViewport(44100, 1, 0, 100);
    expect(v.visibleSamples).toBe(44100);
    expect(v.startSample).toBe(0);
    expect(v.samplesPerPixel).toBe(441);
  });

  it('divise le nombre d échantillons visibles par le zoom', () => {
    const v = computeWaveViewport(44100, 2, 0, 100);
    expect(v.visibleSamples).toBe(22050);
    expect(v.samplesPerPixel).toBe(220);
  });

  it('place le début de fenêtre selon le défilement', () => {
    // 0,5 / (100 * 2) * 44100 = 110,25 -> 110
    expect(computeWaveViewport(44100, 2, 0.5, 100).startSample).toBe(110);
    expect(computeWaveViewport(44100, 1, 1, 100).startSample).toBe(441);
  });

  it('ne descend jamais sous 1 échantillon par pixel', () => {
    // zoom énorme : moins d un échantillon visible par pixel
    expect(computeWaveViewport(1000, 1e6, 0, 100).samplesPerPixel).toBe(1);
  });

  it('reste cohérent sur un sample plus court que la largeur du canvas', () => {
    const v = computeWaveViewport(10, 1, 0, 800);
    expect(v.visibleSamples).toBe(10);
    expect(v.samplesPerPixel).toBe(1);
  });
});

describe('computeWaveColumns', () => {
  it('donne les extrema et le RMS d un carré pleine échelle', () => {
    const cols = computeWaveColumns(square(64), 0, 1, 10);
    expect(cols).toHaveLength(11);
    for (const c of cols) {
      expect(c.min).toBe(-1);
      expect(c.max).toBe(1);
      expect(c.rms).toBeCloseTo(1, 6);
    }
  });

  it('suit l amplitude du signal', () => {
    const cols = computeWaveColumns(square(64, 0.5), 0, 1, 5);
    expect(cols[0].min).toBe(-0.5);
    expect(cols[0].max).toBe(0.5);
    expect(cols[0].rms).toBeCloseTo(0.5, 6);
  });

  it('laisse la forme collée au silence quand le signal est nul', () => {
    const cols = computeWaveColumns(new Float32Array(32), 0, 1, 5);
    for (const c of cols) {
      expect(c.min).toBe(0);
      expect(c.max).toBe(0);
      expect(c.rms).toBe(0);
    }
  });

  it('ancre min et max à zéro pour un signal continu positif', () => {
    const dc = new Float32Array(32).fill(0.25);
    const [col] = computeWaveColumns(dc, 0, 1, 0);
    expect(col.min).toBe(0); // jamais négatif -> reste à 0
    expect(col.max).toBe(0.25);
    expect(col.rms).toBeCloseTo(0.25, 6);
  });

  it('mesure un RMS de 0,707 sur une sinusoïde pleine échelle', () => {
    const cols = computeWaveColumns(sine(44100), 0, 64, 100);
    const moyen = cols.reduce((n, c) => n + c.rms, 0) / cols.length;
    expect(moyen).toBeGreaterThan(0.68);
    expect(moyen).toBeLessThan(0.73);
  });

  it('compte les échantillons manquants comme du silence', () => {
    // 2 échantillons seulement, fenêtre de 2 : la 2e colonne n a qu un point utile
    const cols = computeWaveColumns(new Float32Array([1, 1]), 0, 1, 5);
    expect(cols).toHaveLength(2);
    expect(cols[0].rms).toBeCloseTo(1, 6);
    expect(cols[1].rms).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('s arrête à la fin du sample', () => {
    const cols = computeWaveColumns(new Float32Array(10), 5, 2, 100);
    // indices 5, 7, 9 -> trois colonnes
    expect(cols.map((c) => c.x)).toEqual([0, 1, 2]);
  });

  it('ignore un échantillon NaN au lieu de propager NaN', () => {
    const data = new Float32Array([0.5, Number.NaN, -0.5, Number.NaN]);
    const [col] = computeWaveColumns(data, 0, 2, 0);
    expect(Number.isFinite(col.rms)).toBe(true);
    expect(Number.isNaN(col.min)).toBe(false);
    expect(Number.isNaN(col.max)).toBe(false);
    expect(col.min).toBe(-0.5);
    expect(col.max).toBe(0.5);
  });

  it('retourne un tableau vide pour une position de départ absurde', () => {
    expect(computeWaveColumns(square(10), Number.NaN, 1, 5)).toEqual([]);
  });

  it('produit le même résultat que la boucle d origine du composant', () => {
    // Référence : le code qui vivait dans drawWaveform, recopié tel quel.
    const data = sine(9000, 220, 44100, 0.8);
    const startSample = 1234;
    const samplesPerPixel = 7;
    const numPoints = 120;

    const attendu: Array<{ x: number; min: number; max: number; rms: number }> = [];
    for (let x = 0; x <= numPoints; x++) {
      const sampleIndex = startSample + x * samplesPerPixel;
      if (sampleIndex >= data.length) break;
      let min = 0;
      let max = 0;
      let sumSq = 0;
      const windowSize = samplesPerPixel * 2;
      for (let s = 0; s < windowSize; s++) {
        const val = data[sampleIndex + s] || 0;
        if (val < min) min = val;
        if (val > max) max = val;
        sumSq += val * val;
      }
      attendu.push({ x, min, max, rms: Math.sqrt(sumSq / windowSize) || 0 });
    }

    expect(computeWaveColumns(data, startSample, samplesPerPixel, numPoints)).toEqual(attendu);
  });

  it('reste borné et complet sur un gros sample', () => {
    const data = sine(1_000_000, 60, 44100, 0.9);
    const v = computeWaveViewport(data.length, 1, 0, 800);
    expect(v.samplesPerPixel).toBe(1250);
    const toutes = computeWaveColumns(data, v.startSample, v.samplesPerPixel, 800);
    // la dernière colonne tomberait au-delà de la fin : elle est écartée
    expect(toutes).toHaveLength(800);
    for (const c of toutes) {
      expect(c.max).toBeLessThanOrEqual(0.9);
      expect(c.min).toBeGreaterThanOrEqual(-0.9);
      expect(c.rms).toBeLessThanOrEqual(0.9);
    }
  });
});
