/**
 * OP-1 Field synth patch (sampler) — encode/decode du format aeoner.
 * Archive et écoute seulement : la fabrication vise l'OP-1 original (op1og.ts).
 *
 * Structure mesurée sur les 25 patches officiels aeoner
 * (03_HARDWARE/OP-1_SYNTH_PATCHES/aeoner, docs/PACKS-OFFICIELS-OP1.md) :
 *
 *   FORM/AIFC → FVER (4 o : 0xA2805140) → COMM (64 o : 2 canaux,
 *   264 596 frames, 16 bits, 44 100 Hz, compression « sowt » — PCM 16 bits
 *   petit-boutiste) → APPL (1 028 o : signature « op-1 » + JSON complété
 *   par des espaces à exactement 1 024 octets) → SSND (1 058 392 o :
 *   offset 0, block 0, 264 596 frames × 2 canaux).
 *
 * Budget mémoire d'un patch sampler Field : 264 596 frames ≈ 6,00 s stéréo
 * (les 25 fichiers officiels font tous exactement ce compte).
 *
 * Le JSON porte le contenu réel du patch : adsr[8], base_freq, fade,
 * fx_active/fx_params[8]/fx_type, knobs[8], lfo_active/lfo_params[8]/lfo_type,
 * mtime, name, octave, stereo, synth_version 3, type « sampler ».
 * Les plages des tableaux sont 0..32 767 (15 bits), comme les encodeurs
 * de la machine.
 */
import { extended80ToFloat, floatToExtended80 } from './hardware/op1og';
import { resampleChannel } from './resample';

export const OP1_SYNTH_SAMPLE_RATE = 44100;
/** Frames audio d'un patch sampler Field : ~6,00 s (mesuré sur 25/25 aeoner). */
export const OP1_SYNTH_FRAMES = 264596;
/** Le JSON du patch occupe toujours exactement 1 024 octets (APPL = 1 028). */
export const OP1_SYNTH_JSON_BYTES = 1024;
/** Version du format AIFC écrite dans FVER. */
export const AIFC_VERSION = 0xa2805140;
/** Type de compression AIFC des patches synth : PCM 16 bits petit-boutiste. */
export const AIFC_COMPRESSION_SOWT = 'sowt';
/** Texte exact du pstring COMM des 25 fichiers officiels. */
export const AIFC_COMM_DESCRIPTION = 'Signed integer (little-endian) linear PCM';
/** Signature du chunk APPL. */
export const OP1_APPL_SIGNATURE = 'op-1';

/** Valeur maximale d'un paramètre (knob, adsr, fx, lfo) : 15 bits. */
export const OP1_SYNTH_PARAM_MAX = 32767;

export interface Op1SynthPatchJson {
  /** Enveloppe : 8 segments, 0..32 767. */
  adsr: number[];
  /** Hauteur de référence mesurée du son, en Hz (C4 = 261,625375). */
  base_freq: number;
  fade: number;
  fx_active: boolean;
  fx_params: number[];
  /** Nom du moteur d'effet, ex. « mother ». */
  fx_type: string;
  /** Positions des 8 encodeurs, 0..32 767. */
  knobs: number[];
  lfo_active: boolean;
  lfo_params: number[];
  /** Nom de la modulation, ex. « tremolo ». */
  lfo_type: string;
  /** Horodatage epoch en secondes. */
  mtime: number;
  /** Nom affiché sur la machine : court, lisible. */
  name: string;
  octave: number;
  stereo: boolean;
  synth_version: number;
  type: 'sampler';
}

/** Adsorbe un paramètre dans la plage machine 0..32 767. */
export function clampSynthParam(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(OP1_SYNTH_PARAM_MAX, Math.round(v)));
}

/**
 * Patch par défaut pour une nouvelle fabrication : enveloppe musicale
 * reprise d'un patch officiel (celestial arkestra), encodeurs au repos,
 * effets coupés. `baseFreq` est la note mesurée du son choisi.
 */
export function defaultSynthPatchJson(name: string, baseFreq: number): Op1SynthPatchJson {
  return {
    adsr: [4096, 10746, 32767, 2064, 4000, 64, 4000, 18021],
    base_freq: Math.max(20, Math.min(8000, baseFreq || 261.625375)),
    fade: 0,
    fx_active: false,
    fx_params: [0, 0, 0, 0, 0, 0, 0, 0],
    fx_type: 'mother',
    knobs: [0, 0, 0, 0, 0, 0, 0, 0],
    lfo_active: false,
    lfo_params: [0, 0, 0, 0, 0, 0, 0, 0],
    lfo_type: 'tremolo',
    mtime: Math.round(Date.now() / 1000),
    name: name.slice(0, 32) || 'patch',
    octave: 0,
    stereo: true,
    synth_version: 3,
    type: 'sampler',
  };
}

const isParamRow = (value: unknown): boolean =>
  Array.isArray(value) && value.length === 8 &&
  value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= OP1_SYNTH_PARAM_MAX);

/** Ce qui cloche dans les réglages d'un patch, ou `null` s'ils sont valides (N71). */
export function synthPatchProblem(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return 'réglages absents';
  const m = meta as Partial<Record<keyof Op1SynthPatchJson, unknown>>;
  if (m.type !== 'sampler') return 'type de patch inattendu';
  if (!Number.isInteger(m.synth_version) || (m.synth_version as number) < 1 || (m.synth_version as number) > 3) return 'version de patch inconnue';
  if (typeof m.base_freq !== 'number' || !Number.isFinite(m.base_freq) || m.base_freq <= 0 || m.base_freq > 22050) return 'fréquence de référence invalide';
  for (const row of ['adsr', 'knobs', 'fx_params', 'lfo_params'] as const) if (!isParamRow(m[row])) return `réglages « ${row} » invalides`;
  return null;
}

/** Sérialise le JSON du patch, complété par des espaces à 1 024 octets. */
export function encodeSynthPatchJson(meta: Op1SynthPatchJson): Uint8Array {
  const problem = synthPatchProblem(meta);
  if (problem) throw new Error(`Patch refusé : ${problem}.`);
  const json = new TextEncoder().encode(JSON.stringify(meta));
  if (json.length > OP1_SYNTH_JSON_BYTES) {
    throw new Error(`JSON du patch trop long (${json.length} > ${OP1_SYNTH_JSON_BYTES})`);
  }
  const out = new Uint8Array(OP1_SYNTH_JSON_BYTES);
  out.set(json);
  // Le reste est rempli d'espaces, comme dans les fichiers officiels.
  out.fill(0x20, json.length);
  return out;
}

/**
 * Écrit un patch synth OP-1 Field : AIFC « sowt » stéréo 16 bits 44,1 kHz,
 * exactement OP1_SYNTH_FRAMES frames, chunk APPL « op-1 » avant SSND.
 * `left`/`right` doivent faire OP1_SYNTH_FRAMES échantillons
 * (utilisez {@link fitSynthFrames} pour y arriver).
 */
export function encodeOp1SynthPatch(
  left: Float32Array,
  right: Float32Array,
  meta: Op1SynthPatchJson
): Blob {
  if (left.length !== OP1_SYNTH_FRAMES || right.length !== OP1_SYNTH_FRAMES) {
    throw new Error(
      `Un patch synth fait ${OP1_SYNTH_FRAMES} frames stéréo (reçu L=${left.length}, R=${right.length})`
    );
  }
  const jsonBytes = encodeSynthPatchJson(meta);

  // COMM AIFC : 18 octets standard + 4 (type compression) + pstring.
  const description = new TextEncoder().encode(AIFC_COMM_DESCRIPTION);
  const commPayloadSize = 18 + 4 + 1 + description.length; // = 64
  const commTotalSize = 8 + commPayloadSize;

  const fverPayloadSize = 4;
  const fverTotalSize = 8 + fverPayloadSize;

  const applPayloadSize = 4 + jsonBytes.length; // 'op-1' + json → 1028
  const applTotalSize = 8 + applPayloadSize; // pair, pas de pad

  const pcmBytesLength = OP1_SYNTH_FRAMES * 2 * 2; // frames × 2 canaux × 2 octets
  const ssndPayloadSize = 8 + pcmBytesLength; // offset + blockSize + data
  const ssndTotalSize = 8 + ssndPayloadSize;

  const formPayloadSize = 4 + fverTotalSize + commTotalSize + applTotalSize + ssndTotalSize;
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
  tag('AIFC');

  tag('FVER');
  view.setUint32(offset, fverPayloadSize, false);
  offset += 4;
  view.setUint32(offset, AIFC_VERSION, false);
  offset += 4;

  tag('COMM');
  view.setUint32(offset, commPayloadSize, false);
  offset += 4;
  view.setInt16(offset, 2, false); // stéréo
  offset += 2;
  view.setUint32(offset, OP1_SYNTH_FRAMES, false);
  offset += 4;
  view.setInt16(offset, 16, false); // 16 bits
  offset += 2;
  u8.set(floatToExtended80(OP1_SYNTH_SAMPLE_RATE), offset);
  offset += 10;
  tag(AIFC_COMPRESSION_SOWT);
  u8[offset++] = description.length; // pstring : longueur puis texte
  u8.set(description, offset);
  offset += description.length;

  tag('APPL');
  view.setUint32(offset, applPayloadSize, false);
  offset += 4;
  tag(OP1_APPL_SIGNATURE);
  u8.set(jsonBytes, offset);
  offset += jsonBytes.length;

  tag('SSND');
  view.setUint32(offset, ssndPayloadSize, false);
  offset += 4;
  view.setUint32(offset, 0, false); // offset
  offset += 4;
  view.setUint32(offset, 0, false); // blockSize
  offset += 4;
  // « sowt » = PCM 16 bits petit-boutiste, entrelacé L/R.
  for (let i = 0; i < OP1_SYNTH_FRAMES; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    offset += 2;
    view.setInt16(offset, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 2;
  }

  if (offset !== out.byteLength) {
    throw new Error(`taille écrite ${offset} ≠ attendue ${out.byteLength}`);
  }
  return new Blob([out], { type: 'audio/aiff' });
}

export interface Op1SynthPatchInfo {
  meta: Op1SynthPatchJson;
  channels: number;
  frames: number;
  sampleRate: number;
  compression: string | null;
}

/** Parcourt les chunks d'un AIFF/AIFC et retourne leur carte (id → payload). */
function readChunks(u8: Uint8Array): Map<string, { offset: number; size: number }> {
  const map = new Map<string, { offset: number; size: number }>();
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 12 || view.getUint32(0, false) !== 0x464f524d /* FORM */) return map;
  let off = 12; // FORM + size + type
  while (off + 8 <= u8.length) {
    const id = String.fromCharCode(u8[off], u8[off + 1], u8[off + 2], u8[off + 3]);
    const size = view.getUint32(off + 4, false);
    // Un bloc qui dépasse la fin du fichier : le fichier est tronqué (N69).
    if (off + 8 + size > u8.length || ((id === 'COMM' || id === 'SSND') && map.has(id))) return new Map();
    map.set(id, { offset: off + 8, size });
    off += 8 + size + (size % 2);
  }
  return map;
}

interface PcmLayout {
  channels: number;
  frames: number;
  sampleRate: number;
  compression: string | null;
  /** Position de la première trame dans le fichier. */
  data: number;
}

/** Où est l'audio et sous quelle forme ; `null` dès qu'une taille ne colle pas. */
function readLayout(bytes: Uint8Array, chunks: Map<string, { offset: number; size: number }>): PcmLayout | null {
  const comm = chunks.get('COMM');
  const ssnd = chunks.get('SSND');
  if (!comm || !ssnd || comm.size < 18 || ssnd.size < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const channels = view.getInt16(comm.offset, false);
  const frames = view.getUint32(comm.offset + 2, false);
  const sampleRate = extended80ToFloat(bytes, comm.offset + 8);
  const compression = comm.size >= 22 ? tagAt(bytes, comm.offset + 18) : null;
  if (channels < 1 || channels > 2 || frames < 1 || view.getInt16(comm.offset + 6, false) !== 16) return null;
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) return null;
  // Seul le PCM 16 bits est lu ; « fl32 » et les autres codecs sont refusés (N70).
  if (compression && compression !== AIFC_COMPRESSION_SOWT && compression !== 'NONE') return null;
  const data = ssnd.offset + 8 + view.getUint32(ssnd.offset, false);
  if (data + frames * channels * 2 > ssnd.offset + ssnd.size) return null;
  return { channels, frames, sampleRate, compression, data };
}

function tagAt(u8: Uint8Array, offset: number): string {
  return String.fromCharCode(u8[offset], u8[offset + 1], u8[offset + 2], u8[offset + 3]);
}

/**
 * Lit l'en-tête d'un patch synth (APPL « op-1 » + COMM), sans décoder
 * l'audio. Retourne null si le fichier n'est pas lisible.
 */
export function readOp1SynthPatchInfo(bytes: Uint8Array): Op1SynthPatchInfo | null {
  const chunks = readChunks(bytes);
  const appl = chunks.get('APPL');
  if (!appl || appl.size < 4 || tagAt(bytes, appl.offset) !== OP1_APPL_SIGNATURE) return null;
  let jsonEnd = appl.offset + 4 + appl.size - 4;
  while (jsonEnd > appl.offset + 4 && (bytes[jsonEnd - 1] === 0x20 || bytes[jsonEnd - 1] === 0)) {
    jsonEnd--;
  }
  let meta: Op1SynthPatchJson;
  try {
    meta = JSON.parse(new TextDecoder().decode(bytes.subarray(appl.offset + 4, jsonEnd)));
  } catch {
    return null;
  }
  if (synthPatchProblem(meta)) return null;
  const layout = readLayout(bytes, chunks);
  if (!layout) return null;
  const { channels, frames, sampleRate, compression } = layout;

  return { meta, channels, frames, sampleRate, compression };
}

export interface DecodedSynthAudio {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  frames: number;
}

/**
 * Décode l'audio d'un patch synth (AIFC « sowt » petit-boutiste, ou AIFF
 * gros-boutiste en repli). Retourne null si l'audio est absent.
 */
export function decodeSynthPatchAudio(bytes: Uint8Array): DecodedSynthAudio | null {
  const layout = readLayout(bytes, readChunks(bytes));
  if (!layout) return null;
  const { channels, frames, sampleRate, compression, data } = layout;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = compression === AIFC_COMPRESSION_SOWT;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const base = data + i * channels * 2;
    const l = view.getInt16(base, little);
    left[i] = l / (l < 0 ? 0x8000 : 0x7fff);
    if (channels > 1) {
      const r = view.getInt16(base + 2, little);
      right[i] = r / (r < 0 ? 0x8000 : 0x7fff);
    } else {
      right[i] = left[i];
    }
  }
  return { left, right, sampleRate, frames };
}

/**
 * Cale un buffer source sur le budget exact du patch : rééchantillonnage
 * filtré vers 44,1 kHz, mono → stéréo (canaux dupliqués), tronqué ou
 * complété de silence à OP1_SYNTH_FRAMES. Aucune montée de gain : le son
 * est seulement protégé contre l'écrêtage.
 */
export function fitSynthFrames(buffer: {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(c: number): Float32Array;
}): { left: Float32Array; right: Float32Array } {
  // Après la fin du son, le reste du patch est du silence.
  const length = Math.min(OP1_SYNTH_FRAMES, Math.round((buffer.length * OP1_SYNTH_SAMPLE_RATE) / buffer.sampleRate));
  const fit = (channel: number) => {
    const out = new Float32Array(OP1_SYNTH_FRAMES);
    out.set(resampleChannel(buffer.getChannelData(channel), buffer.sampleRate, OP1_SYNTH_SAMPLE_RATE, 0, length));
    return out;
  };
  const left = fit(0);
  return { left, right: buffer.numberOfChannels > 1 ? fit(1) : left.slice() };
}
