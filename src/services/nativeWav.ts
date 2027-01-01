/** Shared native PCM WAV decoder for renderer and offline tools. No resampling. */
export interface DecodedWav {
  channels: Float32Array[];
  sampleRate: number;
  bitDepth: number;
  codec: number;
}

/** Read a PCM WAV (8/16/24-bit integer, 32-bit float). Anything else is refused.
 * Un octet de bourrage annoncé mais absent à la fin (vieux éditeurs) n'enlève
 * rien au son : toléré hors mode strict. Un son tronqué reste refusé. */
export function decodeNativeWav(buf: Uint8Array, strict = false): DecodedWav | null {
  const view=new DataView(buf.buffer,buf.byteOffset,buf.byteLength);
  const tagAt=(p:number,n:number)=>String.fromCharCode(...buf.subarray(p,p+n));
  if (buf.length < 44 || view.getUint32(0,false) !== 0x52494646 || tagAt(8,4) !== 'WAVE' || view.getUint32(4,true) + 8 > buf.length + (strict ? 0 : 1)) return null; // "RIFF"
  if(strict && view.getUint32(4,true)+8!==buf.length)return null;
  let pos = 12;
  let seenFmt=false,seenData=false;
  let codec = 0;
  let channels = 0;
  let rate = 0;
  let bits = 0;
  let dataStart = -1;
  let dataEnd = -1;
  while (pos + 8 <= buf.length) {
    const tag = tagAt(pos,4);
    const size = view.getUint32(pos+4,true);
    if (pos + 8 + size > buf.length || pos + 8 + size > view.getUint32(4,true) + 8) return null;
    if (tag === 'fmt ' && size >= 16 && pos + 8 + 16 <= buf.length) {
      if(strict && (seenFmt || seenData))return null;
      seenFmt=true;
      codec = view.getUint16(pos+8,true);
      // WAVE_FORMAT_EXTENSIBLE (0xFFFE) : le vrai codec est dans le SubFormat
      // (GUID, 2 premiers octets) — 1 = PCM, 3 = float. Écrit par ffmpeg pour
      // le 24-bit, par exemple.
      if (codec === 0xfffe) {
        if(size<40 || pos+48>buf.length)return null;
        codec=view.getUint16(pos+32,true);
        if(strict){
          const expected=[codec,0,0,0,0,0,16,0,128,0,0,170,0,56,155,113];
          if(view.getUint16(pos+24,true)<22 || expected.some((x,i)=>buf[pos+32+i]!==x))return null;
        }
      }
      channels = view.getUint16(pos+10,true);
      rate = view.getUint32(pos+12,true);
      bits = view.getUint16(pos+22,true);
      // N33 : un en-tête incohérent est toujours refusé, même hors mode strict.
      if(view.getUint16(pos+20,true)!==channels*bits/8 || view.getUint32(pos+16,true)!==rate*channels*bits/8)return null;
    } else if (tag === 'data') {
      if(strict && (seenData || !seenFmt))return null;
      seenData=true;
      dataStart = pos + 8;
      dataEnd = pos + 8 + size;
    }
    pos += 8 + size + (size & 1);
    if (tag === 'data' && !strict) break;
  }
  if(strict && (pos!==buf.length || !seenFmt || !seenData))return null;
  if (dataStart < 0 || channels < 1 || channels > 32 || rate < 1 || rate > 768000) return null;
  if (codec !== 1 && codec !== 3) return null; // PCM or float only
  if (codec === 1 ? bits !== 16 && bits !== 24 && (strict || bits !== 8) : bits !== 32) return null;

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
        v = view.getFloat32(o,true);
      } else if (bits === 8) {
        v = (buf[o] - 128) / 128;
      } else if (bits === 16) {
        v = view.getInt16(o,true) / 32768;
      } else {
        v = ((buf[o] | (buf[o+1]<<8) | (buf[o+2]<<16)) << 8 >> 8) / 8388608;
      }
      if (!Number.isFinite(v)) return null;
      out[c][i] = v;
    }
  }
  return { channels: out, sampleRate: rate, bitDepth: bits, codec };
}
