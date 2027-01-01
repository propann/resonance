/**
 * Run the library sorting pass offline, with the app closed.
 *
 * Same rules as `src/services/librarySorter.ts` — it imports the very
 * classification functions the app uses — only the file layer differs, because
 * this runs on `node:fs` instead of the app's IPC bridge. It exists so a large
 * library can be walked back into shape in one go, outside the app.
 *
 *   npx tsx tools/sort-library.mts "D:\\Son"           # report only
 *   npx tsx tools/sort-library.mts "D:\\Son" --apply   # actually move
 *
 * Files are moved, never rewritten: no audio is decoded or re-encoded. A sound
 * whose name says nothing and whose manifest entry has no type is left exactly
 * where it is.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import { keywordTypeFromName } from '../src/services/audioAnalyzer';
import type { SampleItem, SampleType } from '../src/types/sample';

import { entryKey, freeRelName, moveJournaled, publishManifest, readManifest, withLibraryLock, type ManifestEntry } from './library-safety.mts';

const ROOT_ARG = process.argv[2];
if (!ROOT_ARG || ROOT_ARG.startsWith('-')) {
  console.error('usage: npx tsx tools/sort-library.mts <bibliothèque> [--apply]');
  process.exit(2);
}
const ROOT = await fs.realpath(path.resolve(ROOT_ARG));
const APPLY = process.argv.includes('--apply');
const AUDIO = /\.(wav|aiff?|mp3|flac|ogg|m4a)$/i;
/** Hardware patches belong to their device, not to what they sound like. */
const TOP = ['01_ONE_SHOTS', '02_LOOPS'];
const REAL_TYPES = new Set<string>([
  'kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion',
  'bass', '808', 'lead', 'pad', 'vocal', 'fx', 'loop', 'multi-sound',
]);

type Entry = ManifestEntry & { path?: string; fileName?: string; name?: string; type?: string; category?: string };

const abs = (rel: string) => path.join(ROOT, rel.split('/').join(path.sep));
async function* walk(rel: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await fs.readdir(abs(rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const child = `${rel}/${entry.name}`;
    if (entry.isDirectory()) yield* walk(child);
    else if (AUDIO.test(entry.name)) yield child;
  }
}

/** Noms déjà promis dans ce passage, simulation comprise. */
const promised = new Set<string>();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const moveLog = path.join(ROOT, `_MANIFEST/sort-log-${stamp}.ndjson`);

async function pass(): Promise<void> {
const { entries: byPath, journalBytes } = await readManifest(ROOT);
const manifest = [...byPath.values()] as Entry[];
console.log(`manifeste : ${manifest.length.toLocaleString('fr-FR')} entrées`);

let scanned = 0;
let inPlace = 0;
let skipped = 0;
let moved = 0;
let renamed = 0;
let failed = 0;
const perMove = new Map<string, number>();
const moves = new Map<string, { path: string; name: string }>();

for (const top of TOP) {
  for await (const rel of walk(top)) {
    scanned++;
    const from = rel.slice(0, rel.lastIndexOf('/'));
    const fileName = rel.slice(rel.lastIndexOf('/') + 1);
    const entry = byPath.get(rel) as Entry | undefined;

    const stored = entry?.type && REAL_TYPES.has(entry.type) ? (entry.type as SampleType) : undefined;
    const type = keywordTypeFromName(fileName) ?? stored;
    if (!type) {
      skipped++;
      continue;
    }
    const isLoop = entry?.category === 'loop' || type === 'loop';
    const to = classifySampleForLibrary({
      type,
      category: isLoop ? 'loop' : 'one-shot',
      isLoop,
      name: fileName,
      originalFileName: fileName,
    } as SampleItem).folderPath.replace(/^\//, '');

    if (to === from) {
      inPlace++;
      continue;
    }
    perMove.set(`${from} -> ${to}`, (perMove.get(`${from} -> ${to}`) ?? 0) + 1);
    const target = freeRelName(ROOT, to, fileName, promised);
    const name = target.slice(target.lastIndexOf('/') + 1);
    if (name !== fileName) renamed++;
    if (!APPLY) {
      moved++;
      continue;
    }

    try {
      await moveJournaled(ROOT, moveLog, rel, target);
      moves.set(rel, { path: target, name });
      moved++;
      if (moved % 5000 === 0) console.log(`  ${moved.toLocaleString('fr-FR')} déplacés…`);
    } catch (error) {
      failed++;
      if (failed <= 5) console.error(`  échec ${rel}: ${(error as Error).message}`);
    }
  }
}

if (APPLY && moves.size > 0) {
  console.log(`journal des déplacements : _MANIFEST/sort-log-${stamp}.ndjson`);

  const updated = manifest.map((entry) => {
    const move = moves.get(entryKey(entry));
    if (!move) return entry;
    return {
      ...entry,
      path: `/${move.path.slice(0, move.path.lastIndexOf('/'))}`,
      fileName: move.name,
    };
  });
  // L'ancien catalogue reste à côté : resonance-library.json.precedent
  await publishManifest(ROOT, updated, journalBytes);
  console.log('\nmanifeste réécrit (ancien : _MANIFEST/resonance-library.json.precedent)');
}
if (failed) process.exitCode = 1;

const pct = (n: number) => `${((n / scanned) * 100).toFixed(1)} %`;
console.log(`\n${APPLY ? 'PASSE APPLIQUÉE' : 'SIMULATION (rien déplacé)'}`);
console.log(`  parcourus           : ${scanned.toLocaleString('fr-FR')}`);
console.log(`  déjà au bon endroit : ${inPlace.toLocaleString('fr-FR')} (${pct(inPlace)})`);
console.log(`  déplacés            : ${moved.toLocaleString('fr-FR')} (${pct(moved)})`);
console.log(`  renommés (collision): ${renamed.toLocaleString('fr-FR')}`);
console.log(`  laissés en place    : ${skipped.toLocaleString('fr-FR')} (${pct(skipped)})`);
console.log(`  échecs              : ${failed.toLocaleString('fr-FR')}`);

console.log('\ndéplacements :');
for (const [move, count] of [...perMove].sort((a, b) => b[1] - a[1]).slice(0, 30)) {
  console.log(`  ${String(count).padStart(7)}  ${move}`);
}
}
await (APPLY ? withLibraryLock(ROOT, 'Reclasser la bibliothèque', pass) : pass());
