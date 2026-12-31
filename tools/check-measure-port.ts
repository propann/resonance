/**
 * Cross-check of the measurement port, run by hand: same real slices, same
 * numbers. `tools/dump-convention-fixtures.py` (which calls the firmware
 * workshop's own study tool, the reference) dumps slices of real kits as
 * big-endian f32 with its measurements; this reads them back, runs the
 * TypeScript measureSound over the same samples, and prints both side by
 * side. Usage:
 *
 *   python tools/dump-convention-fixtures.py <kit.aif> [kit2.aif ...]
 *   npx tsx tools/check-measure-port.ts
 */
import { readFileSync } from 'node:fs';
import { measureSound, type SoundMeasurement } from '../src/services/op1KitPlacement';

const dir = new URL('./.convention-check/', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const kits = JSON.parse(readFileSync(`${dir}python-measurements.json`, 'utf-8')) as Array<{
  file: string;
  rate: number;
  slots: Array<{ pad: number; python: SoundMeasurement }>;
}>;

/** The reference dumps big-endian f32 (array.byteswap before tobytes). */
function readBigEndianF32(path: string): Float32Array {
  const raw = readFileSync(path);
  const swapped = Buffer.allocUnsafe(raw.length);
  for (let b = 0; b < raw.length; b += 4) {
    swapped[b] = raw[b + 3];
    swapped[b + 1] = raw[b + 2];
    swapped[b + 2] = raw[b + 1];
    swapped[b + 3] = raw[b];
  }
  return new Float32Array(swapped.buffer, swapped.byteOffset, swapped.length / 4);
}

let worstDominant = 0;
let worstCentroid = 0;
let worstShare = 0;

kits.forEach((kit, ki) => {
  kit.slots.forEach((slot, si) => {
    const mono = readBigEndianF32(`${dir}slice-${ki}-${si}.f32`);
    const mine = measureSound(mono, kit.rate);
    const py = slot.python;
    worstDominant = Math.max(worstDominant, Math.abs(mine.dominant - py.dominant));
    worstCentroid = Math.max(worstCentroid, Math.abs(mine.centroid - py.centroid));
    worstShare = Math.max(worstShare, Math.abs(mine.low - py.low), Math.abs(mine.high - py.high));
    console.log(
      `${kit.file} pad ${slot.pad}: ` +
        `dominant ${mine.dominant} Hz (py ${py.dominant}) · ` +
        `centroid ${mine.centroid.toFixed(0)} (py ${py.centroid}) · ` +
        `low ${(mine.low * 100).toFixed(1)}% (py ${(py.low * 100).toFixed(1)}%) · ` +
        `high ${(mine.high * 100).toFixed(1)}% (py ${(py.high * 100).toFixed(1)}%) · ` +
        `ms ${mine.ms.toFixed(0)} (py ${py.ms}) · ` +
        `dbfs ${mine.dbfs.toFixed(1)} (py ${py.dbfs})`
    );
  });
});

console.log(
  `\nécarts maximaux : dominant ${worstDominant} Hz · centroid ${worstCentroid.toFixed(1)} Hz · parts ${worstShare.toFixed(3)}`
);
const toleranceOk = worstCentroid < 1 && worstShare < 0.005;
console.log(toleranceOk ? 'VERDICT : mesures identiques à la référence.' : 'VERDICT : écart, le portage a dérivé.');
process.exit(toleranceOk ? 0 : 1);
