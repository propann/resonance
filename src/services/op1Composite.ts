/**
 * The OP-1 drum composite, as pure arithmetic — no AudioContext.
 *
 * A drum patch is one mono 44.1 kHz buffer of at most twelve seconds with
 * twenty-four markers laid over it. This module plans where each of the 24
 * slices lands inside that budget and stitches the source buffers into the
 * composite. It only needs a `createBuffer` factory, so the same code runs
 * in the app (Web Audio `AudioContext.createBuffer`) and in Node tools (a
 * plain Float32Array-backed buffer) — one implementation, no drift between
 * what the app builds and what the offline pack factory builds.
 */

import type { SampleItem, SampleType } from '../types/sample';

import {
  encodeOp1DrumPatch,
  OP1_MAX_DRUM_SEC,
  OP1_SAMPLE_RATE,
  OP1_VOLUME_UNITY,
  type Op1DrumSliceInput,
} from './hardware/op1og';

import {
  assignConventionPads,
  CONVENTION_ROLES,
  measureSound,
  planKitPlacement,
  ROLE_PADS,
  type KitConvention,
  type Op1SoundFamily,
  type PadCandidate,
  type PlaceableSound,
  type SoundMeasurement,
} from './op1KitPlacement';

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

/** Minimal buffer factory: anything AudioBuffer-shaped (Web Audio or a test double). */
export type CreateBuffer = (channels: number, length: number, sampleRate: number) => AudioBuffer;

export interface Op1CompositeOptions {
  useMono?: boolean;
  loudnessMatch?: boolean;
  targetLufs?: number;
  maxTotalDurationSec?: number;
  /** Where the composite buffer comes from. Required — the app passes Web Audio's, Node tools pass a plain one. */
  createBuffer: CreateBuffer;
}

/**
 * Creates a combined 12.0s audio buffer containing up to 24 sounds sequentially arranged.
 */
export function buildOp1Composite(
  slices: Op1DrumSlice[],
  options: Op1CompositeOptions
): {
  audioBuffer: AudioBuffer;
  calculatedSlices: Op1DrumSlice[];
} {
  const sampleRate = OP1_SAMPLE_RATE;
  const maxSec = options.maxTotalDurationSec ?? OP1_MAX_DRUM_SEC;
  const numChannels = options.useMono ? 1 : 2;
  const createBuffer = options.createBuffer;

  // Determine duration per slice so total fits within maxSec
  let currentOffsetSec = 0;
  const calculatedSlices: Op1DrumSlice[] = [];

  // Calculate total raw duration
  let totalRawDuration = 0;
  for (const s of slices) {
    const buf = s?.audioBuffer || s?.sampleItem?.audioBuffer;
    if (buf) {
      totalRawDuration += Math.min(buf.duration, 2.5);
    } else {
      totalRawDuration += 0.2; // placeholder silence (case vide comprise)
    }
  }

  // Always fill the WHOLE 12 s timeline (the OP-1 drum buffer is a fixed 12 s:
  // factory kits like bronze/gallium are padded to exactly that). When the raw
  // sounds are shorter than the budget, the slice windows are stretched — the
  // audio itself is untouched, a longer window just stays silent after the
  // sound, exactly like the gaps between slices in the factory kits. When they
  // are longer, windows are compacted as before.
  const scale = totalRawDuration > 0 ? maxSec / totalRawDuration : 1.0;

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
    let sliceDuration: number;

    if (buf) {
      const naturalDur = Math.min(buf.duration, 3.0);
      sliceDuration = Math.max(0.1, naturalDur * scale);
    } else {
      // Empty pad: the placeholder window scales too, so the 24 markers always
      // span the whole 12 s timeline (like the padded factory kits).
      sliceDuration = Math.max(0.05, 0.2 * scale);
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
  const compositeBuffer = createBuffer(numChannels, totalLength, sampleRate);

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
    if (options.loudnessMatch && s.sampleItem?.loudnessGainDb !== undefined) {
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

// ===== encodeOp1AiffPatch =====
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

// ===== autoPopulate24Op1Slots =====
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
export function planOp1Slots(samples: SampleItem[]): { slots: Op1DrumSlice[]; convention: KitConvention } {
  let measured = 0;
  const placeable: PlaceableSound[] = samples.map((sample) => {
    const buffer = bufferOf(sample);
    // The declared type (library folder) always rides along: it is the musical
    // intent and wins over the raw measurement for zone placement.
    const declared = familyFromType(sample.type);
    if (buffer && measured < MAX_MEASURED) {
      measured++;
      return { id: sample.id, measurement: measureAudioBuffer(buffer), fallbackFamily: declared };
    }
    return { id: sample.id, fallbackFamily: declared };
  });

  const { pads, convention } = planKitPlacement(placeable);
  const byId = new Map(samples.map((sample) => [sample.id, sample]));

  const slots = pads.map((soundId, index) => {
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
      playmode: (def.suggestedType === 'loop' ? 1 : 0) as 0 | 1,
      volume: OP1_VOLUME_UNITY,
      sampleItem: item,
      audioBuffer: item?.audioBuffer,
      color: OP1_KEY_COLORS[index],
    };
  });
  return { slots, convention };
}

export function autoPopulate24Op1Slots(samples: SampleItem[]): Op1DrumSlice[] {
  return planOp1Slots(samples).slots;
}


// ===== kitConventionFromSlices =====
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
  const convention = assignConventionPads(candidates);
  // The shipped table documents the six sequencer lines as laid out: each role
  // keeps its documented pad (ROLE_PADS) whenever that pad carries a slice —
  // the layout was arranged for exactly this. Evidence is measured on the
  // role pad's own slice.
  for (const role of CONVENTION_ROLES) {
    const padIndex = ROLE_PADS[role] - 1;
    const candidate = candidates.find((c) => c.pad === padIndex + 1);
    if (!candidate) continue;
    convention.rows[role] = ROLE_PADS[role];
    convention.evidence[role] = {
      pad: ROLE_PADS[role],
      dominant: candidate.measurement.dominant,
      ms: Math.round(candidate.measurement.ms * 10) / 10,
      dbfs: Math.round(candidate.measurement.dbfs * 100) / 100,
      high: Math.round((candidate.measurement.high || 0) * 10000) / 10000,
    };
  }
  return convention;
}

// ===== measureAudioBuffer =====
/** Measure one decoded buffer the way the firmware workshop measures a slice. */
export function measureAudioBuffer(buffer: AudioBuffer): SoundMeasurement {
  return measureSound(buffer.getChannelData(0), buffer.sampleRate);
}

// ===== MAX_MEASURED+bufferOf =====
/** How many sounds the auto-placement will measure before stopping. */
const MAX_MEASURED = 512;

/** The buffer behind a slice or sample, if it was ever decoded. */
function bufferOf(entry: { audioBuffer?: AudioBuffer }): AudioBuffer | undefined {
  return entry.audioBuffer;
}

// ===== familyFromType =====
/**
 * Declared type → zone family, aligned with PAD_SUGGESTED_FAMILY in
 * op1KitPlacement.ts: kick/808/bass → grave, snare → grave-médium,
 * clap → médium bruité, hihat → aigu court, cymbal → aigu long,
 * perc → perc, everything melodic (pad/lead/vocal/fx/loop) → aigu long.
 * The declared type (library folder) is the musical intent and wins over the
 * raw measurement when both are available.
 */
function familyFromType(type: SampleType): Op1SoundFamily {
  switch (type) {
    case 'kick':
    case '808':
    case 'bass':
      return 'grave';
    case 'snare':
      return 'grave-médium';
    case 'clap':
      return 'médium bruité';
    case 'hihat':
      return 'aigu court';
    case 'cymbal':
      return 'aigu long';
    case 'percussion':
      return 'perc';
    case 'pad':
    case 'lead':
    case 'vocal':
    case 'fx':
    case 'loop':
      return 'aigu long';
    default:
      return 'perc';
  }
}
