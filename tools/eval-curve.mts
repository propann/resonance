import fs from 'node:fs/promises';
import path from 'node:path';
import { calculateAudioMetrics, classifySample } from '../src/services/audioAnalyzer';
import { asAudioBuffer, decodeWav } from './wav-node.mts';

const ROOT = 'C:/Users/azoth/Music/AZOTHWAVE';
const MAP: Record<string, string> = {
  '01_ONE_SHOTS/01_DRUMS/01_KICKS': 'kick',
  '01_ONE_SHOTS/01_DRUMS/02_SNARES': 'snare',
  '01_ONE_SHOTS/01_DRUMS/03_HATS': 'hihat',
  '01_ONE_SHOTS/01_DRUMS/04_CLAPS': 'clap',
  '01_ONE_SHOTS/01_DRUMS/05_CYMBALS': 'cymbal',
  '01_ONE_SHOTS/01_DRUMS/06_PERCS': 'percussion',
  '01_ONE_SHOTS/02_BASS_808': '808',
};
const N = 120;
for (const [dir, truth] of Object.entries(MAP)) {
  const files = (await fs.readdir(path.join(ROOT, dir))).filter((f) => /\.wav$/i.test(f)).slice(0, N);
  let ok = 0; const wrong: string[] = [];
  for (const f of files) {
    try {
      const wav = decodeWav(await fs.readFile(path.join(ROOT, dir, f)));
      if (!wav) continue;
      const buf = asAudioBuffer(wav);
      const m = calculateAudioMetrics(buf);
      const c = classifySample(buf, f, m, 0);
      if (c.type === truth) ok++;
      else wrong.push(`${f} -> ${c.type}`);
    } catch { /* skip */ }
  }
  console.log(`${truth.padEnd(11)} ${String(ok).padStart(3)}/${files.length}  erreurs: ${wrong.slice(0, 4).join(' | ')}`);
}
// les cas connus litigieux
const litigieux = [
  '01_ONE_SHOTS/01_DRUMS/02_SNARES/AZ_Snare_808SD_1A_Orig.wav',
  '01_ONE_SHOTS/01_DRUMS/03_HATS/AZ_Hihat_808HH_Orig.wav',
  '01_ONE_SHOTS/01_DRUMS/04_CLAPS/AZ_Clap_808clap.wav',
];
for (const rel of litigieux) {
  try {
    const wav = decodeWav(await fs.readFile(path.join(ROOT, rel)));
    if (!wav) { console.log(rel, 'non décodable'); continue; }
    const buf = asAudioBuffer(wav);
    const m = calculateAudioMetrics(buf);
    const c = classifySample(buf, path.basename(rel), m, 0);
    console.log(`LITIGIEUX ${path.basename(rel)} -> ${c.type} (${c.acousticDetails})`);
  } catch (e) { console.log(rel, 'ERR', String(e).slice(0, 60)); }
}
