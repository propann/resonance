/**
 * Cross-check, run by hand: my port of the firmware workshop's convention
 * against the convention it published from the 19 kits really measured on
 * the machine. Reads the workshop's own JSON (paths passed as arguments),
 * runs assignConventionPads over each kit's measured slices, and diffs the
 * six rows against data/convention-pads.json. Not part of the app or its
 * suite: it lives next to the tests only to be run against data outside the
 * repo. Usage: npx tsx tools/check-convention-port.ts <kits.json> <convention-pads.json>
 */
import { readFileSync } from 'node:fs';
import { assignConventionPads, type PadCandidate, type SoundMeasurement } from '../src/services/op1KitPlacement';

const kitsPath = process.argv[2];
const conventionPath = process.argv[3];
if (!kitsPath || !conventionPath) {
  console.error('usage: tsx tools/check-convention-port.ts <kits.json> <convention-pads.json>');
  process.exit(2);
}

interface MeasuredSlot {
  pad: number;
  dominant: number;
  ms: number;
  dbfs: number;
  high: number;
  peak: number;
  family?: string;
}

const kitsReport = JSON.parse(readFileSync(kitsPath, 'utf-8')) as {
  kits: { name: string; file: string; slots: MeasuredSlot[] }[];
};
const published = JSON.parse(readFileSync(conventionPath, 'utf-8')) as {
  kits: { name: string; rows: Record<string, number> }[];
};
const publishedRows = new Map(published.kits.map((k) => [k.name, k.rows]));

let kitsChecked = 0;
let rowMatches = 0;
let rowTotal = 0;
const mismatches: string[] = [];

for (const kit of kitsReport.kits) {
  const reference = publishedRows.get(kit.name);
  if (!reference) continue;
  kitsChecked++;
  const candidates: PadCandidate[] = kit.slots
    .filter((s) => s.family !== 'silence')
    .map((s) => ({
      pad: s.pad,
      measurement: {
        dominant: s.dominant,
        centroid: 0,
        low: 0,
        high: s.high,
        ms: s.ms,
        peak: s.peak,
        dbfs: s.dbfs,
      } satisfies SoundMeasurement,
    }));
  const mine = assignConventionPads(candidates);
  for (const role of ['kick', 'snare', 'chat', 'ohat', 'clap', 'tom'] as const) {
    rowTotal++;
    if (mine.rows[role] === reference[role]) {
      rowMatches++;
    } else {
      mismatches.push(
        `${kit.name} ${role}: port=${mine.rows[role]} publié=${reference[role]}`
      );
    }
  }
}

console.log(`kits comparés : ${kitsChecked}`);
console.log(`lignes : ${rowMatches}/${rowTotal} identiques`);
for (const line of mismatches) console.log(`écart : ${line}`);
process.exit(mismatches.length === 0 ? 0 : 1);
