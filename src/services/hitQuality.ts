/**
 * Une frappe est-elle jouable sur un pad ? Mesuré sur le son lui-même : départ
 * de l'attaque, montée, queue utile, deuxième coup. Le nom ne dit rien de tout ça.
 */
import { KIND_TYPE, type DrumKind, type SoundMeasurement } from './op1KitPlacement';

export interface Hit {
  /** Première image utile : juste avant l'attaque, le silence de tête est sauté. */
  start: number;
  /** Fin de la partie audible. */
  end: number;
  /** Temps de montée jusqu'à 70 % du maximum. Long = son à l'envers ou nappe. */
  riseMs: number;
  usefulSec: number;
  /** Un autre coup fort arrive après le premier. */
  repeats: boolean;
}

/** Durée confortable par sorte de son : 24 pads se partagent 12 secondes. */
export const COMFORT_SEC: Record<DrumKind, number> = {
  kick: 0.5, snare: 0.4, clap: 0.4, hihat: 0.15, 'open-hat': 0.5, cymbal: 1.1, percussion: 0.4,
  rim: 0.25, shaker: 0.3, tom: 0.5, ride: 1, crash: 1.1,
};
const MAX_RISE_MS: Record<DrumKind, number> = { kick: 25, snare: 20, clap: 35, hihat: 15, 'open-hat': 30, cymbal: 50, percussion: 25, rim: 15, shaker: 50, tom: 25, ride: 50, crash: 50 };
const MAX_HEAD_SEC = 0.1;
const STEP_SEC = 0.002;

export function measureHit(mono: Float32Array, rate: number): Hit | null {
  const step = Math.max(1, Math.round(rate * STEP_SEC));
  const count = Math.floor(mono.length / step);
  if (count < 5) return null;
  const level = new Float32Array(count);
  let top = 0;
  for (let w = 0; w < count; w++) {
    let sum = 0;
    for (let i = w * step; i < (w + 1) * step; i++) sum += mono[i] * mono[i];
    level[w] = Math.sqrt(sum / step);
    top = Math.max(top, level[w]);
  }
  if (!(top > 0.001)) return null;
  const attack = level.findIndex((v) => v >= top * 0.7);
  let first = attack;
  while (first > 0 && level[first - 1] >= top * 0.1) first--;
  let last = count - 1;
  while (last > attack && level[last] < top * 0.01) last--;
  // Un creux net (-14 dB pendant 20 ms), puis un retour presque aussi fort : deux coups.
  let quiet = 0, dipped = false, repeats = false;
  for (let w = attack; w < count && !repeats; w++) {
    quiet = level[w] < top * 0.2 ? quiet + 1 : 0;
    dipped ||= quiet >= 10;
    repeats = dipped && level[w] >= top * 0.5;
  }
  const start = Math.max(0, first * step - Math.round(rate * 0.001));
  const end = Math.min(mono.length, (last + 1) * step);
  return { start, end, riseMs: (attack - first) * STEP_SEC * 1000, usefulSec: (end - start) / rate, repeats };
}

/** Raison de refuser la frappe sur ce pad, ou null. */
export function hitProblem(hit: Hit, kind: DrumKind, rate: number): string | null {
  if (hit.start / rate > MAX_HEAD_SEC) return 'départ trop tardif';
  if (hit.riseMs > MAX_RISE_MS[kind]) return 'attaque trop lente';
  if (hit.repeats) return 'plusieurs coups';
  if (hit.usefulSec > COMFORT_SEC[kind] * (KIND_TYPE[kind] === 'percussion' ? 1.84 / COMFORT_SEC[kind] : 3)) return 'trop long pour un pad';
  return null;
}

/** Deux sons si proches qu'un kit n'a pas besoin des deux. */
export function soundsAlike(a: SoundMeasurement, b: SoundMeasurement): boolean {
  const near = (x: number, y: number, ratio: number) => Math.abs(x - y) <= ratio * Math.max(x, y, 1);
  return near(a.centroid, b.centroid, 0.06) && near(a.dominant, b.dominant, 0.05) && near(a.ms, b.ms, 0.2)
    && Math.abs(a.low - b.low) < 0.06 && Math.abs(a.high - b.high) < 0.06;
}
