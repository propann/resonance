import { SampleItem, SampleType } from '../types/sample';
import { audioEngine } from './audioEngine';
import { audioBufferToWavBlob } from './audioConverter';
import {
  autoPopulate24Op1Slots,
  buildOp1Composite,
  encodeOp1AiffPatch,
  kitConventionFromSlices,
  OP1_DEFAULT_CATEGORIES,
  OP1_KEY_COLORS,
  OP1_KEY_NAMES,
  type Op1DrumSlice,
} from './op1Composite';

// The slice type and the pad constants live in the pure composite module now
// (the offline pack factory imports them without pulling in Web Audio);
// re-exported here so existing imports keep working.
export { OP1_DEFAULT_CATEGORIES, OP1_KEY_COLORS, OP1_KEY_NAMES };
export type { Op1DrumSlice };
export {
  autoPopulate24Op1Slots,
  encodeOp1AiffPatch,
  kitConventionFromSlices,
  measureAudioBuffer,
} from './op1Composite';

import {
  encodeOp1DrumPatch,
  encodeOp1SamplerPatch,
  drumMarkerToSeconds,
  playmodeFromMagic,
  readOp1PatchMeta,
  reverseFromMagic,
  OP1_MAX_DRUM_SEC,
  OP1_SAMPLE_RATE,
  OP1_VOLUME_UNITY,
  type Op1DrumSliceInput,
} from './hardware/op1og';
import {
  CONVENTION_ROLES,
  CONVENTION_ROLE_LABELS,
  assignConventionPads,
  measureSound,
  planKitPlacement,
  type KitConvention,
  type Op1SoundFamily,
  type PlaceableSound,
  type SoundMeasurement,
} from './op1KitPlacement';
import JSZip from 'jszip';


export interface Op1KitConfig {
  name: string;
  octave?: number;
  slices: Op1DrumSlice[]; // Exactly 24 entries (keys 0 to 23: C1 to B2)
  useMono?: boolean;
  loudnessMatch?: boolean;
  targetLufs?: number;
  trimSilence?: boolean;
}




/**
 * Creates a combined 12.0s audio buffer containing up to 24 sounds sequentially arranged.
 */
/**
 * Creates a combined 12.0s audio buffer containing up to 24 sounds sequentially arranged.
 * The arithmetic lives in the pure {@link buildOp1Composite}; here the composite
 * buffer comes from the app's own AudioContext.
 */
export async function buildOp1DrumBuffer(
  slices: Op1DrumSlice[],
  options?: {
    useMono?: boolean;
    loudnessMatch?: boolean;
    targetLufs?: number;
    maxTotalDurationSec?: number;
  }
): Promise<{
  audioBuffer: AudioBuffer;
  calculatedSlices: Op1DrumSlice[];
}> {
  return buildOp1Composite(slices, {
    useMono: options?.useMono,
    loudnessMatch: options?.loudnessMatch,
    targetLufs: options?.targetLufs,
    maxTotalDurationSec: options?.maxTotalDurationSec,
    createBuffer: (channels, length, sampleRate) =>
      audioEngine.getAudioContext().createBuffer(channels, length, sampleRate),
  });
}


/**
 * Encodes an OG OP-1 sampler patch (.aif). The OG sampler format has NO
 * `root` / `loop_*` / `start` / `end` — pitch is `base_freq`. The legacy
 * `loop*` options are accepted for call-site compatibility but ignored.
 */
export function encodeOp1SynthPatch(
  buffer: AudioBuffer,
  options: {
    name: string;
    rootMidiNote: number; // 60 = C4
    loopEnabled?: boolean;
    loopStartSec?: number;
    loopEndSec?: number;
  }
): Blob {
  return encodeOp1SamplerPatch(buffer, {
    name: options.name,
    rootMidiNote: options.rootMidiNote,
  });
}

/**
 * Parses an OP-1 Drum Kit AIFF patch (.aif) and extracts embedded 24-pad APPL JSON timestamps & metadata
 */
export async function parseOp1AiffPatch(
  data: ArrayBuffer | Blob | File
): Promise<{
  name: string;
  slices: Op1DrumSlice[];
  audioBuffer: AudioBuffer;
  rawJson?: any;
}> {
  let arrayBuffer: ArrayBuffer;
  if (data instanceof Blob || (typeof File !== 'undefined' && data instanceof File)) {
    arrayBuffer = await data.arrayBuffer();
  } else {
    arrayBuffer = data;
  }

  // 1. Decode Audio Buffer via Web Audio
  const audioBuffer = await audioEngine.getAudioContext().decodeAudioData(arrayBuffer.slice(0));

  // 2. Le format vit dans la couche materielle : un seul lecteur, une seule regle.
  const meta = readOp1PatchMeta(arrayBuffer);
  const op1Json: any = meta.json;

  const duration = audioBuffer.duration;
  const slices: Op1DrumSlice[] = [];

  if (op1Json && Array.isArray(op1Json.start) && Array.isArray(op1Json.end)) {
    const totalSlots = Math.min(24, op1Json.start.length);
    for (let i = 0; i < totalSlots; i++) {
      // Markers live on the fixed 12 s timeline, not the real buffer.
      const startSec = Math.max(0, Math.min(duration, drumMarkerToSeconds(op1Json.start[i] || 0)));
      const endSec = Math.max(startSec + 0.01, Math.min(duration, drumMarkerToSeconds(op1Json.end[i] || 0)));

      const rawReverse = op1Json.reverse ? op1Json.reverse[i] : undefined;
      const rawPlaymode = op1Json.playmode ? op1Json.playmode[i] : undefined;

      const def = OP1_DEFAULT_CATEGORIES[i] || { suggestedType: 'other', label: `Pad ${i + 1}` };
      slices.push({
        id: `op1-parsed-pad-${i}`,
        name: `${op1Json.name || 'OP-1 Patch'} - ${OP1_KEY_NAMES[i]} (${def.label})`,
        type: def.suggestedType,
        startSec,
        endSec,
        pitch: op1Json.pitch ? op1Json.pitch[i] : 0,
        // les valeurs magiques (19968, 20480…) se traduisent dans la couche materielle
        reverse: reverseFromMagic(rawReverse),
        playmode: playmodeFromMagic(rawPlaymode) === 'loop' ? 1 : 0,
        volume: op1Json.volume ? op1Json.volume[i] : OP1_VOLUME_UNITY,
        color: OP1_KEY_COLORS[i],
      });
    }
  } else {
    // Fallback: 24 even slices across duration
    for (let i = 0; i < 24; i++) {
      const startSec = (i * duration) / 24;
      const endSec = ((i + 1) * duration) / 24;
      const def = OP1_DEFAULT_CATEGORIES[i] || { suggestedType: 'other', label: `Pad ${i + 1}` };
      slices.push({
        id: `op1-fallback-pad-${i}`,
        name: `${OP1_KEY_NAMES[i]} - ${def.label}`,
        type: def.suggestedType,
        startSec,
        endSec,
        pitch: 0,
        reverse: false,
        playmode: 0,
        volume: OP1_VOLUME_UNITY,
        color: OP1_KEY_COLORS[i],
      });
    }
  }

  return {
    name: op1Json?.name || 'OP-1 Drum Patch',
    slices,
    audioBuffer,
    rawJson: op1Json,
  };
}

/**
 * Extracts slice regions from an AudioBuffer into individual WAV blobs.
 */
export async function extractSlicesToWavBlobs(
  buffer: AudioBuffer,
  slices: Array<{ startSec: number; endSec: number; label?: string; index?: number }>,
  baseName: string = 'Sample'
): Promise<Array<{ fileName: string; blob: Blob; audioBuffer: AudioBuffer; duration: number }>> {
  const sampleRate = buffer.sampleRate;
  const numChannels = buffer.numberOfChannels;
  const ctx = audioEngine.getAudioContext();
  const results: Array<{ fileName: string; blob: Blob; audioBuffer: AudioBuffer; duration: number }> = [];

  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const startSample = Math.max(0, Math.floor(s.startSec * sampleRate));
    const endSample = Math.min(buffer.length, Math.floor(s.endSec * sampleRate));
    const sliceLen = Math.max(1, endSample - startSample);

    const sliceBuf = ctx.createBuffer(numChannels, sliceLen, sampleRate);
    for (let c = 0; c < numChannels; c++) {
      const srcData = buffer.getChannelData(c);
      const dstData = sliceBuf.getChannelData(c);
      for (let j = 0; j < sliceLen; j++) {
        dstData[j] = srcData[startSample + j] || 0;
      }
    }

    const wavBlob = audioBufferToWavBlob(sliceBuf);
    const padNum = String(s.index || i + 1).padStart(2, '0');
    const cleanLabel = (s.label || `Slice_${padNum}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${baseName}_P${padNum}_${cleanLabel}.wav`;

    results.push({
      fileName,
      blob: wavBlob,
      audioBuffer: sliceBuf,
      duration: sliceBuf.duration,
    });
  }

  return results;
}






/**
 * Batch Generates OP-1 Drum Kit Packs from a large directory of samples.
 */
export async function batchGenerateOp1Kits(
  samples: SampleItem[],
  options: {
    packName: string;
    kitsCount?: number;
    loudnessMatch?: boolean;
    useMono?: boolean;
  },
  onProgress?: (progress: number, currentKit: string) => void
): Promise<Blob> {
  const zip = new JSZip();
  const folder = zip.folder('OP-1_Drum_Kits') || zip;

  const kitCount = options.kitsCount || Math.max(1, Math.ceil(samples.length / 24));
  const samplesPerKit = 24;

  const manifest: Array<{
    kitNumber: number;
    fileName: string;
    sounds: string[];
    convention?: KitConvention;
  }> = [];

  for (let k = 0; k < kitCount; k++) {
    const kitSliceSamples = samples.slice(k * samplesPerKit, (k + 1) * samplesPerKit);
    if (kitSliceSamples.length === 0 && k > 0) break;

    const kitName = `${options.packName}_Kit_${String(k + 1).padStart(2, '0')}`;
    const slots = autoPopulate24Op1Slots(kitSliceSamples.length > 0 ? kitSliceSamples : samples);

    if (onProgress) {
      onProgress(Math.round(((k + 0.5) / kitCount) * 100), kitName);
    }

    const { audioBuffer, calculatedSlices } = await buildOp1DrumBuffer(slots, {
      useMono: options.useMono,
      loudnessMatch: options.loudnessMatch ?? true,
      maxTotalDurationSec: OP1_MAX_DRUM_SEC,
    });

    const aiffBlob = encodeOp1AiffPatch(audioBuffer, calculatedSlices, kitName);
    folder.file(`${kitName}.aif`, aiffBlob);

    // The kit's table for the sequencer, read off the layout as it ships.
    const convention = kitConventionFromSlices(audioBuffer, calculatedSlices);

    manifest.push({
      kitNumber: k + 1,
      fileName: `${kitName}.aif`,
      sounds: calculatedSlices.map((s, idx) => `${OP1_KEY_NAMES[idx]}: ${s.name} (${s.type})`),
      convention,
    });

    if (onProgress) {
      onProgress(Math.round(((k + 1) / kitCount) * 100), kitName);
    }
  }

  // Add OP-1 USB Readme and mapping manifest
  const readmeContent = `# Resonance Studio - Teenage Engineering OP-1 Drum Kit Pack
Généré le: ${new Date().toLocaleString()}
Kits inclus: ${manifest.length} patchs (.aif 16-bit / 44.1kHz avec balises temporelles APPL)

## Instructions d'installation sur Teenage Engineering OP-1 :
1. Connectez votre OP-1 via câble USB à votre ordinateur.
2. Démarrez l'OP-1 en mode 'COM' (Shift + COM) et appuyez sur '3' (Disk Mode).
3. Ouvrez le disque 'OP-1' apparu sur votre machine.
4. Glissez les fichiers .aif du dossier dans :
   -> /drum/user/
5. Éjectez proprement le disque OP-1.
6. Sur l'OP-1, appuyez sur 'DRUM', choisissez 'user' et vos kits sont immédiatement jouables sur les 24 touches du clavier physique !

## Détail des 24 touches par Kit :
${manifest
  .map(
    (m) => `### ${m.fileName}
${m.sounds.map((s) => `- ${s}`).join('\n')}
`
  )
  .join('\n')}
`;

  folder.file('README_OP1_INSTALLATION.txt', readmeContent);
  folder.file('op1_drum_manifest.json', JSON.stringify(manifest, null, 2));

  // The strike convention of every kit in the pack, in the shape the firmware
  // workshop publishes (`data/convention-pads.json` of Az-OP-1-firmware-):
  // one sequencer line, one pad, per kit, with the measurement that chose it.
  const conventionTable = {
    does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
    source:
      'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads de chaque kit',
    rows: [...CONVENTION_ROLES],
    labels: CONVENTION_ROLE_LABELS,
    kits: manifest
      .filter((entry) => entry.convention)
      .map((entry) => ({
        name: entry.fileName.replace(/\.aif$/, ''),
        file: entry.fileName,
        rows: entry.convention!.rows,
        evidence: entry.convention!.evidence,
        notes: entry.convention!.notes,
      })),
  };
  folder.file('convention-pads.json', JSON.stringify(conventionTable, null, 2));

  return await zip.generateAsync({ type: 'blob' });
}
