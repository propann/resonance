/**
 * Contre-recette indépendante LOT 02 (docs/CONTRE-RECETTE-VIBE-LOT02-2027-01-01.md)
 * Quatre contre-exemples à corriger, tests rouge → vert :
 *  - N35/N46 : DC constant 0,4 ne doit PAS être classé kick (énergie AC, pas pic absolu)
 *  - E11 : stéréo en opposition de phase = canaux pleins, mono nul → détecté
 *  - N36 : ZCR sur le mono réel ; centroïde = FFT mesurée en Hz, invariante au taux
 *  - N43 : aucun score de confiance « acoustique » depuis un nom (AZ ou mot-clé)
 */
import { describe, expect, it } from 'vitest';
import { calculateAudioMetrics, classifySample } from './audioAnalyzer';

function bufOf(channels: Float32Array[], rate = 44100): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate: rate,
    duration: channels[0].length / rate,
    getChannelData: (c: number) => channels[c],
  } as unknown as AudioBuffer;
}

function sine(hz: number, frames: number, rate = 44100, amp = 0.5, phase = 0): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = amp * Math.sin(2 * Math.PI * hz * i / rate + phase);
  return out;
}

describe('contre-recette LOT 02', () => {
  it('N35/N46 : un DC constant 0,4 n\'est pas un kick (gate sur énergie AC)', () => {
    const dc = bufOf([new Float32Array(4410).fill(0.4)]);
    const m = calculateAudioMetrics(dc);
    const r = classifySample(dc, 'kick_fixture.wav', m, 1);
    expect(r.type).toBe('other');
    expect(r.acousticConfidence).toBe(0);
    expect(r.tags).toContain('invalide');
  });

  it('N35 : un NaN / hors plage est invalide', () => {
    const bad = new Float32Array(4410).fill(NaN);
    const m = calculateAudioMetrics(bufOf([bad]));
    const r = classifySample(bufOf([bad]), 'snare_x.wav', m, 1);
    expect(r.acousticConfidence).toBe(0);
    expect(r.tags).toContain('invalide');
  });

  it('E11 : opposition de phase stéréo → canaux pleins mais mono nul, flag détecté', () => {
    const l = sine(440, 4410, 44100, 0.5, 0);
    const r = sine(440, 4410, 44100, 0.5, Math.PI); // inversé
    const b = bufOf([l, r]);
    const m = calculateAudioMetrics(b);
    expect(m.peakDb).toBeGreaterThan(-7); // canaux pleins
    expect(m.monoPeakDb!).toBeLessThan(-60); // mono nul
    expect(m.phaseCancellation).toBe(true);
    expect(m.peakDbByChannel).toHaveLength(2);
  });

  it('E11 : signal canal droit seul → pic réel (pas -96)', () => {
    const b = bufOf([new Float32Array(4410), sine(440, 4410)]);
    const m = calculateAudioMetrics(b);
    expect(m.peakDb).toBeGreaterThan(-7);
    expect(m.phaseCancellation).toBe(false);
  });

  it('N36 : centroïde FFT en Hz, invariant au taux (1000 Hz à 44,1k et 96k)', () => {
    const m44 = calculateAudioMetrics(bufOf([sine(1000, 44100)], 44100));
    const m96 = calculateAudioMetrics(bufOf([sine(1000, 96000, 96000)], 96000));
    expect(m44.spectralCentroid).toBeGreaterThan(800);
    expect(m44.spectralCentroid).toBeLessThan(1250);
    expect(Math.abs(m96.spectralCentroid - m44.spectralCentroid)).toBeLessThan(150);
  });

  it('N36 : ZCR calculé sur le mono (gauche/droite inversés = même zcr)', () => {
    const a = calculateAudioMetrics(bufOf([sine(1000, 8192), new Float32Array(8192)]));
    const b = calculateAudioMetrics(bufOf([new Float32Array(8192), sine(1000, 8192)]));
    expect(a.zeroCrossingRate).toBeCloseTo(b.zeroCrossingRate, 6);
  });

  it('N43 : un nom de mot-clé ne produit aucune confiance acoustique (0, pas 0,98)', () => {
    const b = bufOf([sine(440, 4410)]);
    const m = calculateAudioMetrics(b);
    const r = classifySample(b, 'my_kick_drum.wav', m, 1);
    expect(r.type).toBe('kick'); // le type déclaré par le nom est conservé…
    expect(r.acousticConfidence).toBe(0); // …mais AUCUNE confiance acoustique
    expect(r.acousticDetails).toContain('Keyword:');
    const r2 = classifySample(b, 'AZ_Snare_Test.wav', m, 1);
    expect(r2.acousticConfidence).toBe(0);
  });
});
