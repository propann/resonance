/**
 * LA MACHINE À TRIER — the acoustic curation machine, run offline, app closed.
 *
 * Walks a folder of WAV files and, for each one: decodes it, RECOGNISES what it
 * is (the app's own analyzers, measurement first, name keywords only as a
 * hint), NORMALISES it (LUFS targets of the project's convention: −18 LUFS
 * for one-shots, −14 LUFS for loops, estimated inter-sample peak held under −0.5 dBFS), then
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
 *   … --avis avis.json      # croise le nom avec l'écoute de l'IA (avis-tri.py)
 *
 * Safety, same rule as the app's reception: a source is deleted only after
 * its target is written, re-read and journalled (`_MANIFEST/…journal.ndjson`,
 * the same journal the app merges). Dry-run touches nothing.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { declaredTypeFromName } from '../src/services/nameTokens';
import {
  calculateAudioMetrics,
  classifyDrumByCurve,
  classifySample,
  nameContradiction,
  sourceTypeFromName,
  CUT_NAME,
  detectBpm,
  detectLoopVsOneShot,
  detectPitchAndKey,
} from '../src/services/audioAnalyzer';
import { calculateTruePeakDb, LOUDNESS_METHOD, measureLufs } from '../src/services/audioLoudnessStandard';
import { LIBRARY_TRUE_PEAK_DB as CEILING_TRUE_PEAK_DB, MAX_GAIN_DB, TARGET_LUFS_LOOP, TARGET_LUFS_ONE_SHOT } from '../src/services/audioTargets';
import {
  DEFAULT_NAMING_CONFIG,
  generateStandardSampleName,
} from '../src/services/sampleNamingConvention';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import { asAudioBuffer, decodeWav, encodeWav24, type DecodedWav } from './wav-node.mts';
import { decide, decideCut, readHearing, receivedPath } from './avis-ia.mts';
import { classifySound } from '../src/services/op1KitPlacement';
import { measureAudioBuffer } from '../src/services/op1Composite';
import { appendDurable, moveExclusive, publishManifest, readManifest, withLibraryLock } from './library-safety.mts';
import { nativeChunks, withNativeChunks } from './wav-node.mts';
import type { SampleItem, SampleType, SampleCategory } from '../src/types/sample';


const SKIP_DIRS = new Set([
  '_MANIFEST',
  '03_HARDWARE',
  '90_ARCHIVES_ET_INFOS',
  '99_Documentation',
  'tools',
  'node_modules',
  // Conteneurs déjà structurés à dessein, pas des dossiers de sons à trier :
  '08_PACKS_64MB', // packs 64 Mo par style (EP-133)
  '90_Doublons_A_Verifier',
  '_DOUBLONS-SONS',
  '00_SAMPLES_A_RANGER', // inbox vide
  '04_Pocket_Operator', // ressource machine (comme 03_HARDWARE)
]);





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

const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
/** Refuse symlink components and out-of-root relative paths. */
async function safePath(root: string, candidate: string): Promise<void> {
  const rel = path.relative(root, candidate);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('Chemin hors bibliothèque.');
  let current = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { if ((await fsp.lstat(current)).isSymbolicLink()) throw new Error(`Lien symbolique refusé : ${current}`); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
}
function conventionNamedInPlace(root: string, file: string): boolean {
  const name = path.basename(file);
  if (!/^AZ_/i.test(name) || name.length > 64) return false;
  const type = declaredTypeFromName(name) as SampleType | undefined;
  if (!type) return false;
  const relative = path.relative(root, file).split(path.sep).join('/');
  const category: SampleCategory = relative.startsWith('02_LOOPS/') ? 'loop' : 'one-shot';
  const classified = classifySampleForLibrary({ name, type, category, isLoop: category === 'loop' } as SampleItem);
  return '/' + path.posix.dirname(relative) === classified.folderPath;
}
/** Filename budget includes extension and suffix; reserve the metadata tail. */
function compactName(stem: string, suffix = ''): string {
  const max = 60 - suffix.length;
  if (stem.length <= max) return stem + suffix;
  const shortHash = '_' + hash(Buffer.from(stem)).slice(0, 8);
  const tail = stem.match(/(?:_[A-G](?:#|b)?(?:m|maj|min)?)?(?:_\d{2,3})?$/)?.[0] ?? '';
  return stem.slice(0, max - shortHash.length - tail.length).replace(/_+$/, '') + shortHash + tail + suffix;
}
/** L'original trié n'est jamais détruit : il part ici, intact (N32). */
const MASTERS_REL = '_MANIFEST/masters';
/** Déjà rangé ≠ vérifié : l'en-tête de ces sons est contrôlé à part (N29). */
const filedInPlace: string[] = [];
async function headerProblem(file: string): Promise<string | null> {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(size, 65536));
    await handle.read(head, 0, head.length, 0);
    if (head.length < 44 || head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return 'pas un WAV';
    if (head.readUInt32LE(4) + 8 > size) return 'fichier tronqué';
    let seenFmt = false;
    for (let at = 12; at + 8 <= size;) {
      const chunk = Buffer.alloc(8);
      await handle.read(chunk, 0, 8, at);
      const id = chunk.toString('latin1', 0, 4), length = chunk.readUInt32LE(4);
      if (at + 8 + length > size) return 'données tronquées';
      if (id === 'fmt ') seenFmt = true;
      if (id === 'data') return !seenFmt ? 'format absent' : length ? null : 'aucun son dedans';
      at += 8 + length + (length & 1);
    }
    return 'aucun son dedans';
  } finally { await handle.close(); }
}
async function walk(root: string, limit: number, from?: string): Promise<string[]> {
  const files: string[] = [];
  const start = from ? path.resolve(root, from) : root;
  await safePath(root, start);
  if (!(await fsp.stat(start)).isDirectory()) throw new Error("Source non répertoire.");
  if (from && path.relative(root, start).split(path.sep).some((part) => SKIP_DIRS.has(part))) throw new Error("Dossier protégé.");
  const stack: string[] = [start];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      throw new Error(`Dossier illisible : ${dir}`);
    }
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('AZ_')) stack.push(full);
      } else if (entry.isFile() && /\.(wav)$/i.test(entry.name)) {
        // Already convention-named: the machine did this one, leave it be.
        if (conventionNamedInPlace(root, full)) { filedInPlace.push(full); continue; }
        files.push(full);
        if (files.length >= limit) return files;
      }
    }
  }
  return files;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (!args[0] || args[0].startsWith('-')) throw new Error('Usage : machine-tri.mts <bibliothèque> [--from dossier] [--apply]');
  const root = await fsp.realpath(path.resolve(args[0]));
  if (!(await fsp.stat(root)).isDirectory()) throw new Error('Bibliothèque non répertoire.');
  const APPLY = args.includes('--apply');
  const limitArg = args.indexOf('--limit');
  const LIMIT = limitArg >= 0 ? Math.max(1, Number(args[limitArg + 1]) || 100) : Infinity;
  const fromArg = args.indexOf('--from');
  const FROM = fromArg >= 0 ? args[fromArg + 1] : undefined;
  if (fromArg >= 0 && (!FROM || FROM.startsWith('-') || path.isAbsolute(FROM))) throw new Error('--from exige un dossier relatif.');
  if (FROM) { const start = path.resolve(root, FROM); await safePath(root, start); if (path.relative(root,start).split(path.sep).some((part) => SKIP_DIRS.has(part))) throw new Error('Dossier protégé.'); if (!(await fsp.stat(start)).isDirectory()) throw new Error('Source non répertoire.'); }
  const avisArg = args.indexOf('--avis');
  if (avisArg >= 0 && !args[avisArg + 1]) throw new Error("--avis exige le rapport d'avis-tri.py.");
  const hearing = avisArg >= 0 ? await readHearing(args[avisArg + 1]) : null;
  if (root === path.parse(root).root) throw new Error("Racine système refusée comme bibliothèque.");
  const journalPath = path.join(root, '_MANIFEST', 'resonance-library.journal.ndjson');
  const snapshotPath = path.join(root, '_MANIFEST', 'resonance-library.json');
  await safePath(root, journalPath);
  await safePath(root, snapshotPath);
  const writes = APPLY || args.includes('--rebuild-manifest');
  const pass = async (): Promise<void> => {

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
        throw new Error(`Dossier illisible : ${dir}`);
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) stack.push(full);
        } else if (entry.isFile() && /\.(wav|aif{1,2})$/i.test(entry.name)) {
          relFiles.push(full.slice(root.length + 1).replace(/\\/g, '/'));
        }
      }
    }
    const { entries: existing, journalBytes } = await readManifest(root);
    const before = existing.size;
    const samples = relFiles.sort().map((rel) => existing.get(rel) ?? entryFromPath(rel));
    await publishManifest(root, samples, journalBytes);
    console.log(
      `manifeste reconstruit : ${before} entrées avant → ${samples.length} après, sur ${relFiles.length} fichiers du disque (journal replié).`
    );
    return;
  }

  const duplicates = new Map<string, { file: string; sha?: string; fromHistory?: boolean }>();
  const addHistory = (entry: Record<string, unknown>) => {
    const machine = entry.machine as { sourceSha256?: string; outputSha256?: string } | undefined;
    if (machine?.sourceSha256 && machine.outputSha256) {
      const folder = String(entry.path ?? '').replace(/^[/\\]+/, '');
      // fromHistory : entrée d'un run précédent (reprise N40), pas un doublon
      // détecté dans le run courant (qui doit toujours être signalé).
      duplicates.set(machine.sourceSha256, { file: path.resolve(root, folder, String(entry.fileName)), sha: machine.outputSha256, fromHistory: true });
    }
  };
  // N31 : un snapshot/journal invalide est refusé AVANT toute mutation.
  try {
    const snapshot = JSON.parse(await fsp.readFile(snapshotPath, 'utf8'));
    const { validateManifestSnapshot } = await import('../src/services/libraryManifest');
    const problems = validateManifestSnapshot(snapshot);
    if (problems.length) {
      console.error(`Manifeste invalide (${problems.length} problème(s), ex: ${problems[0]}) — aucune mutation, --rebuild-manifest pour reconstruire depuis le disque.`);
      process.exit(2);
    }
    for (const entry of snapshot.samples) addHistory(entry);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') { /* pas de snapshot */ }
    else if (error instanceof SyntaxError) { console.error('Manifeste illisible (JSON invalide) — aucune mutation.'); process.exit(2); }
    else throw error;
  }
  try {
    for (const line of (await fsp.readFile(journalPath, 'utf8')).split('\n').filter((s) => s.trim())) {
      const entry = JSON.parse(line);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        console.error('Journal invalide (ligne non objet) — aucune mutation.');
        process.exit(2);
      }
      addHistory(entry);
    }
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }

  const namingConfig = { ...DEFAULT_NAMING_CONFIG, preset: 'splice_pro' as const };
  const results: TriResult[] = [];
  // Noms promis dans ce passage : l'essai à blanc annonce EXACTEMENT ceux du
  // passage réel, suffixes compris (N39).
  const promised = new Map<string, string>();
  const files = await walk(root, LIMIT, FROM);
  if (APPLY && files.length) await fsp.mkdir(path.dirname(journalPath), { recursive: true });
  const t0 = Date.now();
  let index = 0;

  for (const file of files) {
    try {
    index++;
    await safePath(root, file);
    const original = await fsp.readFile(file);
    const sourceSha = hash(original);
    const duplicate = duplicates.get(sourceSha);
    if (duplicate) {
      await safePath(root, duplicate.file);
      let verified = !duplicate.sha; // earlier proposed target, dry-run only
      let targetExists = false;
      if (duplicate.sha) {
        try {
          targetExists = true;
          verified = hash(await fsp.readFile(duplicate.file)) === duplicate.sha;
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      }
      if (verified && targetExists && duplicate.fromHistory) {
        // N40 : reprise idempotente — la sortie journallée existe encore avec la
        // bonne empreinte : on saute sans rien écrire ni supprimer.
        results.push({
          from: file, to: duplicate.file, type: 'other', category: 'one-shot', lufsBefore: 0, lufsTarget: 0,
          gainDb: 0, truePeakAfterDb: 0, confidence: 0, details: '',
          skipped: `déjà trié (reprise idempotente, sha ${sourceSha.slice(0, 12)}…)`,
        });
        continue;
      }
      if (verified) throw new Error(`Doublon SHA-256 : ${duplicate.file}; source conservée pour vérification`);
    }
    let wav: DecodedWav | null = null;
    try {
      wav = decodeWav(original);
    } catch {
      wav = null;
    }
    if (!wav) {
      results.push({
        from: file, to: null, type: 'other', category: 'one-shot', lufsBefore: 0, lufsTarget: 0,
        gainDb: 0, truePeakAfterDb: 0, confidence: 0, details: '', skipped: 'WAV non décodable ou invalide',
      });
      continue;
    }

    const peak = wav.channels.reduce((max, ch) => ch.reduce((p, value) => Math.max(p, Math.abs(value)), max), 0);
    if (!wav.channels[0].length || !Number.isFinite(peak) || peak < 1 / 32768) throw new Error('Signal silencieux, vide ou non fini : source conservée.');
    // N46 : un DC constant seul (offset fixe, aucune énergie AC) n'est pas un
    // son utilisable — on refuse avant toute transformation.
    const { acPeak } = await import('./safe-fs.mts');
    const ac = wav.channels.reduce((m, ch) => Math.max(m, acPeak(ch)), 0);
    if (!Number.isFinite(ac) || ac < 1 / 32768) throw new Error('DC seul, aucune énergie AC : source conservée (quarantaine « à vérifier »).');
    const buffer = asAudioBuffer(wav);
    // Metadata analysis uses the strongest-energy channel, not an arbitrary
    // silent left channel. Output always retains every source channel.
    const energy = wav.channels.map(ch => ch.reduce((sum,value) => sum + value*value, 0));
    const strongest = energy.indexOf(Math.max(...energy));
    const analysis = asAudioBuffer({ ...wav, channels: [wav.channels[strongest]] });
    const fileName = path.basename(file);
    const metrics = { ...calculateAudioMetrics(analysis), lufs: measureLufs(buffer) };
    const measuredBpm = buffer.duration >= 1.4 ? detectBpm(buffer) : undefined;
    const loopInfo = detectLoopVsOneShot(buffer, fileName, measuredBpm, metrics.sustainFactor);
    const bpm = loopInfo.isLoop ? measuredBpm : undefined;
    let classification = classifySample(analysis, fileName, metrics, 0);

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
      const second = classifySample(analysis, stripped, metrics, 0);
      if (!GENERIC.includes(second.type) && second.acousticDetails.startsWith('Keyword:')) {
        classification = second;
      }
    }
    // La courbe d'une boucle ne désigne pas un instrument : sans mot du
    // fabricant, une boucle mesurée reste « loop », jamais « 808 » ou « kick ».
    if (loopInfo.isLoop && classification.acousticConfidence > 0 && !sourceTypeFromName(fileName)) {
      classification = { ...classification, type: 'loop', acousticDetails: 'boucle mesurée, instrument non nommé' };
    }
    // ——— N43 : un nom de fichier n'est PAS une preuve acoustique. ———
    // Un verdict nominal (mot-clé, type déclaré) porte une confiance
    // acoustique de 0 : sans corroboration mesurée, le son n'est PAS
    // classé automatiquement — il part en « À vérifier » et reste en place.
    // Le même PCM doit obtenir la même décision quel que soit son nom.
    let reviewReason: string | null = null;
    // Notre ancien verdict (AZ_Clap_…) ne se confirme pas tout seul : si le mot
    // du fabricant dit autre chose, c'est à l'opérateur de trancher.
    const contradiction = nameContradiction(fileName);
    if (contradiction) reviewReason = `rangé en « ${contradiction.declared} » mais le nom d'origine dit « ${contradiction.source} »`;
    // L'IA a écouté : son avis est une mesure, indépendante du nom.
    const cut = CUT_NAME.test(fileName), heard = hearing?.sounds[sourceSha];
    if (cut && !heard) reviewReason ??= "découpe d'une boucle : il faut l'écoute de l'IA (--avis)";
    const opinion = !hearing || reviewReason ? undefined
      : cut && heard ? decideCut(heard, hearing.classes, classifySound(measureAudioBuffer(analysis)), buffer.duration)
        : loopInfo.isLoop ? undefined : decide(receivedPath(root, file), hearing, sourceSha);
    if (opinion && 'review' in opinion) reviewReason = opinion.review;
    else if (opinion && 'type' in opinion) {
      classification = { ...classification, type: opinion.type, isMultiSound: false, acousticConfidence: opinion.confidence, acousticDetails: opinion.details };
    }
    if (!reviewReason && classification.acousticConfidence <= 0) {
      const loopCorroborated =
        loopInfo.isLoop && (classification.type === 'loop' || classification.type === 'multi-sound');
      if (loopCorroborated) {
        // « loop » + boucle MESURÉE (BPM/métrique détectés) : corroboration.
        classification = {
          ...classification,
          acousticConfidence: 0.6,
          acousticDetails: `${classification.acousticDetails} + boucle mesurée (${bpm ?? '?'} BPM)`,
        };
      } else if (buffer.duration < 1.2) {
        const curve = classifyDrumByCurve(analysis, metrics);
        if (!curve || curve.confidence < 0.85) {
          reviewReason = "confiance acoustique insuffisante — le nom seul n'est pas une preuve";
        } else if (curve.type !== classification.type) {
          reviewReason = `indices contradictoires — nom « ${classification.type} » vs mesure « ${curve.type} »`;
        } else {
          classification = {
            ...classification,
            acousticConfidence: curve.confidence,
            acousticDetails: `corroboré : ${curve.details}`,
          };
        }
      } else {
        reviewReason = "confiance acoustique insuffisante — le nom seul n'est pas une preuve";
      }
    }
    if (reviewReason) {
      // Proposition, jamais application : le son reste où il est, la
      // décision monte à l'opérateur (contrat agent IA audio, N43).
      results.push({
        from: file, to: null, type: classification.type, category: loopInfo.category,
        key: undefined, bpm: loopInfo.isLoop ? bpm : undefined, lufsBefore: metrics.lufs,
        lufsTarget: 0, gainDb: 0, truePeakAfterDb: 0, confidence: classification.acousticConfidence,
        details: `À vérifier : ${reviewReason} (hypothèse nominale « ${classification.type} », provenance ${classification.acousticDetails})`,
        skipped: `À vérifier : ${reviewReason}`,
      });
      continue;
    }

    // Un son que personne ne sait nommer reste « à vérifier », même trouvé dans la batterie.
    const filedType: SampleType = classification.type;

    // Key detection only for pitched sounds: the convention omits the key
    // segment for unpitched percussive sounds, and a "key" read out of a
    // hi-hat's noise is a lie (CONVENTION.md §2).
    const pitched = ['808','bass','lead','pad'].includes(filedType);
    const candidatePitch = pitched ? detectPitchAndKey(analysis) : null;
    const pitch = candidatePitch?.pitchHz ? candidatePitch : {};

    // — Normalise: the convention's target for what this sound is.
    if (filedType === 'loop' && !loopInfo.isLoop) throw new Error('Nom/type de boucle contradictoire : source conservée pour vérification.');
    const targetLufs = loopInfo.isLoop ? TARGET_LUFS_LOOP : TARGET_LUFS_ONE_SHOT;
    let gainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, targetLufs - metrics.lufs));

    // — File: the app's own namer and organizer, on a minimal sample record.
    const sample = {
      name: fileName.replace(/\.[^.]+$/, '').replace(/^AZ_[^_]+_/i, ''),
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
    // The convention caps file names at 64 characters (CONVENTION.md §2) —
    // long vendor names would also drift past filesystem comfort. A cut
    // never leaves a half token at the end.
    const cappedName = compactName(standardName);
    // Le rangement lit le nom : on lui donne le nom standard (qui déclare le
    // type retenu par la mesure), sinon le mot vendeur d'origine (« Percussion »)
    // gagne et le son finit dans 06_PERCS alors qu'il s'appelle AZ_Clap_…
    sample.name = cappedName;
    const destination = classifySampleForLibrary(sample);
    const folder = destination.folderPath;
    if (destination.category !== loopInfo.category) loopInfo.category = destination.category;
    const to = path.join(root, folder, `${cappedName}.wav`);

    await safePath(root, to);

    // — Apply the gain, hold the true-peak ceiling, write 24-bit at native rate.
    const gained = wav.channels.map((ch) => {
      const g = Math.pow(10, gainDb / 20);
      const out = new Float32Array(ch.length);
      for (let i = 0; i < ch.length; i++) out[i] = ch[i] * g;
      return out;
    });
    const truePeakBeforeCeiling = calculateTruePeakDb(asAudioBuffer({ ...wav, channels: gained }));
    if (truePeakBeforeCeiling >= CEILING_TRUE_PEAK_DB) {
      // Margin for the meter's 0.1 dB rounding and PCM quantization.
      const extra = Math.pow(10, (CEILING_TRUE_PEAK_DB - 0.1 - truePeakBeforeCeiling) / 20);
      for (const ch of gained) for (let i = 0; i < ch.length; i++) ch[i] *= extra;
      gainDb += 20 * Math.log10(extra);
    }
    // The ceiling moved the samples: measure what actually shipped, not what
    // was about to ship.
    let truePeakAfter = calculateTruePeakDb(asAudioBuffer({ ...wav, channels: gained }));

    // Les informations rangées dans le fichier d'origine (nom, auteur, repères)
    // sont recopiées : le nombre d'images ne change pas, les repères restent justes.
    const written = withNativeChunks(encodeWav24(gained, wav.sampleRate), nativeChunks(original));
    const writtenSha = hash(written);
    let finalTo = to;
    for (let n = 1; ; n++) {
      finalTo = path.join(root, folder, `${compactName(standardName, n === 1 ? '' : `_${n}`)}.wav`);
      await safePath(root, finalTo);
      const key = finalTo.toLowerCase();
      const onDisk = fs.existsSync(finalTo);
      const sameBytes = promised.get(key) === writtenSha || (onDisk && hash(await fsp.readFile(finalTo)) === writtenSha);
      if (sameBytes) throw new Error(`Doublon numérique : même cible ${finalTo}, source conservée pour vérification`);
      if (onDisk || promised.has(key)) continue;
      promised.set(key, writtenSha);
      break;
    }

    if (!APPLY) {
      duplicates.set(sourceSha, { file: finalTo });
      results.push({
        from: file, to: finalTo, type: filedType, category: loopInfo.category, key: pitch.keyString,
        bpm: loopInfo.isLoop ? bpm : undefined, lufsBefore: metrics.lufs, lufsTarget: targetLufs,
        gainDb, truePeakAfterDb: truePeakAfter, confidence: classification.acousticConfidence,
        details: classification.acousticDetails,
      });
      continue;
    }

    // Exclusive create: a concurrent process can never overwrite a target.
    await fsp.mkdir(path.dirname(finalTo), { recursive: true });
    const handle = await fsp.open(finalTo, 'wx');
    try { await handle.writeFile(written); await handle.sync(); await handle.close(); }
    catch (error) { await handle.close().catch(() => undefined); await fsp.rm(finalTo, { force: true }); throw error; }
    // Verify exact bytes as well as native rate, frames and channel count.
    const rereadBytes = await fsp.readFile(finalTo);
    const reread = decodeWav(rereadBytes);
    if (!rereadBytes.equals(written) || !reread || reread.sampleRate !== wav.sampleRate || reread.channels.length !== wav.channels.length || reread.channels[0].length !== gained[0].length) {
      await fsp.rm(finalTo, { force: true });
      throw new Error('Écrit non vérifié : source conservée.');
    }

    truePeakAfter = calculateTruePeakDb(asAudioBuffer(reread));
    if (!Number.isFinite(truePeakAfter) || truePeakAfter > CEILING_TRUE_PEAK_DB) { await fsp.rm(finalTo, { force: true }); throw new Error('Plafond non vérifié : source conservée.'); }
    // Journal first, delete the source after — the app's own rule.
    const masterRel = `${MASTERS_REL}/${sourceSha.slice(0, 12)}_${fileName}`;
    await safePath(root, path.join(root, masterRel));
    const entry = {
      path: path.dirname(finalTo).slice(root.length).replace(/\\/g, '/'),
      fileName: path.basename(finalTo),
      name: path.basename(finalTo, ".wav"),
      originalName: fileName,
      type: filedType,
      category: loopInfo.category,
      format: 'wav',
      duration: buffer.duration, sampleRate: wav.sampleRate, channels: wav.channels.length, bitDepth: 24,
      key: pitch.keyString, bpm, lufs: measureLufs(asAudioBuffer(reread)),
      machine: { from: path.relative(root, file).replace(/\\/g, "/"), master: masterRel, sourceSha256: sourceSha, outputSha256: writtenSha, loudness: LOUDNESS_METHOD, lufsBefore: metrics.lufs, gainDb: Number(gainDb.toFixed(2)), truePeakDb: truePeakAfter, confidence: classification.acousticConfidence, details: classification.acousticDetails },
    };
    try { await appendDurable(journalPath, entry); }
    catch (error) { await fsp.rm(finalTo, { force: true }); throw error; }
    // A changed source is not the file that was analysed; keep it.
    if (!(await fsp.readFile(file)).equals(original)) throw new Error('Source modifiée pendant le tri : source conservée.');
    try { await moveExclusive(file, path.join(root, masterRel)); }
    catch (error) {
      // Le même original est déjà archivé : on ne retire la copie que si elle est identique.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || hash(await fsp.readFile(path.join(root, masterRel))) !== sourceSha) throw error;
      await fsp.unlink(file);
    }
    duplicates.set(sourceSha, { file: finalTo, sha: writtenSha });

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
  const broken: string[] = [];
  for (let at = 0; at < filedInPlace.length; at += 64) {
    const batch = filedInPlace.slice(at, at + 64);
    const problems = await Promise.all(batch.map((file) => headerProblem(file).catch((error) => String(error?.message ?? error))));
    problems.forEach((problem, i) => { if (problem) broken.push(`${path.relative(root, batch[i])} — ${problem}`); });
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
  console.log(`\ndéjà rangés, non retraités : ${filedInPlace.length} (en-tête contrôlé, ${broken.length} abîmé(s))`);
  for (const line of broken.slice(0, 20)) console.log(`  ✘ ${line}`);
  if (broken.length > 20) console.log(`  … et ${broken.length - 20} autre(s)`);
  if (skipped.length) {
    const reasons = new Map<string, number>();
    for (const r of skipped) {
      const why = r.skipped!.replace(/«[^»]*»/g, '…').replace(/\([^)]*\)|[A-Z]:\\.*?\.wav/g, '').trim();
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
    }
    console.log('\npourquoi :');
    for (const [why, n] of [...reasons].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${String(n).padStart(6)}  ${why}`);
    console.log('\nrefusés :');
    for (const r of skipped.slice(0, 10)) console.log(`  ${r.from} — ${r.skipped}`);
  }
  const toVerify = results.filter((r) => r.skipped?.startsWith('À vérifier'));
  if (toVerify.length) {
    console.log(`\nÀ vérifier (conservés en place, aucun déplacement automatique) : ${toVerify.length}`);
    for (const r of toVerify.slice(0, 12)) console.log(`  ${path.basename(r.from)} — ${r.skipped}`);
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
  console.log(`gain moyen ${APPLY ? 'appliqué' : 'prévu'} : ${meanGain.toFixed(1)} dB (cible ${TARGET_LUFS_ONE_SHOT} LUFS one-shot / ${TARGET_LUFS_LOOP} LUFS boucle)`);
  const shown = results.filter((x) => !x.skipped);
  const LISTED = args.includes('--tout') ? shown.length : 200;
  console.log(`\n${APPLY ? 'rangés' : 'plan exact'} : ${shown.length}${shown.length > LISTED ? ` (les ${LISTED} premiers ; --tout pour la liste entière)` : ''}`);
  for (const r of shown.slice(0, LISTED)) {
    console.log(`  ${path.basename(r.from)}  →  ${r.to ? path.basename(r.to) : '?'}  [${r.type}${r.key ? ' ' + r.key : ''}${r.bpm ? ' ' + r.bpm + ' BPM' : ''}]`);
  }
  if (!APPLY) console.log('\n(essai à blanc : rien n’a été écrit — relancer avec --apply)');
  if (skipped.length || broken.length) process.exitCode = 1;
  };
  await (writes ? withLibraryLock(root, 'Trier la bibliothèque', pass) : pass());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
