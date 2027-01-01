/**
 * Volume perçu (LUFS) et crête réelle, selon ITU-R BS.1770 / EBU R128 (S08).
 *
 * Vérifié sur des signaux de référence calculés (audioLoudnessStandard.test.ts),
 * mais non certifié par un laboratoire. La norme découpe le son en blocs de
 * 400 ms : un son plus court est mesuré d'un seul bloc, ce qui reste un repère
 * pour comparer des frappes, pas une valeur de diffusion.
 */
import { resampleBound, resampleChannel } from './resample';

/** Écrit dans les journaux : dit avec quel calcul un volume a été mesuré. */
export const LOUDNESS_METHOD = 'bs1770';

const SILENCE_LUFS = -70;

type Biquad = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** Les deux filtres « K » de la norme, recalculés pour chaque fréquence. */
function kWeighting(rate: number): [Biquad, Biquad] {
  const shelf = Math.tan((Math.PI * 1681.974450955533) / rate);
  const q = 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20);
  const band = high ** 0.4996667741545416;
  const n = 1 + shelf / q + shelf * shelf;
  const pass = Math.tan((Math.PI * 38.13547087602444) / rate);
  const p = 0.5003270373238773;
  const m = 1 + pass / p + pass * pass;
  return [
    [
      (high + (band * shelf) / q + shelf * shelf) / n,
      (2 * (shelf * shelf - high)) / n,
      (high - (band * shelf) / q + shelf * shelf) / n,
      (2 * (shelf * shelf - 1)) / n,
      (1 - shelf / q + shelf * shelf) / n,
    ],
    [1, -2, 1, (2 * (pass * pass - 1)) / m, (1 - pass / p + pass * pass) / m],
  ];
}

const toLufs = (energy: number) => -0.691 + 10 * Math.log10(energy);

/** Volume intégré en LUFS ; -70 pour un silence. */
export function measureLufs(buffer: AudioBuffer): number {
  const { length, sampleRate, numberOfChannels } = buffer;
  if (!length) return SILENCE_LUFS;
  const [s, h] = kWeighting(sampleRate);
  // Énergie par pas de 100 ms : quatre pas font un bloc de 400 ms.
  const step = Math.max(1, Math.round(sampleRate / 10));
  const steps = new Float64Array(Math.ceil(length / step));
  for (let c = 0; c < numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    let s1 = 0, s2 = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < length; i++) {
      const x = data[i];
      const y = s[0] * x + s1;
      s1 = s[1] * x - s[3] * y + s2;
      s2 = s[2] * x - s[4] * y;
      const z = h[0] * y + h1;
      h1 = h[1] * y - h[3] * z + h2;
      h2 = h[2] * y - h[4] * z;
      steps[(i / step) | 0] += z * z;
    }
  }
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const blocks: number[] = [];
  for (let i = 0; (i + 4) * step <= length; i++) {
    blocks.push((steps[i] + steps[i + 1] + steps[i + 2] + steps[i + 3]) / (4 * step));
  }
  if (!blocks.length) blocks.push(steps.reduce((a, b) => a + b, 0) / length);
  const audible = blocks.filter((e) => toLufs(e) > SILENCE_LUFS);
  if (!audible.length) return SILENCE_LUFS;
  const gate = toLufs(mean(audible)) - 10;
  const kept = audible.filter((e) => toLufs(e) > gate);
  return Math.round(toLufs(mean(kept.length ? kept : audible)) * 10) / 10;
}

const PEAK_BLOCK = 128;

/** Crête réelle en dB, entre les échantillons compris (suréchantillonnage ×4). */
export function calculateTruePeakDb(buffer: AudioBuffer): number {
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  const rate = buffer.sampleRate;
  const { gain, reach } = resampleBound(rate, rate * 4);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    // Passages forts d'abord : on s'arrête quand le reste ne peut plus dépasser la crête.
    const blocks: { start: number; bound: number }[] = [];
    for (let start = 0; start < data.length; start += PEAK_BLOCK) {
      let loudest = 0;
      for (let i = Math.max(0, start - reach), end = Math.min(data.length, start + PEAK_BLOCK + reach); i < end; i++) loudest = Math.max(loudest, Math.abs(data[i]));
      if (loudest * gain > peak) blocks.push({ start, bound: loudest * gain });
    }
    blocks.sort((a, b) => b.bound - a.bound);
    for (const { start, bound } of blocks) {
      if (bound <= peak) break;
      const fine = resampleChannel(data, rate, rate * 4, start, Math.min(PEAK_BLOCK, data.length - start) * 4);
      for (let i = 0; i < fine.length; i++) peak = Math.max(peak, Math.abs(fine[i]));
    }
  }
  return peak > 0 ? Math.round(20 * Math.log10(peak) * 10) / 10 : -96.0;
}
