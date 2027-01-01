/**
 * Fixtures synthétiques de la qualification Vibe 2 — SINUSOÏDES, bruit
 * déterministe (germe explicite par son), silence, DC. Aucun sample musical,
 * aucun fichier tiers (mission §5).
 *
 * `greenSounds()` produit les 24 sons d'un kit vert : chaque son est calibré
 * (tools/calibration-fixtures.mts) pour que measureSound + classifySound le
 * classent exactement dans PAD_SUGGESTED_FAMILY[pad-1] — les six ancrages
 * compris. Une seule source de vérité, partagée par les tests et le
 * calibreur.
 */
import type { Op1SoundFamily } from '../src/services/op1KitPlacement';
import { PAD_SUGGESTED_FAMILY } from '../src/services/op1KitPlacement';

export const FIXTURE_RATE = 44100;

/** Bruit déterministe : même germe → même signal, reproductible partout. */
export function seededNoise(ms: number, decay: number, gain: number, seedIn: number): Float32Array {
  let seed = seedIn;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648 - 0.5;
  };
  const len = Math.round((ms / 1000) * FIXTURE_RATE);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = gain * rnd() * 2 * Math.exp((-decay * i) / FIXTURE_RATE);
  }
  return out;
}

/** Sinusoïde avec décroissance exponentielle. */
export function tone(freq: number, ms: number, decay: number, gain: number): Float32Array {
  const len = Math.round((ms / 1000) * FIXTURE_RATE);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = gain * Math.sin((2 * Math.PI * freq * i) / FIXTURE_RATE) * Math.exp((-decay * i) / FIXTURE_RATE);
  }
  return out;
}

/** Mélange de deux signaux (pondération linéaire). */
export function mix(a: Float32Array, b: Float32Array, wa: number): Float32Array {
  const len = Math.max(a.length, b.length);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = (a[i] ?? 0) * wa + (b[i] ?? 0) * (1 - wa);
  return out;
}

/** Silence explicite (zéros). */
export const silenceMs = (ms: number): Float32Array => new Float32Array(Math.round((ms / 1000) * FIXTURE_RATE));

/** Composante continue pure (DC). */
export const dcMs = (ms: number, level = 0.5): Float32Array => new Float32Array(Math.round((ms / 1000) * FIXTURE_RATE)).fill(level);

/** Les 24 sons du kit vert — calibrés famille par famille. */
export function greenSounds(): Float32Array[] {
  return [
    tone(55, 250, 12, 0.7),                                             // 1 kick — grave
    tone(50, 220, 14, 0.7),                                             // 2
    tone(65, 200, 14, 0.7),                                             // 3
    mix(tone(230, 200, 10, 0.5), seededNoise(200, 12, 0.35, 3), 0.6),    // 4 snare — grave-médium
    mix(tone(300, 220, 10, 0.5), seededNoise(220, 12, 0.3, 5), 0.6),    // 5
    mix(tone(1000, 150, 10, 0.45), seededNoise(150, 10, 0.4, 7), 0.5),  // 6 clap — médium bruité
    mix(tone(1500, 160, 10, 0.45), seededNoise(160, 10, 0.4, 9), 0.5),  // 7
    seededNoise(70, 20, 0.55, 101),                                     // 8 chat — aigu court
    seededNoise(60, 18, 0.55, 103),                                     // 9
    seededNoise(480, 5, 0.55, 107),                                     // 10 ohat — aigu long
    seededNoise(650, 3.5, 0.5, 109),                                    // 11 cymbal
    tone(800, 180, 10, 0.6),                                            // 12 tom — perc
    tone(1100, 170, 10, 0.55),                                          // 13 perc
    tone(1400, 160, 10, 0.55),                                          // 14
    tone(45, 500, 4, 0.7),                                              // 15 808 — grave
    tone(52, 450, 5, 0.7),                                              // 16 bass
    tone(3200, 500, 5, 0.5),                                            // 17 stab — aigu long
    tone(3600, 480, 5, 0.5),                                            // 18
    tone(4200, 460, 5, 0.5),                                            // 19 lead
    mix(tone(2800, 420, 5, 0.4), seededNoise(420, 5, 0.25, 127), 0.65), // 20 vox
    tone(5000, 460, 5, 0.5),                                            // 21 chop
    mix(tone(6200, 500, 3, 0.45), seededNoise(500, 4, 0.2, 131), 0.7),  // 22 fx
    tone(5800, 450, 4, 0.5),                                            // 23
    seededNoise(600, 3, 0.5, 137),                                      // 24 loop
  ];
}

/** Familles attendues pour les 24 pads (la convention partagée, relecture). */
export const greenExpectedFamilies = (): Op1SoundFamily[] => [...PAD_SUGGESTED_FAMILY];
