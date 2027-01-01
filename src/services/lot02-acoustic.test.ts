/**
 * LOT 02 (registre PR #6) — reconnaissance acoustique.
 * Preuves : N35 (silence jamais classé), N43 (nom ≠ mesure), E11 (pic multicanal),
 * N36 (centroïde en Hz, invariant au taux), N33 (en-tête WAV incohérent refusé).
 */
import { describe, expect, it } from 'vitest';
import { calculateAudioMetrics, classifySample } from './audioAnalyzer';

const RATE = 44100;

function bufOf(channels: Float32Array[], rate = RATE): AudioBuffer {
  return {
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate: rate,
    duration: channels[0].length / rate,
    getChannelData: (c: number) => channels[c],
  } as unknown as AudioBuffer;
}

function sine(hz: number, frames: number, rate = RATE, amp = 0.5): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

describe('LOT 02 — gardes acoustiques', () => {
  it('N35/N46 : un silence ne reçoit aucun type ni confiance', () => {
    const silence = bufOf([new Float32Array(4410)]);
    const metrics = calculateAudioMetrics(silence);
    const r = classifySample(silence, 'kick_silence.wav', metrics, 1);
    expect(r.type).toBe('other');
    expect(r.acousticConfidence).toBe(0);
    expect(r.tags).toContain('invalide');
  });

  it('N43 : un nom déclaré garde le type mais PAS une confiance acoustique', () => {
    const b = bufOf([sine(440, 4410)]);
    const metrics = calculateAudioMetrics(b);
    const r = classifySample(b, 'AZ_Kick_Test.wav', metrics, 1);
    expect(r.type).toBe('kick'); // le nom declare
    expect(r.acousticConfidence).toBe(0); // mais rien n'est mesure
    expect(r.acousticDetails).toContain('non mesuré');
  });

  it('E11 : un signal présent seulement sur le canal droit a un vrai pic', () => {
    const right = sine(440, 4410, RATE, 0.5);
    const b = bufOf([new Float32Array(4410), right]); // canal gauche nul
    const m = calculateAudioMetrics(b);
    expect(m.peakDb).toBeGreaterThan(-7); // ~ -6 dBFS, pas -96
  });

  it('N36 : le centroïde est en Hz et invariant au taux d’échantillonnage', () => {
    const m44 = calculateAudioMetrics(bufOf([sine(1000, 44100)], 44100));
    const m96 = calculateAudioMetrics(bufOf([sine(1000, 96000, 96000)], 96000));
    expect(m44.spectralCentroid).toBeGreaterThan(500);
    expect(m44.spectralCentroid).toBeLessThan(2000); // ~1000 Hz
    // même signal à 96 kHz : même fréquence en Hz (±10 %)
    expect(Math.abs(m96.spectralCentroid - m44.spectralCentroid) / m44.spectralCentroid).toBeLessThan(0.1);
  });
});

describe('N33 — decodeWav refuse un en-tête incohérent', () => {
  it('blockAlign/byteRate contradictoires → null', async () => {
    const { encodeWav24, decodeWav } = await import('../../tools/wav-node.mts');
    const good = encodeWav24([sine(440, 512)], RATE);
    expect(decodeWav(Buffer.from(good))).not.toBeNull();
    // byteRate corrompu (offset 24)
    const bad = Buffer.from(good);
    bad.writeUInt32LE(1, 24);
    expect(decodeWav(bad)).toBeNull();
    // blockAlign corrompu (offset 32)
    const bad2 = Buffer.from(good);
    bad2.writeUInt16LE(1, 32);
    expect(decodeWav(bad2)).toBeNull();
  });
});
