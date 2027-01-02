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
    tone(55, 250, 12, 0.7), // 1 kick — grave
    tone(50, 220, 14, 0.7), // 2 kick
    mix(tone(230, 200, 10, 0.5), seededNoise(200, 12, 0.35, 3), 0.6), // 3 caisse claire — grave-médium
    mix(tone(300, 220, 10, 0.5), seededNoise(220, 12, 0.3, 5), 0.6), // 4 caisse claire
    mix(tone(1000, 150, 10, 0.45), seededNoise(150, 10, 0.4, 7), 0.5), // 5 rimshot — médium bruité
    mix(tone(1500, 160, 10, 0.45), seededNoise(160, 10, 0.4, 9), 0.5), // 6 clap — médium bruité
    seededNoise(60, 18, 0.55, 103), // 7 tambourin — aigu court
    tone(800, 180, 10, 0.55), // 8 tom — perc
    seededNoise(70, 20, 0.55, 101), // 9 charleston fermé — aigu court
    tone(900, 180, 10, 0.55), // 10 tom
    seededNoise(480, 5, 0.55, 107), // 11 charleston ouvert — aigu long
    tone(1000, 180, 10, 0.55), // 12 tom
    tone(1100, 180, 10, 0.55), // 13 perc
    seededNoise(650, 3.5, 0.5, 109), // 14 ride — aigu long
    tone(1200, 180, 10, 0.55), // 15 perc
    seededNoise(600, 3, 0.5, 137), // 16 crash — aigu long
    tone(750, 180, 10, 0.55), // 17 perc
    tone(850, 180, 10, 0.55), // 18 perc
    tone(950, 180, 10, 0.55), // 19 perc
    tone(1050, 180, 10, 0.55), // 20 perc
    tone(1150, 180, 10, 0.55), // 21 perc
    tone(1250, 180, 10, 0.55), // 22 perc
    tone(1350, 180, 10, 0.55), // 23 perc
    tone(1400, 180, 10, 0.55), // 24 perc
  ];
}

/** Familles attendues pour les 24 pads (la convention partagée, relecture). */
export const greenExpectedFamilies = (): Op1SoundFamily[] => [...PAD_SUGGESTED_FAMILY];
