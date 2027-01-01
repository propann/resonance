/* Calibration des fixtures synthétiques de qualification : chaque son de
 * greenSounds() doit classer dans PAD_SUGGESTED_FAMILY[pad-1]. Ce script est
 * la preuve de calibrage — à relancer si une recette change. */
import { encodeWav24, decodeWav, downmixMono } from './wav-node.mts';
import { measureSound, classifySound, PAD_SUGGESTED_FAMILY } from '../src/services/op1KitPlacement';
import { greenSounds, FIXTURE_RATE } from './kit-quali-fixtures.mts';

const sounds = greenSounds();
let ok = 0;
for (let i = 0; i < sounds.length; i++) {
  const want = PAD_SUGGESTED_FAMILY[i];
  const wav = decodeWav(encodeWav24([sounds[i]], FIXTURE_RATE));
  if (!wav) {
    console.log(`✘ pad ${i + 1} : INDÉCODABLE`);
    continue;
  }
  const m = measureSound(downmixMono(wav), wav.sampleRate);
  const fam = classifySound(m);
  const good = fam === want;
  if (good) ok++;
  console.log(
    `${good ? '✓' : '✘'} pad ${String(i + 1).padStart(2)} : ${fam}${good ? '' : ` (attendu ${want})`} — dominant=${Math.round(m.dominant)}Hz high=${m.high.toFixed(2)} ms=${m.ms}`
  );
}
console.log(`${ok}/24 calibrés`);
process.exit(ok === 24 ? 0 : 1);
