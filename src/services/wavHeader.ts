/**
 * E16 — read the REAL characteristics of a WAV file from its header, before
 * any treatment. Web Audio's decodeAudioData silently resamples to the
 * context clock (44.1 kHz on many machines), which used to make a 96 kHz
 * master look like 44.1 kHz and export "without an explicit rate".
 * Pure parser: no decoding, no allocation of channel data.
 */

export interface WavHeader {
  sampleRate: number;
  channels: number;
  bits: number;
  codec: number; // 1 = PCM, 3 = float
  dataSize: number;
}

export function readWavHeader(bytes: Uint8Array): WavHeader | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (from: number, to: number) => new TextDecoder('latin1').decode(bytes.subarray(from, to));
  if (bytes.length < 44 || ascii(0, 4) !== 'RIFF' || ascii(8, 12) !== 'WAVE') return null;
  if (view.getUint32(4, true) + 8 > bytes.length) return null;
  let pos = 12;
  let codec = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let dataSize = -1;
  while (pos + 8 <= bytes.length) {
    const tag = ascii(pos, pos + 4);
    const size = view.getUint32(pos + 4, true);
    if (pos + 8 + size > bytes.length || pos + 8 + size > view.getUint32(4, true) + 8) return null;
    if (tag === 'fmt ' && size >= 16 && pos + 8 + 16 <= bytes.length) {
      codec = view.getUint16(pos + 8, true);
      if (codec === 0xfffe && size >= 40 && pos + 8 + 40 <= bytes.length) {
        codec = view.getUint16(pos + 8 + 24, true); // SubFormat GUID first 2 bytes
      }
      channels = view.getUint16(pos + 10, true);
      rate = view.getUint32(pos + 12, true);
      bits = view.getUint16(pos + 22, true);
      const byteRate = view.getUint32(pos + 8 + 8, true);
      const blockAlign = view.getUint16(pos + 8 + 12, true);
      if (blockAlign !== channels * (bits / 8) || byteRate !== rate * channels * (bits / 8)) return null;
    } else if (tag === 'data') {
      dataSize = size;
    }
    pos += 8 + size + (size & 1);
  }
  if (rate < 1 || rate > 768000 || channels < 1 || channels > 32 || dataSize < 0) return null;
  return { sampleRate: rate, channels, bits, codec, dataSize };
}
