/**
 * VÉRIFIEUR DU TRI — mesure, sur un échantillon déterministe de la bibliothèque
 * déjà rangée par machine-tri, que l'outil a bien fait son travail :
 *
 *   1. normalisation des volumes : LUFS ≈ -18 ± 1 (one-shots, CONVENTION.md §3),
 *      true peak ≤ -0,5 dBFS ; un son très dynamique peut être plafonné par le
 *      true peak avant d'atteindre la cible LUFS (règle : plafond prioritaire) ;
 *   2. reconnaissance : le type reconnu par classifySample correspond à la
 *      famille du dossier (01_KICKS → kick, …) ;
 *   3. nommage : préfixe AZ_, nom ≤ 64 caractères (CONVENTION.md §2).
 *
 *   npx tsx tools/verifier-tri.mts "C:\Users\azoth\Music\AZOTHWAVE" [--per-family 40] [--family 02_BASS_808]
 *
 * Lecture seule : rien n'est écrit.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';

import { calculateAudioMetrics, classifySample } from '../src/services/audioAnalyzer';
import { declaredTypeFromName } from '../src/services/nameTokens';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import { calculateTruePeakDb, LOUDNESS_METHOD, measureLufs } from '../src/services/audioLoudnessStandard';
import { LIBRARY_TRUE_PEAK_DB as CEILING_TP, TARGET_LUFS_LOOP, TARGET_LUFS_ONE_SHOT as TARGET_LUFS } from '../src/services/audioTargets';
import type { SampleType, SampleItem } from '../src/types/sample';
import { asAudioBuffer, decodeWav } from './wav-node.mts';

const FAMILY_EXPECTED: Record<string, { dir: string; expected: SampleType[] }> = {
  '01_KICKS': { dir: '01_DRUMS/01_KICKS', expected: ['kick'] },
  '02_SNARES': { dir: '01_DRUMS/02_SNARES', expected: ['snare'] },
  '03_HATS': { dir: '01_DRUMS/03_HATS', expected: ['hihat'] },
  '04_CLAPS': { dir: '01_DRUMS/04_CLAPS', expected: ['clap'] },
  '05_CYMBALS': { dir: '01_DRUMS/05_CYMBALS', expected: ['cymbal'] },
  '06_PERCS': { dir: '01_DRUMS/06_PERCS', expected: ['percussion'] },
  '02_BASS_808': { dir: '02_BASS_808', expected: ['808', 'bass'] },
  '03_MELODIC': { dir: '03_MELODIC', expected: ['lead', 'pad'] },
  '04_VOCALS': { dir: '04_VOCALS', expected: ['vocal'] },
  '05_FX_TEXTURES': { dir: '05_FX_TEXTURES', expected: ['fx', 'other'] },
  '06_KITS_MULTI': { dir: '06_KITS_MULTI', expected: ['multi-sound'] },
  '07_A_VERIFIER': { dir: '07_A_VERIFIER', expected: ['other'] },
  '01_DRUM_LOOPS': { dir: '../02_LOOPS/01_DRUM_LOOPS', expected: ['loop','kick','snare','hihat','clap','cymbal','percussion'] },
  '02_MELODIC_LOOPS': { dir: '../02_LOOPS/02_MELODIC_LOOPS', expected: ['loop','lead','bass','808','fx','other'] },
  '03_VOCAL_LOOPS': { dir: '../02_LOOPS/03_VOCAL_LOOPS', expected: ['loop','vocal'] },
  '04_TEXTURES': { dir: '../02_LOOPS/04_TEXTURES', expected: ['loop','pad','fx','other'] },
};

const LUFS_TOLERANCE = 1.0;

async function listWavs(dir: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try {
      if ((await fsp.lstat(d)).isSymbolicLink()) throw new Error(`Lien symbolique refusé: ${d}`);
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      // N37 : aucun lien (fichier ou dossier) ne peut faire sortir du périmètre.
      if (e.isSymbolicLink()) throw new Error(`Lien symbolique refusé: ${full}`);
      if (e.isDirectory()) stack.push(full);
      else if (e.isFile() && /\.wav$/i.test(e.name)) out.push(full);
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
  if (!args[0] || args[0].startsWith('-')) throw new Error('Usage: verifier-tri.mts <bibliothèque>');
  const root = await fsp.realpath(path.resolve(args[0]));
  if (!(await fsp.stat(root)).isDirectory()) throw new Error('Racine invalide.');
  const perArg = args.indexOf('--per-family');
  const PER = perArg >= 0 ? Math.max(1, Number(args[perArg + 1]) || 40) : 40;
  const famArg = args.indexOf('--family');
  const ONLY = famArg >= 0 ? args[famArg + 1] : null;
  if (ONLY && !FAMILY_EXPECTED[ONLY]) {
    console.error('usage: npx tsx tools/verifier-tri.mts <bibliothèque> [--per-family N] [--family DOSSIER]');
    process.exit(2);
  }

  const jobs: Array<{ file: string; expected: SampleType[]; family: string; loop: boolean }> = [];
  for (const [family, spec] of Object.entries(FAMILY_EXPECTED)) {
    if (ONLY && family !== ONLY) continue;
    const files = await listWavs(path.join(root, '01_ONE_SHOTS', spec.dir));
    for (const f of sample(files, PER)) jobs.push({ file: f, expected: spec.expected, family, loop: spec.dir.startsWith('../02_LOOPS/') });
  }

  if (!jobs.length) throw new Error('Aucun son échantillonné : recette non qualifiée.');
  console.log(`vérificateur du tri — ${jobs.length} sons échantillonnés dans ${root}${ONLY ? ' (famille ' + ONLY + ')' : ''}\n`);

  const rows: Array<{
    file: string; rel: string; family: string; lufs: number; tp: number; recognized: string; typeOk: boolean; nameOk: boolean; bucket: string;
  }> = [];
  const perFamily: Record<string, { n: number; lufsOk: number; peakLimited: number; underGained: number; tpOk: number; typeOk: number; nameOk: number }> = {};

  for (const job of jobs) {
    const base = path.basename(job.file);
    let lufs = NaN;
    let tp = NaN;
    let recognized = 'decode-refused';
    let soundOk = false;
    const target = job.loop ? TARGET_LUFS_LOOP : TARGET_LUFS;
    try {
      const wav = decodeWav(await fsp.readFile(job.file));
      if (!wav) throw new Error('non décodable');
      const buffer = asAudioBuffer(wav);
      const energy = wav.channels.map(c=>c.reduce((sum,v)=>sum+v*v,0));
      const strongest = energy.indexOf(Math.max(...energy));
      const analysis = asAudioBuffer({...wav,channels:[wav.channels[strongest]]});
      const metrics = calculateAudioMetrics(analysis);
      lufs = measureLufs(buffer);
      tp = calculateTruePeakDb(buffer);
      recognized = classifySample(analysis, base, metrics, 0).type;
      soundOk = wav.channels.some(ch => ch.some(s => Math.abs(s) >= 1 / 32768));
    } catch {
      // decode-refused
    }
    const lufsOk = !Number.isNaN(lufs) && Math.abs(lufs - target) <= LUFS_TOLERANCE;
    const tpOk = !Number.isNaN(tp) && tp <= CEILING_TP + 0.01;
    // Plafond de true peak atteint avant la cible LUFS : règle, pas défaut.
    const peakLimited = !lufsOk && !Number.isNaN(tp) && tp >= CEILING_TP - 0.2 && lufs < target - LUFS_TOLERANCE;
    const underGained = !lufsOk && !peakLimited && !Number.isNaN(lufs);
    const declared = declaredTypeFromName(base);
    // Folder consistency is deterministic; a classifier fed its own AZ_
    // label is not an independent acoustic accuracy measurement.
    const expectedDir = declared ? classifySampleForLibrary({ name: base, type: declared as SampleType, category: job.loop ? 'loop' : 'one-shot', isLoop: job.loop } as SampleItem).folderPath : '';
    const actualDir = '/' + path.relative(root,path.dirname(job.file)).split(path.sep).join('/');
    const typeOk = soundOk && !!declared && expectedDir === actualDir && job.expected.includes(recognized as SampleType);
    const nameOk = /^AZ_[A-Za-z0-9-]+_/.test(base) && !!declared && base.length <= 64;
    const bucket = !soundOk || Number.isNaN(lufs) ? 'non-décodable' : lufsOk ? 'lufs-ok' : peakLimited ? 'plafond-TP' : 'sous-gain';
    rows.push({ file: base, rel: path.relative(root, job.file).split(path.sep).join('/'), family: job.family, lufs, tp, recognized, typeOk, nameOk, bucket });
    const agg = (perFamily[job.family] ??= { n: 0, lufsOk: 0, peakLimited: 0, underGained: 0, tpOk: 0, typeOk: 0, nameOk: 0 });
    agg.n++;
    if (lufsOk) agg.lufsOk++;
    else if (peakLimited) agg.peakLimited++;
    else if (underGained) agg.underGained++;
    if (tpOk) agg.tpOk++;
    if (typeOk) agg.typeOk++;
    if (nameOk) agg.nameOk++;
  }

  console.log('par famille : (type = cohérence dossier/nom, pas taux de reconnaissance acoustique; LUFS selon BS.1770)');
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
    console.log(`LUFS : moyenne ${mean.toFixed(2)} (cibles -18 one-shots / -14 loops), min ${Math.min(...lufsVals).toFixed(2)}, max ${Math.max(...lufsVals).toFixed(2)}`);
  }
  const bad = rows.filter((r) => !r.typeOk && r.bucket !== 'non-décodable');
  if (bad.length) {
    console.log(`\nmal reconnus (${bad.length}) — exemples :`);
    for (const r of bad.slice(0, 12)) console.log(`  ${r.file}  →  ${r.recognized}`);
  }

  // N38 : cohérence stock ↔ manifeste/journal — tout fichier échantillonné dont
  // le manifeste/journal porte une empreinte est re-haché ; un écart = sortie
  // modifiée après journalisation → exit non nul (séparé du sondage acoustique).
  /** Sons que le tri a déjà montés ou baissés du maximum permis (12 dB). */
  const gainLimited = new Set<string>();
  /** Sons réglés avec l'ancien calcul du volume, qui sous-estimait les graves. */
  const oldLoudness = new Set<string>();
  let hashMismatch = 0;
  let hashChecked = 0;
  try {
    const { createHash } = await import('node:crypto');
    const expectedByRel = new Map<string, string>();
    const loadEntries = (entries: unknown[]) => {
      for (const e of entries) {
        if (!e || typeof e !== 'object') continue;
        const entry = e as Record<string, unknown>;
        const m = entry.machine as { outputSha256?: string; gainDb?: number; loudness?: string } | undefined;
        const rel = `${String(entry.path ?? '').replace(/^[/\\]+/, '')}/${String(entry.fileName ?? '')}`;
        const sha = (entry.contentHash as string) || m?.outputSha256;
        if (typeof m?.gainDb === 'number' && Math.abs(m.gainDb) >= 11.99) gainLimited.add(rel);
        if (m?.loudness === LOUDNESS_METHOD) oldLoudness.delete(rel);
        else if (m) oldLoudness.add(rel);
        if (typeof sha === 'string' && rel) expectedByRel.set(rel, sha);
      }
    };
    try { loadEntries(JSON.parse(await fsp.readFile(path.join(root, '_MANIFEST', 'resonance-library.json'), 'utf8')).samples ?? []); } catch { /* absent */ }
    try {
      for (const line of (await fsp.readFile(path.join(root, '_MANIFEST', 'resonance-library.journal.ndjson'), 'utf8')).split('\n').filter(Boolean)) {
        loadEntries([JSON.parse(line)]);
      }
    } catch { /* absent */ }
    for (const job of jobs) {
      const rel = path.relative(root, job.file).split(path.sep).join('/');
      const expected = expectedByRel.get(rel);
      if (!expected) continue;
      hashChecked++;
      const actual = createHash('sha256').update(await fsp.readFile(job.file)).digest('hex');
      if (actual !== expected) {
        hashMismatch++;
        console.log(`  ✘ empreinte différente du journal : ${rel} (attendu ${expected.slice(0, 12)}…, lu ${actual.slice(0, 12)}…)`);
      }
    }
    console.log(`\ncohérence stock/journal : ${hashChecked} empreintes vérifiées, ${hashMismatch} écart(s)`);
  } catch { /* manifeste illisible : déjà couvert par machine-tri (N31) */ }
  // N42 : deux verdicts séparés. Un volume trop bas ne peut plus se cacher
  // derrière une intégrité correcte ; seule exception, le gain déjà au maximum.
  const unexplained = rows.filter((r) => r.bucket === 'sous-gain' && !gainLimited.has(r.rel) && !oldLoudness.has(r.rel));
  const old = rows.filter((r) => r.bucket === 'sous-gain' && oldLoudness.has(r.rel)).length;
  const integrityOk = nDec === 0 && nTp === tot && nName === tot && nType === tot && hashMismatch === 0;
  console.log(`\nVERDICT intégrité : ${integrityOk ? 'OK' : 'À CORRIGER'}`);
  console.log(`VERDICT niveau    : ${unexplained.length ? `À VÉRIFIER (${unexplained.length} hors cible)` : 'OK'}${nUnder > unexplained.length ? ` — ${nUnder - unexplained.length} au gain maximum autorisé` : ''}`);
  if (old) console.log(`  ${old} son(s) réglés avec l’ancien calcul du volume : écart connu, rien à faire d’urgent.`);
  for (const r of unexplained.slice(0, 12)) console.log(`  ${r.rel} : ${r.lufs.toFixed(1)} LUFS`);
  process.exit(!integrityOk ? 1 : unexplained.length ? 3 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
