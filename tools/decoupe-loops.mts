/**
 * DÉCOUPE INTELLIGENTE DES LOOPS — découpe les boucles batterie en one-shots
 * pour l'OP-1 (mémoire limitée : un kit = 12 s, les pads aiment les one-shots).
 *
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique"              # dry-run (rapport)
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --apply      # écrit les slices
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --apply --limit 500
 *   npx tsx tools/decoupe-loops.mts "C:\\MaMusique" --from 02_LOOPS/01_DRUM_LOOPS
 *
 * Même plan de candidats que le Studio, sans grille BPM; 24 régions maximum,
 * 30 s par source. Dérivés WAV float32 et manifeste, aucun tri automatique.
 * Idempotent : un dossier de slices déjà rempli n'est pas régénéré.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { asAudioBuffer, decodeWav } from './wav-node.mts';
import {
  planOneShots,
  validatedFrameRegions,
  ONE_SHOT_PLAN_VERSION,
} from '../src/services/oneShotPlan';
import { audioBufferToWavBlob } from '../src/services/audioConverter';
import { withLibraryLock } from './library-safety.mts';
import { cutSourceName } from './ranger-decoupes.mts';
const hash = (bytes: Buffer | ArrayBuffer) =>
  createHash('sha256')
    .update(Buffer.from(bytes as ArrayBuffer))
    .digest('hex');
async function safe(root: string, target: string) {
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel))
    throw new Error('Chemin hors bibliothèque.');
  let current = root;
  for (const p of rel.split(path.sep).filter(Boolean)) {
    current = path.join(current, p);
    try {
      if ((await fsp.lstat(current)).isSymbolicLink()) throw new Error('Lien symbolique refusé');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }
}
async function walk(dir: string): Promise<string[]> {
  const result: string[] = [];
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (
      entry.isDirectory() &&
      !['LOOP_SLICES', '03_HARDWARE', '_MANIFEST', '90_ARCHIVES_ET_INFOS'].includes(entry.name)
    )
      result.push(...(await walk(p)));
    else if (entry.isFile() && /\.wav$/i.test(entry.name)) result.push(p);
  }
  return result.sort();
}
async function main() {
  const args = process.argv.slice(2);
  if (!args[0] || args[0].startsWith('-'))
    throw new Error('Usage: decoupe-loops.mts <bibliothèque> [--from dossier relatif] [--apply]');
  const root = await fsp.realpath(path.resolve(args[0]));
  if (root === path.parse(root).root) throw new Error('Racine système refusée');
  const value = (flag: string, fallback: string) =>
    args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? '') : fallback;
  const from = value('--from', '02_LOOPS/01_DRUM_LOOPS');
  if (!from || path.isAbsolute(from)) throw new Error('--from doit être relatif');
  const dir = path.resolve(root, from);
  await safe(root, dir);
  if (
    dir === root ||
    path
      .relative(root, dir)
      .split(path.sep)
      .some((p) =>
        [
          '03_HARDWARE',
          '_MANIFEST',
          'LOOP_SLICES',
          '90_ARCHIVES_ET_INFOS',
          '90_Doublons_A_Verifier',
        ].includes(p)
      )
  )
    throw new Error('Dossier source protégé');
  const limit = Number(value('--limit', 'Infinity')),
    skip = Number(value('--skip', '0'));
  if (!(limit > 0) || !Number.isSafeInteger(skip) || skip < 0) throw new Error('Limite invalide');
  const apply = args.includes('--apply'),
    out = path.join(root, '00_RECEPTION', 'LOOP_SLICES');
  await safe(root, out);
  const pass = async () => {
  const files = (await walk(dir)).slice(skip, skip + limit);
  let accepted = 0,
    count = 0,
    review = 0;
  for (const file of files) {
    await safe(root, file);
    const original = await fsp.readFile(file);
    const wav = decodeWav(original);
    if (!wav) {
      console.log(`À vérifier : ${path.basename(file)} WAV invalide`);
      review++;
      continue;
    }
    const pcm = asAudioBuffer(wav);
    if (pcm.duration > 30) {
      console.log(`À vérifier : ${path.basename(file)} >30 s (limite CLI)`);
      review++;
      continue;
    }
    const plan = planOneShots(pcm, { maxSlices: 24 });
    if (!plan.regions.length) {
      console.log(`À vérifier : ${path.basename(file)} : ${plan.warnings.join('; ')}`);
      review++;
      continue;
    }
    const regions = validatedFrameRegions(pcm, plan.regions);
    const sourceSha = hash(original);
    const name =
      path
        .basename(file, path.extname(file))
        .replace(/[^A-Za-z0-9_-]/g, '_')
        .slice(0, 70) || 'source';
    // Chaque coup garde le nom de sa boucle : sans lui, plus moyen de savoir d'où il vient.
    const cutName = cutSourceName(path.basename(file));
    const dest = path.join(out, `loop_${name}_${sourceSha.slice(0, 12)}`);
    await safe(root, dest);
    const outputs = [];
    for (const [i, { start, end }] of regions.entries()) {
      const blob = audioBufferToWavBlob(pcm, {
        bitDepth: 32,
        preservePcm: true,
        startSec: start / pcm.sampleRate,
        endSec: end / pcm.sampleRate,
      });
      const bytes = Buffer.from(await blob.arrayBuffer());
      outputs.push({
        fileName: `${cutName}_Coupe${String(i + 1).padStart(2, '0')}.wav`,
        startFrame: start,
        endFrameExclusive: end,
        frames: end - start,
        sha256: hash(bytes),
        bytes,
      });
    }
    if (apply) {
      // Exclusive directory, never overwrite a prior export. A failure leaves
      // explicit partial evidence and the source unchanged for manual review.
      await fsp.mkdir(out, { recursive: true });
      if (fs.existsSync(dest)) {
        console.log(`Déjà présent, non réécrit : ${path.basename(dest)}`);
        review++;
        continue;
      }
      await fsp.mkdir(dest);
      for (const output of outputs) {
        const target = path.join(dest, output.fileName);
        await fsp.writeFile(target, output.bytes, { flag: 'wx' });
        if (hash(await fsp.readFile(target)) !== output.sha256)
          throw new Error('Relecture différente');
      }
      await fsp.writeFile(
        path.join(dest, 'MANIFEST.json'),
        JSON.stringify(
          {
            version: 1,
            algorithm: ONE_SHOT_PLAN_VERSION,
            source: {
              path: path.relative(root, file).split(path.sep).join('/'),
              sha256: sourceSha,
              rate: pcm.sampleRate,
              frames: pcm.length,
              channels: pcm.numberOfChannels,
            },
            settings: plan.settings,
            warnings: plan.warnings,
            outputs: outputs.map(({fileName,startFrame,endFrameExclusive,frames,sha256})=>({fileName,startFrame,endFrameExclusive,frames,sha256})),
            encoding: 'WAV float32 sans DSP',
          },
          null,
          2
        ),
        { flag: 'wx' }
      );
      if (hash(await fsp.readFile(file)) !== sourceSha)
        throw new Error('Source modifiée pendant la copie');
    }
    accepted++;
    count += outputs.length;
    console.log(
      `${path.basename(file)} : ${outputs.length} candidats${plan.warnings.length ? ' · ' + plan.warnings.join('; ') : ''}`
    );
  }
  console.log(
    `${apply ? 'Copies dérivées' : 'DRY-RUN'} : ${accepted} sources, ${count} candidats, ${review} à vérifier. Aucun master modifié.`
  );
  };
  await (apply ? withLibraryLock(root, 'Découper les boucles', pass) : pass());
}
await main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
