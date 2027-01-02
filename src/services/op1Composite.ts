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

import { KIT_PEAK_DBFS } from './audioTargets';
import { readableName, token } from './nameTokens';
import { resampleChannel } from './resample';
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
  KIND_PEAK_DBFS,
  measureSound,
  planKitPlacement,
  ROLE_PADS,
  type DrumKind,
  type KitConvention,
  type Op1SoundFamily,
  type PlaceableSound,
  type SoundMeasurement,
} from './op1KitPlacement';

/** Les trois modes de la machine : 0 = joué en entier, 1 = boucle, 2 = tant que la touche est tenue. */
export type DrumPlaymode = 0 | 1 | 2;

export interface Op1DrumSlice {
  id: string;
  name: string;
  type: SampleType;
  startSec: number;
  endSec: number;
  /** Optional selection in the source, independent of composite markers. */
  sourceStartSec?: number;
  sourceEndSec?: number;
  pitch: number; // -24 to +24 semitones (0 = normal)
  reverse: boolean;
  playmode: DrumPlaymode;
  volume: number; // 0 to 8192 (8192 = 0dB unity gain)
  sampleItem?: SampleItem;
  audioBuffer?: AudioBuffer;
  color?: string;
}

/** Le clavier de l'OP-1 commence sur un fa. */
export const OP1_KEY_NAMES = [
  'F3', 'F#3', 'G3', 'G#3', 'A3', 'A#3', 'B3', 'C4', 'C#4', 'D4', 'D#4', 'E4',
  'F4', 'F#4', 'G4', 'G#4', 'A4', 'A#4', 'B4', 'C5', 'C#5', 'D5', 'D#5', 'E5',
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
  { padIndex: 2, suggestedType: 'snare', label: 'Snare 1' },
  { padIndex: 3, suggestedType: 'snare', label: 'Snare 2' },
  { padIndex: 4, suggestedType: 'snare', label: 'Rimshot' },
  { padIndex: 5, suggestedType: 'clap', label: 'Clap' },
  { padIndex: 6, suggestedType: 'percussion', label: 'Tambourin / Shaker' },
  { padIndex: 7, suggestedType: 'percussion', label: 'Tom grave' },
  { padIndex: 8, suggestedType: 'hihat', label: 'Hi-Hat Closed' },
  { padIndex: 9, suggestedType: 'percussion', label: 'Tom médium' },
  { padIndex: 10, suggestedType: 'hihat', label: 'Hi-Hat Open' },
  { padIndex: 11, suggestedType: 'percussion', label: 'Tom aigu' },
  { padIndex: 12, suggestedType: 'percussion', label: 'Perc 1' },
  { padIndex: 13, suggestedType: 'cymbal', label: 'Ride' },
  { padIndex: 14, suggestedType: 'percussion', label: 'Perc 2' },
  { padIndex: 15, suggestedType: 'cymbal', label: 'Crash' },
  { padIndex: 16, suggestedType: 'percussion', label: 'Perc 3' },
  { padIndex: 17, suggestedType: 'percussion', label: 'Perc 4' },
  { padIndex: 18, suggestedType: 'percussion', label: 'Perc 5' },
  { padIndex: 19, suggestedType: 'percussion', label: 'Perc 6' },
  { padIndex: 20, suggestedType: 'percussion', label: 'Perc 7' },
  { padIndex: 21, suggestedType: 'percussion', label: 'Perc 8' },
  { padIndex: 22, suggestedType: 'percussion', label: 'Perc 9' },
  { padIndex: 23, suggestedType: 'percussion', label: 'Perc 10' },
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
  /** PCM before pad volume (the hardware applies this setting once). */
  exportBuffer: AudioBuffer;
  calculatedSlices: Op1DrumSlice[];
  truncatedPads: number[];
} {
  const sampleRate = OP1_SAMPLE_RATE;
  const maxSec = options.maxTotalDurationSec ?? OP1_MAX_DRUM_SEC;
  if (!Number.isFinite(maxSec) || maxSec <= 0 || maxSec > OP1_MAX_DRUM_SEC) throw new Error('Budget OP-1 invalide.');
  const totalFrames = Math.floor(maxSec * sampleRate);
  if (totalFrames < 24) throw new Error('Budget OP-1 insuffisant.');
  const numChannels = options.useMono ? 1 : 2;
  const slots = Array.from({ length: 24 }, (_, i): Op1DrumSlice => slices[i] ?? {
    id: `pad-${i}`, name: OP1_DEFAULT_CATEGORIES[i].label,
    type: OP1_DEFAULT_CATEGORIES[i].suggestedType, startSec: 0, endSec: 0,
    pitch: 0, reverse: false, playmode: 0, volume: OP1_VOLUME_UNITY,
  });
  const sources = slots.map((s) => {
    const buffer = s.audioBuffer ?? s.sampleItem?.audioBuffer;
    if (!buffer || !Number.isFinite(buffer.sampleRate) || buffer.sampleRate <= 0 || !buffer.length) {
      return { buffer: undefined, from: 0, frames: 1, naturalFrames: 0 };
    }
    if (!Number.isFinite(s.sourceStartSec ?? 0) || !Number.isFinite(s.sourceEndSec ?? buffer.duration)) throw new Error('Bornes de source invalides.');
    const from = Math.max(0, Math.min(buffer.length, Math.round((s.sourceStartSec ?? 0) * buffer.sampleRate)));
    const to = Math.max(from, Math.min(buffer.length, Math.round((s.sourceEndSec ?? buffer.duration) * buffer.sampleRate)));
    const naturalFrames = Math.round((to - from) * sampleRate / buffer.sampleRate);
    const frames = Math.max(1, Math.min(naturalFrames, Math.floor(2.5 * sampleRate)));
    return { buffer, from, frames, naturalFrames };
  });
  // Allocate integer frames, not time-stretched samples. Spare capacity is
  // trailing silence outside the playable markers. If over budget, shorten
  // each tail proportionally with a guaranteed positive marker window.
  const desired = sources.reduce((n, s) => n + s.frames, 0);
  const extraBudget = totalFrames - slots.length;
  const extraDesired = desired - slots.length;
  let offset = 0;
  let usedWeight = 0;
  const truncatedPads: number[] = [];
  const audioBuffer = options.createBuffer(numChannels, totalFrames, sampleRate);
  const exportBuffer = options.createBuffer(numChannels, totalFrames, sampleRate);
  const calculatedSlices = slots.map((s, i) => {
    const src = sources[i];
    const previous = usedWeight;
    usedWeight += src.frames - 1;
    const count = desired <= totalFrames ? src.frames : 1 + Math.floor(usedWeight * extraBudget / extraDesired) - Math.floor(previous * extraBudget / extraDesired);
    const start = offset;
    offset += count;
    if (src.naturalFrames > count) truncatedPads.push(i + 1);
    const calculated = { ...s, startSec: start / sampleRate, endSec: offset / sampleRate };
    if (!src.buffer || !src.naturalFrames) return calculated;

    const buffer = src.buffer;
    const actual = Math.min(count, src.naturalFrames);
    const gainDb = options.loudnessMatch ? s.sampleItem?.loudnessGainDb ?? 0 : 0;
    const loudnessGain = Math.pow(10, Math.max(-60, Math.min(60, Number.isFinite(gainDb) ? gainDb : 0)) / 20);
    const volume = Number.isFinite(s.volume) ? Math.max(0, Math.min(32767, s.volume)) / OP1_VOLUME_UNITY : 1;
    const fade = Math.min(Math.floor(sampleRate * 0.005), Math.floor(actual / 8));
    // Un son raccourci pour tenir dans les 12 s s'éteint en douceur au lieu d'être coupé net.
    const fadeOut = src.naturalFrames > count ? Math.max(fade, Math.min(Math.floor(sampleRate * 0.04), Math.floor(actual / 4))) : fade;
    const rendered = Array.from({ length: numChannels }, () => new Float32Array(actual));
    // Rapport de fréquences fixe : la durée et la hauteur du son sont gardées.
    const sourceChannels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
      resampleChannel(buffer.getChannelData(c), buffer.sampleRate, sampleRate, src.from, actual));
    let peak = 0;
    for (let n = 0; n < actual; n++) {
      const envelope = fade ? Math.min(1, (n + 1) / fade, (actual - 1 - n) / fadeOut) : 1;
      for (let c = 0; c < numChannels; c++) {
        let value = 0;
        const channels = numChannels === 1 ? buffer.numberOfChannels : 1;
        for (let ch = 0; ch < channels; ch++) {
          const data = sourceChannels[numChannels === 1 ? ch : Math.min(c, buffer.numberOfChannels - 1)];
          value += data[n];
        }
        value = value / channels * loudnessGain * envelope;
        if (!Number.isFinite(value)) throw new Error(`Signal non fini, pad ${i + 1}.`);
        rendered[c][n] = value;
        peak = Math.max(peak, Math.abs(value));
      }
    }
    // Uniform attenuation of the whole pad, before clipping. Headroom also
    // accounts for the hardware-applied volume; volume=0 remains a mute.
    const ceiling = Math.pow(10, KIT_PEAK_DBFS / 20);
    const attenuation = peak > 0 ? Math.min(1, ceiling / (peak * Math.max(1, volume))) : 1;
    for (let c = 0; c < numChannels; c++) {
      const pcm = exportBuffer.getChannelData(c);
      const preview = audioBuffer.getChannelData(c);
      for (let n = 0; n < actual; n++) {
        const value = rendered[c][n] * attenuation;
        pcm[start + n] = value;
        preview[start + n] = value * volume;
      }
    }
    return calculated;
  });
  return { audioBuffer, exportBuffer, calculatedSlices, truncatedPads };
}

/** A structural patch is not necessarily a playable kit. Export gates use
 * the rendered PCM and marker positions; intentional individual mutes are
 * allowed, but missing/empty sources and an entirely silent kit are refused. */
export function inspectOp1Kit(buffer: AudioBuffer, slices: Op1DrumSlice[]) {
  const missingPads: number[] = [];
  const silentPads: number[] = [];
  let audible = 0;
  const distinctSources = new Set<string>();
  const bufferIds = new Map<AudioBuffer, number>();
  for (let i = 0; i < 24; i++) {
    const slice = slices[i];
    const source = slice?.audioBuffer ?? slice?.sampleItem?.audioBuffer;
    if (!source || slice.endSec <= slice.startSec) { missingPads.push(i + 1); continue; }
    if (!bufferIds.has(source)) bufferIds.set(source, bufferIds.size + 1);
    distinctSources.add(`${slice.sampleItem?.diskPath ?? slice.sampleItem?.id ?? `buffer-${bufferIds.get(source)}`}::${slice.sourceStartSec ?? 0}:${slice.sourceEndSec ?? source.duration}`);
    let peak = 0;
    const start = Math.max(0, Math.round(slice.startSec * buffer.sampleRate));
    const end = Math.min(buffer.length, Math.round(slice.endSec * buffer.sampleRate));
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    // The exported hardware PCM is mono; phase cancellation is treated as
    // silence even when the stereo preview has energy in both channels.
    for (let n = start; n < end; n++) peak = Math.max(peak, Math.abs(channels.reduce((sum, data) => sum + data[n], 0) / channels.length));
    if (!Number.isFinite(peak) || peak < 1 / 32768) {
      if (slice.volume !== 0) silentPads.push(i + 1);
    } else audible++;
  }
  const problems = [
    ...(missingPads.length ? [`Pads sans source: ${missingPads.join(', ')}`] : []),
    ...(silentPads.length ? [`Pads sans signal: ${silentPads.join(', ')}`] : []),
    ...(!audible ? ['Kit sans signal audible.'] : []),
    ...(distinctSources.size < 6 ? [`${distinctSources.size}/6 sources ou tranches distinctes minimales.`] : []),
  ];
  return { ready: problems.length === 0, missingPads, silentPads, audible, distinct: distinctSources.size, problems };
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
      playmode: s?.playmode === 1 ? 'loop' : s?.playmode === 2 ? 'gate' : 'oneshot',
      volume: s?.volume ?? OP1_VOLUME_UNITY,
    });
  }
  return encodeOp1DrumPatch(buffer, inputs, kitName);
}

// ===== autoPopulate24Op1Slots =====
const DRUM_TYPES: ReadonlySet<SampleType> = new Set(['kick', 'snare', 'clap', 'hihat', 'cymbal', 'percussion']);

/** Un son de batterie, et un seul coup : ni instrument, ni voix, ni effet, ni boucle. */
export const isDrumSound = (sample: Pick<SampleItem, 'type' | 'category' | 'isLoop'>): boolean =>
  DRUM_TYPES.has(sample.type) && sample.category !== 'loop' && !sample.isLoop;

/** La place demandée par un son de batterie ; le charleston ouvert se lit dans le nom. */
export function drumKind(sample: Pick<SampleItem, 'type' | 'category' | 'isLoop' | 'name'>): DrumKind | undefined {
  if (!isDrumSound(sample)) return undefined;
  if (sample.type === 'hihat' && /open|(^|[^a-z])(ohh?|hho)([^a-z]|$)/i.test(sample.name)) return 'open-hat';
  const name = readableName(sample.name);
  const said = (...words: string[]) => new RegExp(token(...words)).test(name);
  if (sample.type === 'snare' && said('rim', 'rimshot', 'rim_shot', 'sidestick', 'side_stick', 'crossstick', 'cross_stick', 'stick')) return 'rim';
  if (sample.type === 'percussion' && said('tom', 'toms', 'floortom', 'tomtom')) return 'tom';
  if (sample.type === 'percussion' && said('tamb', 'tambo', 'tambourine', 'tambourin', 'shaker', 'shake', 'maraca', 'cabasa')) return 'shaker';
  if (sample.type === 'cymbal' && said('ride')) return 'ride';
  if (sample.type === 'cymbal' && said('crash')) return 'crash';
  return sample.type as DrumKind;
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
export function planOp1Slots(samples: SampleItem[], kinds?: Map<string, DrumKind>): { slots: Op1DrumSlice[]; convention: KitConvention } {
  let measured = 0;
  const placeable: PlaceableSound[] = samples.map((sample) => {
    const buffer = bufferOf(sample);
    // The declared type (library folder) always rides along: it is the musical
    // intent and wins over the raw measurement for zone placement.
    const declared = familyFromType(sample.type);
    if (buffer && measured < MAX_MEASURED) {
      measured++;
      return { id: sample.id, measurement: measureAudioBuffer(buffer), fallbackFamily: declared, kind: kinds ? kinds.get(sample.id) : drumKind(sample) };
    }
    return { id: sample.id, fallbackFamily: declared, kind: kinds ? kinds.get(sample.id) : drumKind(sample) };
  });

  const { pads, convention } = planKitPlacement(placeable);
  const byId = new Map(samples.map((sample) => [sample.id, sample]));

  const peaks = new Map(placeable.map((p) => [p.id, p.measurement?.peak ?? 0]));
  const slots = pads.map((soundId, index) => {
    const def = OP1_DEFAULT_CATEGORIES[index];
    const source = soundId ? byId.get(soundId) : undefined;
    const kind = source && (kinds?.get(source.id) ?? drumKind(source)), peak = source ? peaks.get(source.id)! : 0;
    // L'équilibre des kits d'usine, au lieu de 24 sons de même force.
    const item = source && kind && peak > 0
      ? { ...source, loudnessGainDb: Math.max(-60, Math.min(12, KIND_PEAK_DBFS[kind] - 20 * Math.log10(peak))) }
      : source;
    return {
      id: `op1-pad-${index}`,
      name: item ? item.name : def.label,
      type: item ? item.type : def.suggestedType,
      startSec: 0,
      endSec: 0,
      pitch: 0,
      reverse: false,
      playmode: 0 as DrumPlaymode,
      volume: OP1_VOLUME_UNITY,
      sampleItem: item,
      audioBuffer: item?.audioBuffer,
      color: OP1_KEY_COLORS[index],
    };
  });
  return { slots, convention };
}

/** Remplit un kit de batterie. Les autres sons sont laissés de côté, sauf s'ils ont été choisis exprès (`keepAll`). */
export function autoPopulate24Op1Slots(samples: SampleItem[], keepAll = false): Op1DrumSlice[] {
  return planOp1Slots(keepAll ? samples : samples.filter(isDrumSound)).slots;
}


// ===== kitConventionFromSlices =====
/**
 * The convention table of a finished kit: one sequencer line, one pad, read
 * off the composite as it ships. The workshop measures the audio between the
 * markers in the file — the stitcher may trim tails to fit the twelve
 * seconds, so a table computed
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
