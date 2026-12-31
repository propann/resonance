/**
 * AUDIT DES BOUCLES MAL RANGÉES — repère les loops qui ont « passé le filet »
 * dans 01_ONE_SHOTS (ils ont un tempo : detectBpm les identifie sûrement), et
 * inversement les one-shots coincés dans 02_LOOPS.
 *
 *   npx tsx tools/audit-boucles.mts "C:\\MaMusique"               # rapport (dry-run)
 *   npx tsx tools/audit-boucles.mts "C:\\MaMusique" --apply     # déplace pour de vrai
 *   npx tsx tools/audit-boucles.mts "C:\\MaMusique" --limit 2000  # pilote
 *
 * Détection : decodeWav → calculateAudioMetrics → detectBpm (seulement si
 * durée ≥ 1,3 s) → detectLoopVsOneShot(buffer, nom, bpm, sustain). Un son
 * rangé en one-shot mais détecté loop avec BPM = boucle mal rangée.
 * --apply : reclassifie via le namer/organizer du tri (nom AZ_ standard,
 * dossier selon le type retenu), déplace après vérification, journalise.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  calculateAudioMetrics,
  classifySample,
  detectBpm,
  detectLoopVsOneShot,
  detectPitchAndKey,
} from '../src/services/audioAnalyzer';
import {
  DEFAULT_NAMING_CONFIG,
  generateStandardSampleName,
} from '../src/services/sampleNamingConvention';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import { asAudioBuffer, decodeWav } from './wav-node.mts';
import type { SampleItem, SampleType } from '../src/types/sample';

const MIN_LOOP_SEC = 1.3;
const MAX_SEC = 120;
const UNPITCHED: SampleType[] = ['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion'];

async function walkWavs(dir: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile() && /\.wav$/i.test(e.name)) out.push(p);
    }
  }
  return out.sort();
}

function cappedName(name: string): string {
  return name.length > 64 ? name.slice(0, 64).replace(/_[^_]*$/, '') : name;
}

async function uniqueDest(root: string, folder: string, baseName: string): Promise<string> {
  let to = path.join(root, folder, `${baseName}.wav`);
  let i = 2;
  while (fs.existsSync(to)) {
    to = path.join(root, folder, `${baseName}_${i}.wav`);
    i++;
  }
  return to;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const positional = args.filter((a) => !a.startsWith('--'));
  const root = path.resolve(positional[0] ?? '');
  if (!root || !fs.existsSync(root)) {
    console.error('usage: npx tsx tools/audit-boucles.mts <libRoot> [--apply] [--limit N]');
    process.exit(2);
  }
  const APPLY = args.includes('--apply');
  const limitArg = args.indexOf('--limit');
  const LIMIT = limitArg >= 0 ? parseInt(args[limitArg + 1], 10) : Infinity;

  const namingConfig = { ...DEFAULT_NAMING_CONFIG, preset: 'splice_pro' as const };
  const journalPath = path.join(root, '_MANIFEST', 'audit-boucles.journal.ndjson');
  const oneShots = path.join(root, '01_ONE_SHOTS');
  const loops = path.join(root, '02_LOOPS');

  const misLoops: { file: string; bpm?: number; dur: number }[] = []; // loops dans ONE_SHOTS
  const misShots: { file: string; dur: number }[] = []; // one-shots dans LOOPS
  let scanned = 0;

  // Pré-filtre par taille (24-bit 44,1 kHz ≈ 132 Ko/s mono) : dans ONE_SHOTS on
  // ne cherche un tempo que sur les fichiers assez longs (boucle = ≥ ~2 s) ;
  // dans LOOPS on ne regarde que les petits (one-shot = < ~2 s).
  const SIZE_MIN = 300_000;
  for (const [dir, bucket, wantBig] of [[oneShots, misLoops, true], [loops, misShots, false]] as const) {
    if (!fs.existsSync(dir)) continue;
    const files = (await walkWavs(dir)).slice(0, LIMIT);
    for (const file of files) {
      const st = await fsp.stat(file);
      if (wantBig ? st.size < SIZE_MIN && !/loop/i.test(file) : st.size >= SIZE_MIN) continue;
      scanned++;
      const wav = decodeWav(await fsp.readFile(file));
      if (!wav) continue;
      const dur = wav.channels[0].length / wav.sampleRate;
      if (dur > MAX_SEC) continue;
      const fileName = path.basename(file);
      if (dir === oneShots && dur < MIN_LOOP_SEC) continue;
      // detectBpm sur les 30 premières secondes max (assez pour un tempo)
      const cap = Math.min(wav.channels[0].length, 30 * wav.sampleRate);
      const buffer =
        cap === wav.channels[0].length
          ? asAudioBuffer(wav)
          : asAudioBuffer({ channels: wav.channels.map((c) => c.slice(0, cap)), sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
      const metrics = calculateAudioMetrics(asAudioBuffer(wav));
      const bpm = dur >= MIN_LOOP_SEC ? detectBpm(buffer) : undefined;
      const info = detectLoopVsOneShot(asAudioBuffer(wav), fileName, bpm, metrics.sustainFactor);
      if (dir === oneShots && info.isLoop) bucket.push({ file, bpm: info.bpm ?? bpm, dur });
      if (dir === loops && !info.isLoop && dur < 2.8) bucket.push({ file, dur });
    }
    if (scanned % 500 < 40) console.log(`  … ${scanned} scannés`);
  }

  console.log(`\nscannés : ${scanned}`);
  console.log(`boucles dans 01_ONE_SHOTS : ${misLoops.length}`);
  for (const m of misLoops.slice(0, 12)) console.log(`  ${path.relative(root, m.file)}  (${m.dur.toFixed(1)} s, ${m.bpm ?? '?'} BPM)`);
  console.log(`one-shots dans 02_LOOPS : ${misShots.length}`);
  for (const m of misShots.slice(0, 12)) console.log(`  ${path.relative(root, m.file)}  (${m.dur.toFixed(1)} s)`);

  if (!APPLY || (misLoops.length === 0 && misShots.length === 0)) {
    console.log(APPLY ? 'rien à déplacer.' : '(dry-run — --apply pour déplacer)');
    return;
  }

  let moved = 0;
  for (const m of [...misLoops, ...misShots]) {
    const wav = decodeWav(await fsp.readFile(m.file));
    if (!wav) continue;
    const buffer = asAudioBuffer(wav);
    const fileName = path.basename(m.file);
    const metrics = calculateAudioMetrics(buffer);
    const bpm = detectBpm(buffer);
    const info = detectLoopVsOneShot(buffer, fileName, bpm, metrics.sustainFactor);
    const classification = classifySample(buffer, fileName, metrics, 0);
    const filedType: SampleType = classification.type === 'other' && m.file.includes(`${path.sep}01_DRUMS${path.sep}`) ? 'percussion' : classification.type;
    const pitched = !UNPITCHED.includes(filedType);
    const pitch = pitched ? detectPitchAndKey(buffer) ?? {} : {};
    const sample = {
      name: fileName.replace(/\.[^.]+$/, ''),
      originalFileName: fileName,
      type: filedType,
      category: info.category,
      isLoop: info.isLoop,
      isMultiSound: classification.isMultiSound,
      key: pitch.keyString,
      bpm: info.isLoop ? bpm : undefined,
      bitDepth: 24,
      sampleRate: wav.sampleRate,
      channels: wav.channels.length,
    } as unknown as SampleItem;
    const std = cappedName(generateStandardSampleName(sample, namingConfig, 0));
    sample.name = std;
    const folder = classifySampleForLibrary(sample).folderPath;
    const to = await uniqueDest(root, folder, std);
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(m.file, to); // le contenu est déjà 24-bit AZ : on déplace, pas on réencode
    if (fs.existsSync(to) && fs.statSync(to).size === fs.statSync(m.file).size) {
      await fsp.rm(m.file);
      moved++;
      await fsp.mkdir(path.dirname(journalPath), { recursive: true });
      await fsp.appendFile(journalPath, JSON.stringify({ at: new Date().toISOString(), from: path.relative(root, m.file), to: path.relative(root, to), bpm }) + '\n', 'utf8');
      if (moved % 100 === 0) console.log(`  … ${moved} déplacés`);
    }
  }
  console.log(`déplacés : ${moved} (journal: _MANIFEST/audit-boucles.journal.ndjson)`);
  console.log(`ensuite : machine-tri.mts <lib> --rebuild-manifest pour resynchroniser le manifeste.`);
}

await main();
