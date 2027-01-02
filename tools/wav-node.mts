/**
 * WAV codec + AudioBuffer double for the Node-side tools (machine-tri,
 * fabrique-pack-batterie…): decode a PCM WAV in pure Node and hand the app's
 * pure services an object shaped like an AudioBuffer. One copy of the codec
 * — the tools import it, nothing is recopied.
 */

export interface DecodedWav {
  channels: Float32Array[];
  sampleRate: number;
  bitDepth: number;
  codec: number;
}

/** Minimal AudioBuffer lookalike: the analyzers only ever call these. */
export function asAudioBuffer(wav: DecodedWav): AudioBuffer {
  return {
    sampleRate: wav.sampleRate,
    length: wav.channels[0].length,
    get duration() {
      return this.length / this.sampleRate;
    },
    numberOfChannels: wav.channels.length,
    getChannelData: (c: number) => wav.channels[Math.min(c, wav.channels.length - 1)],
  } as unknown as AudioBuffer;
}

/** Read a PCM WAV (16/24-bit integer, 32-bit float). Anything else is refused. */
export function decodeWav(buf: Buffer): DecodedWav | null {
  if (buf.length < 44 || buf.readUInt32BE(0) !== 0x52494646 || buf.toString('ascii', 8, 12) !== 'WAVE' || buf.readUInt32LE(4) + 8 > buf.length) return null; // "RIFF"
  let pos = 12;
  let codec = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let dataStart = -1;
  let dataEnd = -1;
  while (pos + 8 <= buf.length) {
    const tag = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (pos + 8 + size > buf.length || pos + 8 + size > buf.readUInt32LE(4) + 8) return null;
    if (tag === 'fmt ' && size >= 16 && pos + 8 + 16 <= buf.length) {
      codec = buf.readUInt16LE(pos + 8);
      // WAVE_FORMAT_EXTENSIBLE (0xFFFE) : le vrai codec est dans le SubFormat
      // (GUID, 2 premiers octets) — 1 = PCM, 3 = float. Écrit par ffmpeg pour
      // le 24-bit, par exemple.
      if (codec === 0xfffe && size >= 40 && pos + 8 + 40 <= buf.length) {
        codec = buf.readUInt16LE(pos + 8 + 24);
      }
      channels = buf.readUInt16LE(pos + 10);
      rate = buf.readUInt32LE(pos + 12);
      bits = buf.readUInt16LE(pos + 22);
      // N33 : cohérence d'en-tête obligatoire — blockAlign et byteRate doivent
      // correspondre exactement à channels/rate/bits, sinon le WAV est refusé.
      const byteRate = buf.readUInt32LE(pos + 8 + 8);
      const blockAlign = buf.readUInt16LE(pos + 8 + 12);
      const expectedAlign = channels * (bits / 8);
      if (blockAlign !== expectedAlign || byteRate !== rate * expectedAlign) return null;
    } else if (tag === 'data') {
      dataStart = pos + 8;
      dataEnd = pos + 8 + size;
    }
    pos += 8 + size + (size & 1);
    if (tag === 'data') break;
  }
  if (dataStart < 0 || channels < 1 || channels > 32 || rate < 1 || rate > 768000) return null;
  if (codec !== 1 && codec !== 3) return null; // PCM or float only
  if (codec === 1 ? bits !== 16 && bits !== 24 : bits !== 32) return null;

  const bytesPerSample = bits / 8;
  const bytes = dataEnd - dataStart;
  if (!bytes || bytes % (bytesPerSample * channels)) return null;
  const frames = bytes / (bytesPerSample * channels);
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c++) out.push(new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const o = dataStart + (i * channels + c) * bytesPerSample;
      let v = 0;
      if (codec === 3) {
        v = buf.readFloatLE(o);
      } else if (bits === 16) {
        v = buf.readInt16LE(o) / 32768;
      } else {
        v = buf.readIntLE(o, 3) / 8388608;
      }
      if (!Number.isFinite(v)) return null;
      out[c][i] = v;
    }
  }
  return { channels: out, sampleRate: rate, bitDepth: bits, codec };
}

/** List every RIFF chunk tag of a WAV buffer (fmt/data included), in order.
 * Ancillary metadata (LIST/INFO/INAM…) shows up here — N32. */
export function wavChunkTags(buf: Buffer): string[] | null {
  if (buf.length < 44 || buf.readUInt32BE(0) !== 0x52494646 || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  const tags: string[] = [];
  let pos = 12;
  while (pos + 8 <= buf.length) {
    const tag = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (pos + 8 + size > buf.length || pos + 8 + size > buf.readUInt32LE(4) + 8) return null;
    tags.push(tag);
    pos += 8 + size + (size & 1);
  }
  return tags;
}

/** Encode mono/stereo float channels as a 24-bit PCM WAV at the given rate. */
export function encodeWav24(channels: Float32Array[], sampleRate: number): Buffer {
  const frames = channels[0].length;
  const numChannels = channels.length;
  const bytesPerFrame = 3 * numChannels;
  const dataSize = frames * bytesPerFrame;
  const out = Buffer.alloc(44 + dataSize + (dataSize & 1));
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(out.length - 8, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(numChannels, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * bytesPerFrame, 28);
  out.writeUInt16LE(bytesPerFrame, 32);
  out.writeUInt16LE(24, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataSize, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let v = channels[c][i];
      v = Math.max(-1, Math.min(1, v));
      const q = Math.round(v * 8388607);
      out.writeIntLE(q, o, 3);
      o += 3;
    }
  }
  return out;
}

/** Downmix decoded channels to one mono Float32Array (average of channels). */
export function downmixMono(wav: DecodedWav): Float32Array {
  if (wav.channels.length === 1) return wav.channels[0];
  const len = wav.channels[0].length;
  const out = new Float32Array(len);
  for (const ch of wav.channels) for (let i = 0; i < len; i++) out[i] += ch[i];
  const inv = 1 / wav.channels.length;
  for (let i = 0; i < len; i++) out[i] *= inv;
  return out;
}
