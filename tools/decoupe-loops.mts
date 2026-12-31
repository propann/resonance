/**
 * DÉCOUPE INTELLIGENTE DES LOOPS — découpe les boucles batterie en one-shots
 * pour l'OP-1 (mémoire limitée : un kit = 12 s, les pads aiment les one-shots).
 *
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique"              # dry-run (rapport)
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --apply      # écrit les slices
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --apply --limit 500
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --from 02_LOOPS/01_DRUM_LOOPS
 *
 * Stratégie : BPM détecté → découpe sur la grille de temps (1 temps, ou 1/2
 * temps si le loop est long) ; sinon onsets d'énergie (pic RMS > 1,5× le
 * précédent, au moins 10 % du max). Chaque slice = [onset − 10 ms, onset
 * suivant). Bornes : 40 ms min, 24 slices max par loop, loops > 30 s ignorés.
 * Sortie : 00_RECEPTION/LOOP_SLICES/<loop>/slice_NN.wav (24-bit, taux source),
 * puis `machine-tri --from 00_RECEPTION --apply` range les slices.
 * Idempotent : un dossier de slices déjà rempli n'est pas régénéré.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { detectBpm } from '../src/services/audioAnalyzer';
import { asAudioBuffer, decodeWav, encodeWav24 } from './wav-node.mts';

const RECEPTION = '00_RECEPTION';
const SLICES_DIR = 'LOOP_SLICES';
const MIN_SLICE_SEC = 0.04;
const MAX_SLICES = 24;
const MAX_LOOP_SEC = 30;
const ONSET_RATIO = 1.5;
const ONSET_FLOOR = 0.1;
const PRE_MS = 10;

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

/** Mono RMS envelope, hop 256 / win 1024. */
function envelope(mono: Float32Array): Float32Array {
  const hop = 256;
  const win = 1024;
  const n = Math.max(1, Math.floor((mono.length - win) / hop) + 1);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * hop;
    for (let j = 0; j < win; j += 4) s += mono[o + j] * mono[o + j];
    env[i] = Math.sqrt(s / (win / 4));
  }
  return env;
}

/** Positions de découpe en secondes. */
function slicePoints(mono: Float32Array, rate: number, bpm?: number): number[] {
  const env = envelope(mono);
  const hopSec = 256 / rate;
  const max = Math.max(...env, 1e-9);
  let cuts: number[] = [];
  if (bpm && bpm > 40 && bpm < 300) {
    const beat = 60 / bpm;
    const step = beat; // 1 temps
    for (let t = 0; t < mono.length / rate - MIN_SLICE_SEC; t += step) cuts.push(t);
  }
  // onsets : pic d'énergie (utile pour breakbeats, ou si pas de BPM)
  const onsets: number[] = [];
  for (let i = 2; i < env.length - 1; i++) {
    if (env[i] > env[i - 1] * ONSET_RATIO && env[i] >= max * ONSET_FLOOR && env[i] >= env[i - 2]) {
      onsets.push(i * hopSec);
    }
  }
  if (onsets.length >= 4) cuts = onsets; // onsets plus fiables que la grille si détectés
  if (cuts.length > MAX_SLICES) cuts = cuts.slice(0, MAX_SLICES);
  // borne : min slice
  const kept: number[] = [];
  let last = -1;
  for (const c of cuts) {
    if (c - last >= MIN_SLICE_SEC || kept.length === 0) {
      kept.push(c);
      last = c;
    }
  }
  return kept;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const root = path.resolve(args[0] ?? '');
  if (!root || !fs.existsSync(root)) {
    console.error('usage: npx tsx tools/decoupe-loops.mts <libRoot> [--from 02_LOOPS/01_DRUM_LOOPS] [--apply] [--limit N]');
    process.exit(2);
  }
  const APPLY = args.includes('--apply');
  const fromArg = args.indexOf('--from');
  const from = fromArg >= 0 ? args[fromArg + 1] : '02_LOOPS/01_DRUM_LOOPS';
  const limitArg = args.indexOf('--limit');
  const LIMIT = limitArg >= 0 ? parseInt(args[limitArg + 1], 10) : Infinity;
  const skipArg = args.indexOf('--skip');
  const SKIP = skipArg >= 0 ? parseInt(args[skipArg + 1], 10) : 0;

  const srcDir = path.join(root, from);
  const outBase = path.join(root, RECEPTION, SLICES_DIR);
  console.log(`découpe de loops : ${srcDir}`);
  console.log(`  -> ${outBase}${APPLY ? '' : '  (DRY-RUN, --apply pour écrire)'}`);
  if (!fs.existsSync(srcDir)) {
    console.error(`dossier source introuvable : ${srcDir}`);
    process.exit(2);
  }

  const files = (await walkWavs(srcDir)).slice(SKIP, SKIP + LIMIT);
  console.log(`  ${files.length} loops à traiter`);
  let loops = 0;
  let slices = 0;
  let skipped = 0;
  for (const f of files) {
    // Préfixe « loop_ » : le tri ignore les dossiers « AZ_* » (déjà conventionnés).
    const dest = path.join(outBase, 'loop_' + path.basename(f, path.extname(f)).replace(/[^A-Za-z0-9_.-]/g, '_'));
    if (fs.existsSync(dest) && fs.readdirSync(dest).length > 0) {
      skipped++;
      continue;
    }
    const wav = decodeWav(await fsp.readFile(f));
    if (!wav) {
      skipped++;
      continue;
    }
    const dur = wav.channels[0].length / wav.sampleRate;
    if (dur < MIN_SLICE_SEC || dur > MAX_LOOP_SEC) {
      skipped++;
      continue;
    }
    const mono = new Float32Array(wav.channels[0].length);
    for (let c = 0; c < wav.channels.length; c++) {
      const ch = wav.channels[c];
      for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / wav.channels.length;
    }
    const bpm = detectBpm(asAudioBuffer({ channels: [mono], sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec }));
    const cuts = slicePoints(mono, wav.sampleRate, bpm);
    if (cuts.length < 2) {
      skipped++;
      continue;
    }
    loops++;
    if (APPLY) {
      await fsp.mkdir(dest, { recursive: true });
      for (let i = 0; i < cuts.length; i++) {
        const startSec = Math.max(0, cuts[i] - PRE_MS / 1000);
        const endSec = i + 1 < cuts.length ? cuts[i + 1] : dur;
        const start = Math.floor(startSec * wav.sampleRate);
        const end = Math.min(wav.channels[0].length, Math.ceil(endSec * wav.sampleRate));
        if (end - start < MIN_SLICE_SEC * wav.sampleRate) continue;
        const part = wav.channels.map((ch) => ch.slice(start, end));
        const name = `slice_${String(i + 1).padStart(2, '0')}.wav`;
        await fsp.writeFile(path.join(dest, name), encodeWav24(part, wav.sampleRate));
        slices++;
      }
    } else {
      slices += cuts.length;
    }
    if (loops % 50 === 0) console.log(`  … ${loops} loops traités (${slices} slices)`);
  }
  console.log(`terminé : ${loops} loops découpés, ${slices} slices, ${skipped} ignorés${APPLY ? '' : ' (dry-run)'}.`);
  console.log(`ensuite : machine-tri.mts <lib> --from ${RECEPTION}/${SLICES_DIR} --apply`);
}

await main();
