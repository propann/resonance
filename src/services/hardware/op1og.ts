/**
 * Teenage Engineering OP-1 **original** (OG, not Field) patch encoding.
 *
 * There is no official binary spec — these constants come from community
 * reverse-engineering (op1.fun, operator1/op1 wiki, schollz/teoperator) and
 * are the corrected values that real OG hardware accepts:
 *
 *  - Drum patch: AIFF PCM, 16-bit, 44100 Hz, MONO, total <= 12.0 s.
 *    `APPL` chunk carrying `op-1` + JSON, written BEFORE `SSND`.
 *  - `start[]`/`end[]` are 24 integers on a FIXED 12 s timeline (NOT the real
 *    buffer length). Convention du dépôt Az-OP-1-firmware-
 *    (labo-web/docs/CONVENTION-KITS-BATTERIE.md §5) : **2³¹ ticks pour 12,0 s**
 *    exactement, soit 4057,98119 ticks/échantillon à 44 100 Hz — PAS de trame
 *    fixe 12.12 (mesuré : les vrais .aif de la machine ne sont pas alignés sur
 *    8192). 12 s = 2³¹ = 2147483648, qui déborde int32 → clamp à 2147483647.
 *  - `playmode[]` / `reverse[]` are NOT 0/1 — they use the magic values below.
 *  - Sampler patch: <= 6 s, mono, 44100 Hz. JSON has NO `root`, NO `loop_*`,
 *    NO `start`/`end`. Pitch reference is `base_freq` (float Hz).
 *
 * See memory: resonance-op1-format.
 */

export const OP1_SAMPLE_RATE = 44100;
export const OP1_MAX_DRUM_SEC = 12.0;
export const OP1_MAX_SAMPLER_SEC = 6.0;

/** Borne int32 des marqueurs : 12,0 s = 2³¹ ticks = 2147483648, clampé à 2³¹−1. */
export const OP1_MARKER_END = 2147483647;
/** samples-on-12s-timeline -> marker units:  2³¹ / (44100 × 12) = 4057,98119 (convention firmware). */
export const OP1_MARKER_FACTOR = 2 ** 31 / (OP1_SAMPLE_RATE * OP1_MAX_DRUM_SEC);

/** `playmode[]` magic values (NOT 0/1). */
export const OP1_PLAYMODE = {
  /** normal one-shot / trigger (default) */
  oneshot: 8192,
  /** gated — plays while key held */
  gate: 4096,
  /** loop */
  loop: 20480,
} as const;

/** `reverse[]` magic values (NOT 0/1). 19968 for reversed still needs a device test. */
export const OP1_REVERSE = {
  forward: 8192,
  reversed: 19968,
} as const;

/** `volume[]` — 8192 is 0 dB unity, hard max is 32767. */
export const OP1_VOLUME_UNITY = 8192;
export const OP1_VOLUME_MAX = 32767;

/** Sensible defaults for the envelope / fx / lfo arrays the OG firmware expects to be present. */
export const OP1_DEFAULT_DYNA_ENV = [0, 8192, 0, 8192, 0, 0, 0, 0];
export const OP1_DEFAULT_FX_PARAMS = [8000, 8000, 8000, 8000, 8000, 8000, 8000, 8000];
export const OP1_DEFAULT_LFO_PARAMS = [16000, 16000, 16000, 16000, 0, 0, 0, 0];
export const OP1_DEFAULT_ADSR = [64, 10746, 32767, 10000, 4000, 64, 3276, 0];
export const OP1_DEFAULT_KNOBS = [0, 0, 32767, 0, 12000, 0, 0, 0];

/** Convert a time in seconds to an OP-1 drum-timeline marker (arrondi au tick, clampé). */
export function secondsToDrumMarker(sec: number): number {
  const raw = sec * OP1_SAMPLE_RATE * OP1_MARKER_FACTOR;
  return Math.max(0, Math.min(OP1_MARKER_END, Math.round(raw)));
}

/** Inverse of {@link secondsToDrumMarker} — read a marker back into seconds. */
export function drumMarkerToSeconds(marker: number): number {
  return marker / (OP1_SAMPLE_RATE * OP1_MARKER_FACTOR);
}

/** MIDI note number -> `base_freq` in Hz (A4 = note 69 = 440 Hz). C4 (60) ≈ 261.6256. */
export function midiNoteToBaseFreq(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

/** OP-1 patch names: ASCII, a small charset, max 24 chars, never empty. */
export function sanitizeOp1Name(name: string): string {
  const cleaned = (name || '')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[^A-Za-z0-9 #_-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24)
    .trim();
  return cleaned || 'resonance';
}

/**
 * Apple AIFF COMM chunk stores the sample rate as an 80-bit IEEE 754 extended float.
 */
export function floatToExtended80(val: number): Uint8Array {
  const bytes = new Uint8Array(10);
  if (val === 0) return bytes;

  let sign = 0;
  if (val < 0) {
    sign = 0x8000;
    val = -val;
  }

  let exp = Math.floor(Math.log2(val));
  let mantissa = val / Math.pow(2, exp);
  if (mantissa < 1.0) {
    mantissa *= 2.0;
    exp -= 1;
  }

  const exponentField = exp + 16383;
  const signExp = sign | (exponentField & 0x7fff);
  bytes[0] = (signExp >> 8) & 0xff;
  bytes[1] = signExp & 0xff;

  const mantissaFrac = mantissa * Math.pow(2, 63);
  const high32 = Math.floor(mantissaFrac / 4294967296);
  const low32 = Math.floor(mantissaFrac % 4294967296);
  bytes[2] = (high32 >> 24) & 0xff;
  bytes[3] = (high32 >> 16) & 0xff;
  bytes[4] = (high32 >> 8) & 0xff;
  bytes[5] = high32 & 0xff;
  bytes[6] = (low32 >> 24) & 0xff;
  bytes[7] = (low32 >> 16) & 0xff;
  bytes[8] = (low32 >> 8) & 0xff;
  bytes[9] = low32 & 0xff;
  return bytes;
}

/** Downmix any AudioBuffer to a mono Float32Array (average of channels). */
export function downmixToMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0).slice();
  const len = buffer.length;
  const out = new Float32Array(len);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < len; i++) out[i] += data[i];
  }
  const inv = 1 / buffer.numberOfChannels;
  for (let i = 0; i < len; i++) out[i] *= inv;
  return out;
}

/** Linear resample of a mono signal between two rates (N13: real resampling,
 * never a relabelled header). Pure: no AudioContext needed. */
export function resampleMono(mono: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate) return mono;
  const outLen = Math.max(1, Math.round(mono.length * dstRate / srcRate));
  const out = new Float32Array(outLen);
  const ratio = srcRate / dstRate;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const j = Math.min(Math.floor(pos), mono.length - 1);
    const k = Math.min(j + 1, mono.length - 1);
    const frac = Math.max(0, Math.min(1, pos - j));
    out[i] = mono[j] * (1 - frac) + mono[k] * frac;
  }
  return out;
}

/** N13: an export to the OG OP-1 always works at 44.1 kHz — resample for real
 * when the source rate differs, refuse an invalid rate outright. */
function monoAtOp1Rate(buffer: AudioBuffer): Float32Array {
  if (!Number.isFinite(buffer.sampleRate) || buffer.sampleRate < 1) {
    throw new Error('Taux source invalide : export OP-1 refusé.');
  }
  const mono = downmixToMono(buffer);
  return buffer.sampleRate === OP1_SAMPLE_RATE ? mono : resampleMono(mono, buffer.sampleRate, OP1_SAMPLE_RATE);
}

/**
 * Write a mono 16-bit 44.1 kHz AIFF with an `APPL`/`op-1` JSON chunk placed
 * before `SSND`. `mono` is the sample data; `meta` is the OP-1 patch object.
 */
export function writeOp1Aiff(mono: Float32Array, meta: Record<string, unknown>): Blob {
  const numFrames = mono.length;
  const jsonBytes = new TextEncoder().encode(JSON.stringify(meta));

  const commChunkSize = 18;
  const commTotalSize = 8 + commChunkSize;

  const applPayloadSize = 4 + jsonBytes.length; // 'op-1' + json
  const applPad = applPayloadSize % 2;
  const applTotalSize = 8 + applPayloadSize + applPad;

  const pcmBytesLength = numFrames * 2; // mono, 16-bit
  const ssndPayloadSize = 8 + pcmBytesLength; // offset + blockSize + data
  const ssndPad = pcmBytesLength % 2;
  const ssndTotalSize = 8 + ssndPayloadSize + ssndPad;

  const formPayloadSize = 4 + commTotalSize + applTotalSize + ssndTotalSize;
  const out = new ArrayBuffer(8 + formPayloadSize);
  const view = new DataView(out);
  const u8 = new Uint8Array(out);
  let offset = 0;
  const tag = (s: string) => {
    for (let i = 0; i < s.length; i++) u8[offset++] = s.charCodeAt(i);
  };

  tag('FORM');
  view.setUint32(offset, formPayloadSize, false);
  offset += 4;
  tag('AIFF');

  tag('COMM');
  view.setUint32(offset, commChunkSize, false);
  offset += 4;
  view.setInt16(offset, 1, false); // mono
  offset += 2;
  view.setUint32(offset, numFrames, false);
  offset += 4;
  view.setInt16(offset, 16, false);
  offset += 2;
  u8.set(floatToExtended80(OP1_SAMPLE_RATE), offset);
  offset += 10;

  tag('APPL');
  view.setUint32(offset, applPayloadSize, false);
  offset += 4;
  tag('op-1');
  u8.set(jsonBytes, offset);
  offset += jsonBytes.length;
  if (applPad) u8[offset++] = 0;

  tag('SSND');
  view.setUint32(offset, ssndPayloadSize, false);
  offset += 4;
  view.setUint32(offset, 0, false); // offset
  offset += 4;
  view.setUint32(offset, 0, false); // blockSize
  offset += 4;
  for (let i = 0; i < numFrames; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, false);
    offset += 2;
  }
  if (ssndPad) u8[offset++] = 0;

  return new Blob([out], { type: 'audio/aiff' });
}

export interface Op1DrumSliceInput {
  startSec: number;
  endSec: number;
  pitch?: number; // semitones, -24..+24
  reverse?: boolean;
  /** 'oneshot' (default) | 'gate' | 'loop' */
  playmode?: keyof typeof OP1_PLAYMODE;
  volume?: number; // 0..32767, 8192 = unity
}

/**
 * Encode a 12 s mono composite + 24 slice definitions into an OG OP-1 drum patch.
 * `buffer` is downmixed to mono and hard-limited to 12 s.
 */
export function encodeOp1DrumPatch(
  buffer: AudioBuffer,
  slices: Op1DrumSliceInput[],
  name: string
): Blob {
  const maxFrames = Math.floor(OP1_MAX_DRUM_SEC * OP1_SAMPLE_RATE);
  let mono = monoAtOp1Rate(buffer);
  if (mono.length > maxFrames) mono = mono.slice(0, maxFrames);

  const start: number[] = [];
  const end: number[] = [];
  const pitch: number[] = [];
  const playmode: number[] = [];
  const reverse: number[] = [];
  const volume: number[] = [];

  for (let i = 0; i < 24; i++) {
    const s = slices[i];
    const startSec = s ? s.startSec : 0;
    const endSec = s ? Math.max(s.startSec, s.endSec) : 0;
    start.push(secondsToDrumMarker(startSec));
    end.push(secondsToDrumMarker(endSec));
    pitch.push(s ? Math.round(Math.max(-24, Math.min(24, s.pitch ?? 0))) : 0);
    playmode.push(OP1_PLAYMODE[s?.playmode ?? 'oneshot'] ?? OP1_PLAYMODE.oneshot);
    reverse.push(s?.reverse ? OP1_REVERSE.reversed : OP1_REVERSE.forward);
    volume.push(Math.max(0, Math.min(OP1_VOLUME_MAX, Math.round(s?.volume ?? OP1_VOLUME_UNITY))));
  }

  const meta = {
    drum_version: 2,
    type: 'drum',
    name: sanitizeOp1Name(name),
    octave: 0,
    pitch,
    playmode,
    reverse,
    volume,
    start,
    end,
    dyna_env: [...OP1_DEFAULT_DYNA_ENV],
    fx_active: false,
    fx_type: 'delay',
    fx_params: [...OP1_DEFAULT_FX_PARAMS],
    lfo_active: false,
    lfo_type: 'tremolo',
    lfo_params: [...OP1_DEFAULT_LFO_PARAMS],
  };

  return writeOp1Aiff(mono, meta);
}

export interface Op1SamplerInput {
  name: string;
  /** MIDI note the sample plays back at unshifted (60 = C4). */
  rootMidiNote?: number;
  octave?: number;
}

/**
 * Encode a mono sample (<= 6 s) into an OG OP-1 sampler patch. Pitch reference
 * is `base_freq` — there is deliberately no `root` / `loop_*` / `start` / `end`.
 */
export function encodeOp1SamplerPatch(buffer: AudioBuffer, opts: Op1SamplerInput): Blob {
  const maxFrames = Math.floor(OP1_MAX_SAMPLER_SEC * OP1_SAMPLE_RATE);
  let mono = monoAtOp1Rate(buffer);
  if (mono.length > maxFrames) mono = mono.slice(0, maxFrames);

  const meta = {
    synth_version: 1,
    type: 'sampler',
    name: sanitizeOp1Name(opts.name),
    octave: Math.max(-2, Math.min(2, opts.octave ?? 0)),
    base_freq: midiNoteToBaseFreq(opts.rootMidiNote ?? 60),
    adsr: [...OP1_DEFAULT_ADSR],
    knobs: [...OP1_DEFAULT_KNOBS],
    fx_active: false,
    fx_type: 'delay',
    fx_params: [...OP1_DEFAULT_FX_PARAMS],
    lfo_active: false,
    lfo_type: 'tremolo',
    lfo_params: [...OP1_DEFAULT_LFO_PARAMS],
  };

  return writeOp1Aiff(mono, meta);
}

/**
 * Decode an 80-bit IEEE 754 extended float, as stored in the AIFF `COMM` chunk.
 * Counterpart of {@link floatToExtended80}.
 */
export function extended80ToFloat(b: Uint8Array, offset = 0): number {
  const e = (b[offset] << 8) | b[offset + 1];
  let m = 0;
  for (let i = 0; i < 8; i++) m = m * 256 + b[offset + 2 + i];
  if (e === 0 && m === 0) return 0;
  const sign = e & 0x8000 ? -1 : 1;
  const exp = (e & 0x7fff) - 16383 - 63;
  return sign * m * Math.pow(2, exp);
}

export interface Op1PatchMeta {
  /** `AIFF` (PCM big-endian) or `AIFC` (with a compression chunk). */
  formType: string;
  /** Parsed `APPL` « op-1 » JSON, or null when absent/unreadable. */
  json: Record<string, unknown> | null;
  sampleRate: number;
  channels: number;
  bits: number;
  frames: number;
  durationSec: number;
  /** 44,1 kHz · 16 bits · mono · chunk APPL « op-1 » present. */
  conforms: boolean;
  error?: string;
}

/**
 * Reads an OP-1 patch header (AIFF or AIFC) without decoding the audio.
 *
 * This is the only place that knows how a patch is laid out: the encoder writes
 * it, this reads it back, and the app layer (kit builder, parser) never touches
 * the chunk tree. Before this existed, `op1PatchEncoder.ts` walked the chunks
 * on its own with a second copy of the rules.
 */
export function readOp1PatchMeta(data: ArrayBuffer): Op1PatchMeta {
  const u8 = new Uint8Array(data);
  const view = new DataView(data);
  const meta: Op1PatchMeta = {
    formType: '',
    json: null,
    sampleRate: 0,
    channels: 0,
    bits: 0,
    frames: 0,
    durationSec: 0,
    conforms: false,
  };
  if (u8.length < 12) {
    meta.error = 'fichier trop court';
    return meta;
  }
  const tag = (o: number) => String.fromCharCode(u8[o], u8[o + 1], u8[o + 2], u8[o + 3]);
  if (tag(0) !== 'FORM') {
    meta.error = 'pas un FORM';
    return meta;
  }
  meta.formType = tag(8);

  let hasAppl = false;
  let hasSsnd = false;
  let ssndSize = 0;
  let o = 12;
  while (o + 8 <= u8.length) {
    const id = tag(o);
    const size = view.getUint32(o + 4, false);
    const body = o + 8;
    if (body + size > u8.length) {
      meta.error = 'chunk tronque: ' + id;
      break;
    }
    if (id === 'SSND') { hasSsnd = true; ssndSize = size; }
    if (id === 'COMM' && size >= 18) {
      meta.channels = view.getInt16(body, false);
      meta.frames = view.getUint32(body + 2, false);
      meta.bits = view.getInt16(body + 6, false);
      meta.sampleRate = Math.round(extended80ToFloat(u8, body + 8));
    } else if (id === 'APPL' && size >= 4 && tag(body) === 'op-1') {
      hasAppl = true;
      const jsonBytes = u8.subarray(body + 4, body + size);
      let end = jsonBytes.length;
      while (end > 0 && jsonBytes[end - 1] === 0) end--; // padding nul du chunk
      try {
        meta.json = JSON.parse(new TextDecoder('utf-8').decode(jsonBytes.subarray(0, end)));
      } catch {
        meta.error = 'JSON APPL illisible';
      }
    }
    o = body + size + (size % 2);
  }

  meta.durationSec = meta.sampleRate > 0 ? meta.frames / meta.sampleRate : 0;
  // N14: conformity requires the WHOLE file — a truncated SSND (or any error)
  // can never be "conforme", whatever COMM/APPL said.
  const ssndBytes = hasSsnd ? ssndSize - 8 : 0; // offset + blockSize
  const pcmNeeded = meta.frames * meta.channels * (meta.bits / 8);
  if (hasSsnd && ssndBytes < pcmNeeded) meta.error = meta.error ?? 'SSND tronqué pour les frames annoncées';
  if (!hasSsnd) meta.error = meta.error ?? 'chunk SSND absent';
  meta.conforms =
    !meta.error && hasAppl && hasSsnd && ssndBytes >= pcmNeeded &&
    meta.sampleRate === OP1_SAMPLE_RATE && meta.bits === 16 && meta.channels === 1;
  return meta;
}

/**
 * `playmode[]` magic value -> label. Also accepts the legacy `0/1` flag that the
 * kit builder used before this module owned the vocabulary.
 */
export function playmodeFromMagic(value: number | undefined): keyof typeof OP1_PLAYMODE {
  if (value === OP1_PLAYMODE.loop || value === 1) return 'loop';
  if (value === OP1_PLAYMODE.gate) return 'gate';
  return 'oneshot';
}

/** `reverse[]` magic value -> boolean. Also accepts the legacy `0/1` flag. */
export function reverseFromMagic(value: number | undefined): boolean {
  return value === OP1_REVERSE.reversed || value === 1;
}
