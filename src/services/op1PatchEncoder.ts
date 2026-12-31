import { SampleItem, SampleType } from '../types/sample';
import { audioEngine } from './audioEngine';
import { audioBufferToWavBlob } from './audioConverter';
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

export interface Op1DrumSlice {
  id: string;
  name: string;
  type: SampleType;
  startSec: number;
  endSec: number;
  pitch: number; // -24 to +24 semitones (0 = normal)
  reverse: boolean;
  playmode: 0 | 1; // 0 = one-shot (trigger), 1 = loop/gate
  volume: number; // 0 to 8192 (8192 = 0dB unity gain)
  sampleItem?: SampleItem;
  audioBuffer?: AudioBuffer;
  color?: string;
}

export interface Op1KitConfig {
  name: string;
  octave?: number;
  slices: Op1DrumSlice[]; // Exactly 24 entries (keys 0 to 23: C1 to B2)
  useMono?: boolean;
  loudnessMatch?: boolean;
  targetLufs?: number;
  trimSilence?: boolean;
}

export const OP1_KEY_NAMES = [
  'C1', 'C#1', 'D1', 'D#1', 'E1', 'F1',
  'F#1', 'G1', 'G#1', 'A1', 'A#1', 'B1',
  'C2', 'C#2', 'D2', 'D#2', 'E2', 'F2',
  'F#2', 'G2', 'G#2', 'A2', 'A#2', 'B2',
];

export const OP1_KEY_COLORS = [
  '#EF4444', '#F87171', '#F97316', '#FB923C', '#F59E0B', '#10B981',
  '#34D399', '#06B6D4', '#22D3EE', '#00F0FF', '#3B82F6', '#60A5FA',
  '#6366F1', '#818CF8', '#8B5CF6', '#A78BFA', '#EC4899', '#F472B6',
  '#10B981', '#14B8A6', '#F59E0B', '#EF4444', '#8B5CF6', '#00F0FF',
];

export const OP1_DEFAULT_CATEGORIES: { padIndex: number; suggestedType: SampleType; label: string }[] = [
  { padIndex: 0, suggestedType: 'kick', label: 'Kick 1' },
  { padIndex: 1, suggestedType: 'kick', label: 'Kick 2' },
  { padIndex: 2, suggestedType: 'kick', label: 'Kick 3' },
  { padIndex: 3, suggestedType: 'snare', label: 'Snare 1' },
  { padIndex: 4, suggestedType: 'snare', label: 'Snare 2' },
  { padIndex: 5, suggestedType: 'clap', label: 'Clap 1' },
  { padIndex: 6, suggestedType: 'clap', label: 'Clap 2' },
  { padIndex: 7, suggestedType: 'hihat', label: 'Hi-Hat Closed 1' },
  { padIndex: 8, suggestedType: 'hihat', label: 'Hi-Hat Closed 2' },
  { padIndex: 9, suggestedType: 'hihat', label: 'Hi-Hat Open 1' },
  { padIndex: 10, suggestedType: 'cymbal', label: 'Crash / Cymbal' },
  { padIndex: 11, suggestedType: 'percussion', label: 'Perc 1' },
  { padIndex: 12, suggestedType: 'percussion', label: 'Perc 2' },
  { padIndex: 13, suggestedType: 'percussion', label: 'Perc 3' },
  { padIndex: 14, suggestedType: '808', label: '808 Sub' },
  { padIndex: 15, suggestedType: 'bass', label: 'Bass Hit' },
  { padIndex: 16, suggestedType: 'pad', label: 'Chord Stab 1' },
  { padIndex: 17, suggestedType: 'pad', label: 'Chord Stab 2' },
  { padIndex: 18, suggestedType: 'lead', label: 'Synth Lead 1' },
  { padIndex: 19, suggestedType: 'vocal', label: 'Vocal Chant 1' },
  { padIndex: 20, suggestedType: 'vocal', label: 'Vocal Chop 2' },
  { padIndex: 21, suggestedType: 'fx', label: 'FX Rise / Zap' },
  { padIndex: 22, suggestedType: 'fx', label: 'FX Noise' },
  { padIndex: 23, suggestedType: 'loop', label: 'Break / Mini Loop' },
];

/**
 * Creates a combined 12.0s audio buffer containing up to 24 sounds sequentially arranged.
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
  const sampleRate = OP1_SAMPLE_RATE;
  const maxSec = options?.maxTotalDurationSec ?? OP1_MAX_DRUM_SEC;
  const numChannels = options?.useMono ? 1 : 2;

  // Filter out active slices
  const activeSlices = slices.filter((s) => s.audioBuffer || (s.sampleItem && s.sampleItem.audioBuffer));

  // Determine duration per slice so total fits within maxSec
  let currentOffsetSec = 0;
  const calculatedSlices: Op1DrumSlice[] = [];

  // Calculate total raw duration
  let totalRawDuration = 0;
  for (const s of slices) {
    const buf = s.audioBuffer || s.sampleItem?.audioBuffer;
    if (buf) {
      totalRawDuration += Math.min(buf.duration, 2.5);
    } else {
      totalRawDuration += 0.2; // placeholder silence
    }
  }

  // If raw duration exceeds 12s, scale or compact slices
  const scale = totalRawDuration > maxSec ? maxSec / totalRawDuration : 1.0;

  for (let i = 0; i < 24; i++) {
    const s = slices[i] || {
      id: `pad-${i}`,
      name: OP1_DEFAULT_CATEGORIES[i].label,
      type: OP1_DEFAULT_CATEGORIES[i].suggestedType,
      startSec: 0,
      endSec: 0,
      pitch: 0,
      reverse: false,
      playmode: 0,
      volume: OP1_VOLUME_UNITY,
    };

    const buf = s.audioBuffer || s.sampleItem?.audioBuffer;
    let sliceDuration = 0.2; // default short pad

    if (buf) {
      const naturalDur = Math.min(buf.duration, 3.0);
      sliceDuration = Math.max(0.1, naturalDur * scale);
    }

    // Ensure we don't exceed maxSec
    if (currentOffsetSec + sliceDuration > maxSec) {
      sliceDuration = Math.max(0.05, maxSec - currentOffsetSec);
    }

    const startSec = currentOffsetSec;
    const endSec = Math.min(maxSec, currentOffsetSec + sliceDuration);
    currentOffsetSec = endSec;

    calculatedSlices.push({
      ...s,
      startSec,
      endSec,
    });
  }

  // Create composite AudioBuffer (12.0s max at 44.1kHz)
  const totalLength = Math.min(Math.ceil(maxSec * sampleRate), Math.max(sampleRate, Math.ceil(currentOffsetSec * sampleRate)));
  const ctx = audioEngine.getAudioContext();
  const compositeBuffer = ctx.createBuffer(numChannels, totalLength, sampleRate);

  const leftOut = compositeBuffer.getChannelData(0);
  const rightOut = numChannels > 1 ? compositeBuffer.getChannelData(1) : leftOut;

  // Stitch each slice into the composite buffer
  for (let i = 0; i < 24; i++) {
    const s = calculatedSlices[i];
    const srcBuf = s.audioBuffer || s.sampleItem?.audioBuffer;
    if (!srcBuf) continue;

    const startSample = Math.floor(s.startSec * sampleRate);
    const endSample = Math.min(totalLength, Math.floor(s.endSec * sampleRate));
    const sliceLen = endSample - startSample;
    if (sliceLen <= 0) continue;

    // Resample / scale source data into slice window
    const srcLeft = srcBuf.getChannelData(0);
    const srcRight = srcBuf.numberOfChannels > 1 ? srcBuf.getChannelData(1) : srcLeft;
    const srcLen = srcBuf.length;

    // Calculate slice gain (volume + optional loudness matching)
    let gain = (s.volume || OP1_VOLUME_UNITY) / OP1_VOLUME_UNITY;
    if (options?.loudnessMatch && s.sampleItem?.loudnessGainDb !== undefined) {
      gain *= Math.pow(10, s.sampleItem.loudnessGainDb / 20);
    }

    // Micro-fade length (5ms) to prevent clicks at slice boundaries
    const fadeLen = Math.min(Math.floor(sampleRate * 0.005), Math.floor(sliceLen / 8));

    for (let smp = 0; smp < sliceLen; smp++) {
      // Linear interpolation from source buffer
      const srcIdxFloat = (smp / sliceLen) * srcLen;
      const idx0 = Math.floor(srcIdxFloat);
      const idx1 = Math.min(srcLen - 1, idx0 + 1);
      const frac = srcIdxFloat - idx0;

      let lVal = (srcLeft[idx0] * (1 - frac) + srcLeft[idx1] * frac) * gain;
      let rVal = (srcRight[idx0] * (1 - frac) + srcRight[idx1] * frac) * gain;

      // Apply boundary micro-fades
      if (smp < fadeLen) {
        const fade = smp / fadeLen;
        lVal *= fade;
        rVal *= fade;
      } else if (smp > sliceLen - fadeLen) {
        const fade = (sliceLen - smp) / fadeLen;
        lVal *= fade;
        rVal *= fade;
      }

      const destIdx = startSample + smp;
      if (destIdx < totalLength) {
        leftOut[destIdx] = Math.max(-1.0, Math.min(1.0, lVal));
        if (numChannels > 1) {
          rightOut[destIdx] = Math.max(-1.0, Math.min(1.0, rVal));
        }
      }
    }
  }

  return {
    audioBuffer: compositeBuffer,
    calculatedSlices,
  };
}

/**
 * Encodes an AudioBuffer + 24 slices into an OG Teenage Engineering OP-1 AIFF
 * drum patch (.aif) — mono 16-bit 44.1 kHz, APPL 'op-1' JSON before SSND, markers
 * on the fixed 12 s timeline. Delegates to {@link encodeOp1DrumPatch}.
 */
export function encodeOp1AiffPatch(
  buffer: AudioBuffer,
  slices: Op1DrumSlice[],
  kitName: string = 'Resonance Drum Kit'
): Blob {
  const inputs: Op1DrumSliceInput[] = [];
  for (let i = 0; i < 24; i++) {
    const s = slices[i];
    inputs.push({
      startSec: s ? s.startSec : (i * buffer.duration) / 24,
      endSec: s ? s.endSec : ((i + 1) * buffer.duration) / 24,
      pitch: s?.pitch ?? 0,
      reverse: !!s?.reverse,
      playmode: s?.playmode === 1 ? 'loop' : 'oneshot',
      volume: s?.volume ?? OP1_VOLUME_UNITY,
    });
  }
  return encodeOp1DrumPatch(buffer, inputs, kitName);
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

/** Tag of a sample with no decoded buffer yet — its best guess of a family. */
function familyFromType(type: SampleType): Op1SoundFamily {
  switch (type) {
    case 'kick':
    case '808':
    case 'bass':
      return 'grave';
    case 'snare':
    case 'clap':
      return 'médium bruité';
    case 'hihat':
    case 'cymbal':
      return 'aigu court';
    case 'percussion':
      return 'perc';
    default:
      return 'perc';
  }
}

/** How many sounds the auto-placement will measure before stopping. */
const MAX_MEASURED = 512;

/** The buffer behind a slice or sample, if it was ever decoded. */
function bufferOf(entry: { audioBuffer?: AudioBuffer }): AudioBuffer | undefined {
  return entry.audioBuffer;
}

/** Measure one decoded buffer the way the firmware workshop measures a slice. */
export function measureAudioBuffer(buffer: AudioBuffer): SoundMeasurement {
  return measureSound(buffer.getChannelData(0), buffer.sampleRate);
}

/**
 * The convention table of a finished kit: one sequencer line, one pad, read
 * off the composite as it ships. The workshop measures the audio between the
 * markers in the file — the stitcher compresses sounds to fit the twelve
 * seconds, and compression moves durations and pitch, so a table computed
 * from the source buffers would describe a kit that no longer exists. This
 * reads the same thing the reference reads: the slice of the composite
 * between `startSec` and `endSec`, per pad.
 */
export function kitConventionFromSlices(composite: AudioBuffer, slices: Op1DrumSlice[]): KitConvention {
  const rate = composite.sampleRate;
  const mono = composite.getChannelData(0);
  const candidates: { pad: number; measurement: SoundMeasurement }[] = [];
  for (let index = 0; index < slices.length && index < 24; index++) {
    const slice = slices[index];
    const start = Math.max(0, Math.min(composite.length, Math.floor(slice.startSec * rate)));
    const end = Math.max(start, Math.min(composite.length, Math.ceil(slice.endSec * rate)));
    if (end <= start) continue;
    candidates.push({ pad: index + 1, measurement: measureSound(mono.subarray(start, end), rate) });
  }
  return assignConventionPads(candidates);
}

/**
 * Automatically sorts an arbitrary pool of samples into 24 OP-1 drum slots.
 *
 * The placement is measured, not guessed from file names: every sound with a
 * decoded buffer is measured (dominant frequency, duration, noise share) and
 * the six convention roles — kick, snare, closed hat, open hat, clap, tom —
 * land on their documented pads, chosen the way the firmware workshop's
 * study of real kits does it. Sounds without a decoded buffer keep their type
 * tag as a family guess and flow after the measured ones. Use
 * {@link kitConventionFromSlices} on the result to get the kit's table.
 */
export function autoPopulate24Op1Slots(samples: SampleItem[]): Op1DrumSlice[] {
  let measured = 0;
  const placeable: PlaceableSound[] = samples.map((sample) => {
    const buffer = bufferOf(sample);
    if (buffer && measured < MAX_MEASURED) {
      measured++;
      return { id: sample.id, measurement: measureAudioBuffer(buffer) };
    }
    return { id: sample.id, fallbackFamily: familyFromType(sample.type) };
  });

  const { pads } = planKitPlacement(placeable);
  const byId = new Map(samples.map((sample) => [sample.id, sample]));

  return pads.map((soundId, index) => {
    const def = OP1_DEFAULT_CATEGORIES[index];
    const item = soundId ? byId.get(soundId) : undefined;
    return {
      id: `op1-pad-${index}`,
      name: item ? item.name : def.label,
      type: item ? item.type : def.suggestedType,
      startSec: 0,
      endSec: 0,
      pitch: 0,
      reverse: false,
      playmode: def.suggestedType === 'loop' ? 1 : 0,
      volume: OP1_VOLUME_UNITY,
      sampleItem: item,
      audioBuffer: item?.audioBuffer,
      color: OP1_KEY_COLORS[index],
    };
  });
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
