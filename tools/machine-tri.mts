/**
 * LA MACHINE À TRIER — the acoustic curation machine, run offline, app closed.
 *
 * Walks a folder of WAV files and, for each one: decodes it, RECOGNISES what it
 * is (the app's own analyzers, measurement first, name keywords only as a
 * hint), NORMALISES it (EBU R128 targets of the project's convention: −18 LUFS
 * for one-shots, −14 LUFS for loops, true peak held under −0.5 dBFS), then
 * FILES it under its convention name (Splice Pro, `AZ_Type_Name_Key_BPM`) in
 * the folder the app's own organizer would pick.
 *
 * The written file is 24-bit PCM at the source's own sample rate. Upsampling a
 * 24 kHz sound to 48 kHz would not create the missing highs — it would only
 * make the file lie about its bandwidth — so the machine never resamples.
 *
 *   npx tsx tools/machine-tri.mts "C:\MaMusique"                 # dry-run (report only)
 *   npx tsx tools/machine-tri.mts "C:\MaMusique" --limit 200     # pilot batch
 *   npx tsx tools/machine-tri.mts "C:\MaMusique" --apply         # write for real
 *
 * Safety, same rule as the app's reception: a source is deleted only after
 * its target is written, re-read and journalled (`_MANIFEST/…journal.ndjson`,
 * the same journal the app merges). Dry-run touches nothing.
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
import { calculateTruePeakDb } from '../src/services/audioLoudnessStandard';
import {
  DEFAULT_NAMING_CONFIG,
  generateStandardSampleName,
} from '../src/services/sampleNamingConvention';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import type { SampleItem, SampleType, SampleCategory } from '../src/types/sample';

/** EBU R128 targets of the project convention (CONVENTION.md §8). */
const TARGET_LUFS_ONE_SHOT = -18.0;
const TARGET_LUFS_LOOP = -14.0;
const CEILING_TRUE_PEAK_DB = -0.5;
/** Never swing a file by more than this, whatever it measures. */
const MAX_GAIN_DB = 12;

const SKIP_DIRS = new Set(['_MANIFEST', '03_HARDWARE', '90_ARCHIVES_ET_INFOS', '99_Documentation', 'tools', 'node_modules']);

interface DecodedWav {
  channels: Float32Array[];
  sampleRate: number;
  bitDepth: number;
  codec: number;
}

/** Minimal AudioBuffer lookalike: the analyzers only ever call these. */
function asAudioBuffer(wav: DecodedWav): AudioBuffer {
  return {
    sampleRate: wav.sampleRate,
    length: wav.channels[0].length,
    get duration() {
      return this.length / this.sampleRate;
    },
    numberOfChannels: wav.channels.length,
    getChannelData: (c: number) => wav.channels[Math.min(c, wav.channels.length - 1)],
  } as unknown as AudioBuffer;
}

/** Read a PCM WAV (16/24-bit integer, 32-bit float). Anything else is refused. */
function decodeWav(buf: Buffer): DecodedWav | null {
  if (buf.length < 44 || buf.readUInt32BE(0) !== 0x52494646) return null; // "RIFF"
  let pos = 12;
  let codec = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let dataStart = -1;
  let dataEnd = -1;
  while (pos + 8 <= buf.length) {
    const tag = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (tag === 'fmt ' && pos + 8 + 16 <= buf.length) {
      codec = buf.readUInt16LE(pos + 8);
      channels = buf.readUInt16LE(pos + 10);
      rate = buf.readUInt32LE(pos + 12);
      bits = buf.readUInt16LE(pos + 22);
    } else if (tag === 'data') {
      dataStart = pos + 8;
      dataEnd = Math.min(buf.length, pos + 8 + size);
    }
    pos += 8 + size + (size & 1);
    if (tag === 'data') break;
  }
  if (dataStart < 0 || channels < 1 || rate < 1) return null;
  if (codec !== 1 && codec !== 3) return null; // PCM or float only
  if (bits !== 16 && bits !== 24 && !(codec === 3 && bits === 32)) return null;

  const bytesPerSample = bits / 8;
  const frames = Math.floor((dataEnd - dataStart) / (bytesPerSample * channels));
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c++) out.push(new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const o = dataStart + (i * channels + c) * bytesPerSample;
      let v = 0;
      if (codec === 3) {
        v = buf.readFloatLE(o);
      } else if (bits === 16) {
        v = buf.readInt16LE(o) / 32768;
      } else {
        v = buf.readIntLE(o, 3) / 8388608;
      }
      out[c][i] = v;
    }
  }
  return { channels: out, sampleRate: rate, bitDepth: bits, codec };
}

/** Encode mono/stereo float channels as a 24-bit PCM WAV at the given rate. */
function encodeWav24(channels: Float32Array[], sampleRate: number): Buffer {
  const frames = channels[0].length;
  const numChannels = channels.length;
  const bytesPerFrame = 3 * numChannels;
  const dataSize = frames * bytesPerFrame;
  const out = Buffer.alloc(44 + dataSize);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(numChannels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * bytesPerFrame, 28);
  out.writeUInt16LE(bytesPerFrame, 32);
  out.writeUInt16LE(24, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataSize, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let v = channels[c][i];
      v = Math.max(-1, Math.min(1, v));
      const q = Math.round(v * 8388607);
      out.writeIntLE(q, o, 3);
      o += 3;
    }
  }
  return out;
}

interface TriResult {
  from: string;
  to: string | null;
  type: SampleType;
  category: SampleCategory;
  key?: string;
  bpm?: number;
  lufsBefore: number;
  lufsTarget: number;
  gainDb: number;
  truePeakAfterDb: number;
  confidence: number;
  details: string;
  skipped?: string;
}

async function walk(root: string, limit: number, from?: string): Promise<string[]> {
  const files: string[] = [];
  const start = from ? path.join(root, from) : root;
  const stack: string[] = [start];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('AZ_')) stack.push(full);
      } else if (/\.(wav)$/i.test(entry.name)) {
        // Already convention-named: the machine did this one, leave it be.
        if (/^AZ_[A-Za-z]+_/.test(entry.name)) continue;
        files.push(full);
        if (files.length >= limit) return files;
      }
    }
  }
  return files;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const root = path.resolve(args[0] ?? '.');
  const APPLY = args.includes('--apply');
  const limitArg = args.indexOf('--limit');
  const LIMIT = limitArg >= 0 ? Math.max(1, Number(args[limitArg + 1]) || 100) : Infinity;
  const fromArg = args.indexOf('--from');
  const FROM = fromArg >= 0 ? args[fromArg + 1] : undefined;
  const journalPath = path.join(root, '_MANIFEST', 'resonance-library.journal.ndjson');
  const snapshotPath = path.join(root, '_MANIFEST', 'resonance-library.json');

  // — Rebuild mode: rewrite the manifest from what is actually on disk.
  // Needed after a pass that moved files: the snapshot still points at the
  // old paths, and the app would show one ghost per moved sound.
  if (args.includes('--rebuild-manifest')) {
    const { entryFromPath } = await import('../src/services/manifestRebuilder');
    const relFiles: string[] = [];
    const stack: string[] = [root];
    while (stack.length) {
      const dir = stack.pop()!;
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) stack.push(full);
        } else if (/\.(wav|aif{1,2})$/i.test(entry.name)) {
          relFiles.push(full.slice(root.length + 1).replace(/\\/g, '/'));
        }
      }
    }
    let before = 0;
    try {
      const parsed = JSON.parse(await fsp.readFile(snapshotPath, 'utf8'));
      before = Array.isArray(parsed.samples) ? parsed.samples.length : 0;
    } catch {
      before = 0;
    }
    const samples = relFiles.map((rel) => entryFromPath(rel));
    await fsp.writeFile(snapshotPath, JSON.stringify({ samples }, null, 1));
    await fsp.rm(journalPath, { force: true });
    console.log(
      `manifeste reconstruit : ${before} entrées avant → ${samples.length} après, sur ${relFiles.length} fichiers du disque (journal replié).`
    );
    return;
  }

  const namingConfig = { ...DEFAULT_NAMING_CONFIG, preset: 'splice_pro' as const };
  const results: TriResult[] = [];
  const files = await walk(root, LIMIT, FROM);
  const t0 = Date.now();
  let index = 0;

  for (const file of files) {
    try {
    index++;
    let wav: DecodedWav | null = null;
    try {
      wav = decodeWav(await fsp.readFile(file));
    } catch {
      wav = null;
    }
    if (!wav) {
      results.push({
        from: file, to: null, type: 'other', category: 'one-shot', lufsBefore: 0, lufsTarget: 0,
        gainDb: 0, truePeakAfterDb: 0, confidence: 0, details: '', skipped: 'WAV non décodable (codec non PCM)',
      });
      continue;
    }

    const buffer = asAudioBuffer(wav);
    const fileName = path.basename(file);
    const metrics = calculateAudioMetrics(buffer);
    const loopInfo = detectLoopVsOneShot(buffer, fileName, undefined, metrics.sustainFactor);
    // BPM only means something on a loop; one-shots skip the expensive pass.
    const bpm = loopInfo.isLoop ? detectBpm(buffer) : undefined;
    let classification = classifySample(buffer, fileName, metrics, 0);

    // Pack prefixes lie about the family: `808clap` reads as an 808 sub
    // because the `808` substring wins the keyword order, when the name says
    // clap. When the first verdict is one of the generic buckets, try once
    // more with the pack/model tokens stripped — and only trust the second
    // pass when a real family keyword survived the strip. An acoustic guess
    // on a stripped name is not proof of anything; the machine never
    // overrules the app's classifier on a hunch.
    const GENERIC: SampleType[] = ['808', 'other'];
    if (GENERIC.includes(classification.type)) {
      const stripped = fileName
        .replace(/(^|[_\-. ])(808|909|707|606|505)/gi, '$1')
        .replace(/(^|[_\-. ])+/g, '_');
      const second = classifySample(buffer, stripped, metrics, 0);
      if (!GENERIC.includes(second.type) && second.acousticDetails.startsWith('Keyword:')) {
        classification = second;
      }
    }
    // A sound the classifier cannot name, found inside the drum tree, is more
    // likely a nameless drum than a texture: keep the app's 'other' verdict
    // for the record but file it with the percussion, not in FX.
    const fromDrumTree = file.includes(`${path.sep}01_DRUMS${path.sep}`);
    const filedType: SampleType =
      classification.type === 'other' && fromDrumTree ? 'percussion' : classification.type;

    // Key detection only for pitched sounds: the convention omits the key
    // segment for unpitched percussive sounds, and a "key" read out of a
    // hi-hat's noise is a lie (CONVENTION.md §4).
    const UNPITCHED: SampleType[] = ['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion'];
    const pitched = !UNPITCHED.includes(filedType);
    const pitch = pitched ? detectPitchAndKey(buffer) ?? {} : {};

    // — Normalise: the convention's target for what this sound is.
    const targetLufs = loopInfo.isLoop ? TARGET_LUFS_LOOP : TARGET_LUFS_ONE_SHOT;
    let gainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, targetLufs - metrics.lufs));

    // — File: the app's own namer and organizer, on a minimal sample record.
    const sample = {
      name: fileName.replace(/\.[^.]+$/, ''),
      originalFileName: fileName,
      type: filedType,
      category: loopInfo.category,
      isLoop: loopInfo.isLoop,
      isMultiSound: classification.isMultiSound,
      key: pitch.keyString,
      bpm: loopInfo.isLoop ? bpm : undefined,
      bitDepth: 24,
      sampleRate: wav.sampleRate,
      channels: wav.channels.length,
    } as unknown as SampleItem;

    const standardName = generateStandardSampleName(sample, namingConfig, index);
    // The convention caps file names at 64 characters (CONVENTION.md §9) —
    // long vendor names would also drift past filesystem comfort. A cut
    // never leaves a half token at the end.
    const cappedName =
      standardName.length > 64 ? standardName.slice(0, 64).replace(/_[^_]*$/, '') : standardName;
    const folder = classifySampleForLibrary(sample).folderPath;
    const to = path.join(root, folder, `${cappedName}.wav`);

    if (!APPLY) {
      results.push({
        from: file, to, type: filedType, category: loopInfo.category, key: pitch.keyString,
        bpm: loopInfo.isLoop ? bpm : undefined, lufsBefore: metrics.lufs, lufsTarget: targetLufs,
        gainDb, truePeakAfterDb: 0, confidence: classification.acousticConfidence,
        details: classification.acousticDetails,
      });
      continue;
    }

    // — Apply the gain, hold the true-peak ceiling, write 24-bit at native rate.
    const gained = wav.channels.map((ch) => {
      const g = Math.pow(10, gainDb / 20);
      const out = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i++) out[i] = ch[i] * g;
      return out;
    });
    const truePeakBeforeCeiling = calculateTruePeakDb(asAudioBuffer({ ...wav, channels: gained }));
    if (truePeakBeforeCeiling > CEILING_TRUE_PEAK_DB) {
      const extra = Math.pow(10, (CEILING_TRUE_PEAK_DB - truePeakBeforeCeiling) / 20);
      for (const ch of gained) for (let i = 0; i < ch.length; i++) ch[i] *= extra;
      gainDb += 20 * Math.log10(extra);
    }
    // The ceiling moved the samples: measure what actually shipped, not what
    // was about to ship.
    const truePeakAfter = calculateTruePeakDb(asAudioBuffer({ ...wav, channels: gained }));

    // Collision: keep both, number the newcomer.
    let finalTo = to;
    for (let n = 2; fs.existsSync(finalTo); n++) {
      finalTo = to.replace(/\.wav$/, `_${n}.wav`);
    }

    await fsp.mkdir(path.dirname(finalTo), { recursive: true });
    const written = encodeWav24(gained, wav.sampleRate);
    await fsp.writeFile(finalTo, written);

    // Verify before anything is removed: header, size, rate.
    const reread = decodeWav(await fsp.readFile(finalTo));
    const verified = !!reread && reread.sampleRate === wav.sampleRate && reread.channels[0].length === gained[0].length;
    if (!verified) {
      await fsp.rm(finalTo, { force: true });
      results.push({
        from: file, to: null, type: filedType, category: loopInfo.category,
        lufsBefore: metrics.lufs, lufsTarget: targetLufs, gainDb, truePeakAfterDb: truePeakAfter,
        confidence: classification.acousticConfidence, details: classification.acousticDetails,
        skipped: 'écrit non vérifié : source conservée',
      });
      continue;
    }

    // Journal first, delete the source after — the app's own rule.
    const entry = {
      path: path.dirname(finalTo).slice(root.length).replace(/\\/g, '/'),
      fileName: path.basename(finalTo),
      name: standardName,
      originalName: fileName,
      type: filedType,
      category: loopInfo.category,
      format: 'wav',
      machine: { from: file, lufsBefore: metrics.lufs, gainDb: Number(gainDb.toFixed(2)), truePeakDb: truePeakAfter },
    };
    await fsp.appendFile(journalPath, JSON.stringify(entry) + '\n', 'utf8');
    await fsp.rm(file, { force: true });

    results.push({
      from: file, to: finalTo, type: filedType, category: loopInfo.category,
      key: pitch.keyString, bpm: loopInfo.isLoop ? bpm : undefined, lufsBefore: metrics.lufs,
      lufsTarget: targetLufs, gainDb, truePeakAfterDb: truePeakAfter,
      confidence: classification.acousticConfidence, details: classification.acousticDetails,
    });
    } catch (err) {
      // A bulk pass must survive a hiccup: one unreadable or unwritable file
      // is recorded and the run goes on. The source is never touched on a
      // failure, so a re-run picks the file up again.
      results.push({
        from: file, to: null, type: 'other', category: 'one-shot', lufsBefore: 0,
        lufsTarget: 0, gainDb: 0, truePeakAfterDb: 0, confidence: 0, details: '',
        skipped: `échec au traitement : ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // — Report.
  const byType = new Map<string, number>();
  const byFolder = new Map<string, number>();
  const skipped = results.filter((r) => r.skipped);
  let gainApplied = 0;
  for (const r of results) {
    byType.set(r.type, (byType.get(r.type) ?? 0) + 1);
    if (r.to) {
      const folder = path.dirname(r.to).slice(root.length) || '(racine)';
      byFolder.set(folder, (byFolder.get(folder) ?? 0) + 1);
    }
    if (r.skipped === undefined) gainApplied++;
  }
  const seconds = (Date.now() - t0) / 1000;

  console.log(`machine à trier — ${APPLY ? 'PASSAGE RÉEL' : 'ESSAI À BLANC'} sur ${root}`);
  console.log(`fichiers : ${results.length} en ${seconds.toFixed(1)} s (${Math.round(results.length / Math.max(0.001, seconds) * 60)}/min)\n`);
  console.log('par type reconnu :');
  for (const [type, n] of [...byType.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${type.padEnd(14)} ${String(n).padStart(6)}`);
  }
  console.log('\npar dossier cible :');
  for (const [folder, n] of [...byFolder.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    console.log(`  ${folder.padEnd(48)} ${String(n).padStart(6)}`);
  }
  if (skipped.length) {
    console.log('\nrefusés :');
    for (const r of skipped.slice(0, 10)) console.log(`  ${r.from} — ${r.skipped}`);
  }
  const others = results.filter((r) => r.type === 'other');
  if (others.length) {
    console.log(`\n« other » (à voir) : ${others.length}`);
    for (const r of others.slice(0, 8)) console.log(`  ${path.basename(r.from)} — ${r.details}`);
  }
  const keys = results.filter((r) => r.key);
  const bpms = results.filter((r) => r.bpm);
  console.log(`\ntonaltés reconnues : ${keys.length}/${results.length} (les percussions non accordées n'en ont pas) · BPM (boucles) : ${bpms.length}`);
  const meanGain = results.filter((r) => !r.skipped).reduce((a, r) => a + r.gainDb, 0) / Math.max(1, gainApplied);
  console.log(`gain moyen appliqué : ${meanGain.toFixed(1)} dB (cible ${TARGET_LUFS_ONE_SHOT} LUFS one-shot / ${TARGET_LUFS_LOOP} LUFS boucle)`);
  console.log('\nexemples :');
  for (const r of results.filter((x) => !x.skipped).slice(0, 8)) {
    console.log(`  ${path.basename(r.from)}  →  ${r.to ? path.basename(r.to) : '?'}  [${r.type}${r.key ? ' ' + r.key : ''}${r.bpm ? ' ' + r.bpm + ' BPM' : ''}]`);
  }
  if (!APPLY) console.log('\n(essai à blanc : rien n’a été écrit — relancer avec --apply)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
