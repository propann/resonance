/**
 * Bornes de découpe pour les propositions de l'IA (N97), sans rien écrire.
 * Même plan que le Studio et `decoupe-loops.mts` : aucune borne n'est inventée.
 *
 *   echo '[{"file":"a.wav","sha256":"…"}]' | npx tsx tools/regions-decoupe.mts <dossier>
 */
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { asAudioBuffer, decodeWav } from './wav-node.mts';
import { planOneShots, validatedFrameRegions, ONE_SHOT_PLAN_VERSION } from '../src/services/oneShotPlan';

const root = await fsp.realpath(path.resolve(process.argv[2] ?? ''));
let input = '';
for await (const chunk of process.stdin) input += chunk;

const results = [];
for (const { file, sha256 } of JSON.parse(input) as { file: string; sha256: string }[]) {
  const refuse = (reason: string) => results.push({ file, sha256, status: 'a-verifier', reason });
  try {
    const target = await fsp.realpath(path.resolve(root, file));
    if (!target.startsWith(root + path.sep)) { refuse('fichier hors du dossier'); continue; }
    const bytes = await fsp.readFile(target);
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) { refuse('fichier modifié depuis l’analyse'); continue; }
    const wav = decodeWav(bytes);
    if (!wav) { refuse('WAV illisible'); continue; }
    const pcm = asAudioBuffer(wav);
    if (pcm.duration > 30) { refuse('plus de 30 s'); continue; }
    const plan = planOneShots(pcm, { maxSlices: 24 });
    if (!plan.regions.length) { refuse(plan.warnings.join(' ; ') || 'aucune attaque nette'); continue; }
    results.push({
      file, sha256, status: 'proposed', algorithm: ONE_SHOT_PLAN_VERSION, rate: pcm.sampleRate, frames: pcm.length,
      regions: validatedFrameRegions(pcm, plan.regions).map(({ start, end }) => ({ startFrame: start, endFrameExclusive: end })),
      warnings: plan.warnings,
    });
  } catch (e) {
    refuse(e instanceof Error ? e.message : String(e));
  }
}
console.log(JSON.stringify(results));
