/**
 * VÉRIFIEUR DU TRI — mesure, sur un échantillon déterministe de la bibliothèque
 * déjà rangée par machine-tri, que l'outil a bien fait son travail :
 *
 *   1. normalisation des volumes : LUFS ≈ -18 ± 1 (one-shots, CONVENTION.md §8),
 *      true peak ≤ -0,5 dBFS ; un son très dynamique peut être plafonné par le
 *      true peak avant d'atteindre la cible LUFS (règle : plafond prioritaire) ;
 *   2. reconnaissance : le type reconnu par classifySample correspond à la
 *      famille du dossier (01_KICKS → kick, …) ;
 *   3. nommage : préfixe AZ_, nom ≤ 64 caractères (CONVENTION.md §9).
 *
 *   npx tsx tools/verifier-tri.mts "C:\Users\azoth\Music\AZOTHWAVE" [--per-family 40] [--family 02_BASS_808]
 *
 * Lecture seule : rien n'est écrit.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';

import { calculateAudioMetrics, classifySample } from '../src/services/audioAnalyzer';
import { calculateTruePeakDb } from '../src/services/audioLoudnessStandard';
import type { SampleType } from '../src/types/sample';
import { asAudioBuffer, decodeWav } from './wav-node.mts';

const FAMILY_EXPECTED: Record<string, { dir: string; expected: SampleType[] }> = {
  '01_KICKS': { dir: '01_DRUMS/01_KICKS', expected: ['kick'] },
  '02_SNARES': { dir: '01_DRUMS/02_SNARES', expected: ['snare'] },
  '03_HATS': { dir: '01_DRUMS/03_HATS', expected: ['hihat'] },
  '04_CLAPS': { dir: '01_DRUMS/04_CLAPS', expected: ['clap'] },
  '05_CYMBALS': { dir: '01_DRUMS/05_CYMBALS', expected: ['cymbal'] },
  '06_PERCS': { dir: '01_DRUMS/06_PERCS', expected: ['percussion'] },
  '02_BASS_808': { dir: '02_BASS_808', expected: ['808', 'bass'] },
};

const TARGET_LUFS = -18.0;
const LUFS_TOLERANCE = 1.0;
const CEILING_TP = -0.5;

async function listWavs(dir: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (/\.wav$/i.test(e.name)) out.push(full);
    }
  }
  return out.sort();
}

/** Evenly spaced sample of n files out of the sorted list (deterministic). */
function sample<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const root = path.resolve(args[0] ?? '');
  const perArg = args.indexOf('--per-family');
  const PER = perArg >= 0 ? Math.max(1, Number(args[perArg + 1]) || 40) : 40;
  const famArg = args.indexOf('--family');
  const ONLY = famArg >= 0 ? args[famArg + 1] : null;
  if (!root) {
    console.error('usage: npx tsx tools/verifier-tri.mts <bibliothèque> [--per-family N] [--family DOSSIER]');
    process.exit(2);
  }

  const jobs: Array<{ file: string; expected: SampleType[]; family: string }> = [];
  for (const [family, spec] of Object.entries(FAMILY_EXPECTED)) {
    if (ONLY && family !== ONLY) continue;
    const files = await listWavs(path.join(root, '01_ONE_SHOTS', spec.dir));
    for (const f of sample(files, PER)) jobs.push({ file: f, expected: spec.expected, family });
  }

  console.log(`vérificateur du tri — ${jobs.length} sons échantillonnés dans ${root}${ONLY ? ' (famille ' + ONLY + ')' : ''}\n`);

  const rows: Array<{
    file: string; family: string; lufs: number; tp: number; recognized: string; typeOk: boolean; nameOk: boolean; bucket: string;
  }> = [];
  const perFamily: Record<string, { n: number; lufsOk: number; peakLimited: number; underGained: number; tpOk: number; typeOk: number; nameOk: number }> = {};

  for (const job of jobs) {
    const base = path.basename(job.file);
    let lufs = NaN;
    let tp = NaN;
    let recognized = 'decode-refused';
    try {
      const wav = decodeWav(await fsp.readFile(job.file));
      if (!wav) throw new Error('non décodable');
      const buffer = asAudioBuffer(wav);
      const metrics = calculateAudioMetrics(buffer);
      lufs = metrics.lufs;
      tp = calculateTruePeakDb(buffer);
      recognized = classifySample(buffer, base, metrics, 0).type;
    } catch {
      // decode-refused
    }
    const lufsOk = !Number.isNaN(lufs) && Math.abs(lufs - TARGET_LUFS) <= LUFS_TOLERANCE;
    const tpOk = !Number.isNaN(tp) && tp <= CEILING_TP + 0.01;
    // Plafond de true peak atteint avant la cible LUFS : règle, pas défaut.
    const peakLimited = !lufsOk && !Number.isNaN(tp) && tp > -6 && lufs < TARGET_LUFS - LUFS_TOLERANCE;
    const underGained = !lufsOk && !peakLimited && !Number.isNaN(lufs);
    const typeOk = job.expected.includes(recognized as SampleType);
    const nameOk = /^AZ_[A-Za-z0-9]+_/.test(base) && base.length <= 64;
    const bucket = Number.isNaN(lufs) ? 'non-décodable' : lufsOk ? 'lufs-ok' : peakLimited ? 'plafond-TP' : 'sous-gain';
    rows.push({ file: base, family: job.family, lufs, tp, recognized, typeOk, nameOk, bucket });
    const agg = (perFamily[job.family] ??= { n: 0, lufsOk: 0, peakLimited: 0, underGained: 0, tpOk: 0, typeOk: 0, nameOk: 0 });
    agg.n++;
    if (lufsOk) agg.lufsOk++;
    else if (peakLimited) agg.peakLimited++;
    else if (underGained) agg.underGained++;
    if (tpOk) agg.tpOk++;
    if (typeOk) agg.typeOk++;
    if (nameOk) agg.nameOk++;
  }

  console.log('par famille :');
  console.log('  famille        n   LUFS ok  plafond-TP  sous-gain   TP ok   type OK  nom OK');
  for (const [fam, a] of Object.entries(perFamily)) {
    console.log(
      `  ${fam.padEnd(14)} ${String(a.n).padStart(4)}   ${String(a.lufsOk).padStart(4)}/${a.n}    ${String(a.peakLimited).padStart(4)}/${a.n}     ${String(a.underGained).padStart(4)}/${a.n}    ${String(a.tpOk).padStart(4)}/${a.n}   ${String(a.typeOk).padStart(4)}/${a.n}   ${String(a.nameOk).padStart(4)}/${a.n}`
    );
  }
  const tot = rows.length;
  const nDec = rows.filter((r) => r.bucket === 'non-décodable').length;
  const nLufs = rows.filter((r) => r.bucket === 'lufs-ok').length;
  const nPeak = rows.filter((r) => r.bucket === 'plafond-TP').length;
  const nUnder = rows.filter((r) => r.bucket === 'sous-gain').length;
  const nTp = rows.filter((r) => !Number.isNaN(r.tp) && r.tp <= CEILING_TP + 0.01).length;
  const nType = rows.filter((r) => r.typeOk).length;
  const nName = rows.filter((r) => r.nameOk).length;
  console.log(`\ntotal : ${tot} — LUFS ok ${nLufs}/${tot}, plafonnés TP ${nPeak}/${tot}, sous-gain ${nUnder}/${tot}, TP ≤ -0,5 ok ${nTp}/${tot}, type ok ${nType}/${tot}, nom ok ${nName}/${tot}, non décodables ${nDec}`);

  const lufsVals = rows.filter((r) => !Number.isNaN(r.lufs)).map((r) => r.lufs);
  if (lufsVals.length) {
    const mean = lufsVals.reduce((a, b) => a + b, 0) / lufsVals.length;
    console.log(`LUFS : moyenne ${mean.toFixed(2)} (cible ${TARGET_LUFS}), min ${Math.min(...lufsVals).toFixed(2)}, max ${Math.max(...lufsVals).toFixed(2)}`);
  }
  const bad = rows.filter((r) => !r.typeOk && r.bucket !== 'non-décodable');
  if (bad.length) {
    console.log(`\nmal reconnus (${bad.length}) — exemples :`);
    for (const r of bad.slice(0, 12)) console.log(`  ${r.file}  →  ${r.recognized}`);
  }
  process.exit(nDec > 0 || nType < tot ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
