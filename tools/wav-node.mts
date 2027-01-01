/**
 * WAV codec + AudioBuffer double for the Node-side tools (machine-tri,
 * fabrique-pack-batterie…): decode a PCM WAV in pure Node and hand the app's
 * pure services an object shaped like an AudioBuffer. One copy of the codec
 * — the tools import it, nothing is recopied.
 */

import {decodeNativeWav,type DecodedWav} from '../src/services/nativeWav';
export type {DecodedWav} from '../src/services/nativeWav';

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

export function decodeWav(buf: Buffer): DecodedWav | null {
  return decodeNativeWav(buf);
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

/** Blocs d'information qui accompagnent le son sans le décrire techniquement. */
const KEPT_CHUNKS = new Set(['LIST', 'bext', 'iXML', 'cue ', 'smpl', 'inst', 'acid', 'plst', 'id3 ', 'ID3 ', 'axml', 'umid']);

/** Blocs d'information d'un WAV, avant ou après le son, tels quels. */
export function nativeChunks(buf: Buffer): Buffer[] {
  const out: Buffer[] = [];
  const end = Math.min(buf.length, buf.readUInt32LE(4) + 8);
  for (let at = 12; at + 8 <= end;) {
    const size = buf.readUInt32LE(at + 4);
    const stop = at + 8 + size;
    if (stop > end) break;
    if (KEPT_CHUNKS.has(buf.toString('latin1', at, at + 4))) {
      out.push(buf.subarray(at, stop));
      if (size & 1) out.push(Buffer.alloc(1));
    }
    at = stop + (size & 1);
  }
  return out;
}

/** Ajoute ces blocs après le son et met la taille totale à jour. */
export function withNativeChunks(wav: Buffer, chunks: Buffer[]): Buffer {
  if (!chunks.length) return wav;
  const out = Buffer.concat([wav, ...chunks]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}
