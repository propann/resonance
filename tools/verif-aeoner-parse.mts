/* Vérifie que le parseur lit les vrais patches aeoner (25 fichiers). */
import { readFileSync } from 'node:fs';
import { readOp1SynthPatchInfo, decodeSynthPatchAudio } from '../src/services/op1SynthPatch.ts';

const dir = 'C:/Users/azoth/Music/AZOTHWAVE/03_HARDWARE/OP-1_SYNTH_PATCHES/aeoner';
const files = (await import('node:fs')).readdirSync(dir).filter((f) => /\.aif$/i.test(f));
let ok = 0;
for (const f of files) {
  const bytes = new Uint8Array(readFileSync(`${dir}/${f}`));
  const info = readOp1SynthPatchInfo(bytes);
  const audio = decodeSynthPatchAudio(bytes);
  if (!info || !audio) { console.log('ECHEC', f); continue; }
  ok++;
  if (ok === 1) {
    console.log(`${f}: nom="${info.meta.name}" base=${info.meta.base_freq} fx=${info.meta.fx_type} knobs=${info.meta.knobs.slice(0, 3)}…`);
    console.log(`  audio: ${audio.frames} frames @ ${audio.sampleRate} Hz, L[100000]=${audio.left[100000].toFixed(4)}`);
  }
}
console.log(`${ok}/${files.length} patches aeoner lus (meta + audio)`);
