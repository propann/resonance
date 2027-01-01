import type { SampleItem } from '../types/sample';
import { cacheBlobUrl, cacheBuffer, getCachedBlobUrl, getCachedBuffer } from './audioBufferCache';
import { audioEngine } from './audioEngine';
import { readLibraryAudioFile, type DirectoryHandle } from './localLibrary';

export type ResolvedSample = SampleItem & { audioBuffer: AudioBuffer };
export type SampleAudioResolver = (sample: SampleItem) => Promise<ResolvedSample>;

/** Resolve only the requested sound, through the already-authorized library
 * bridge. Never download URLs or update the full metadata array. */
export const requireLoadedSample: SampleAudioResolver = async (sample) => {
  if (!sample.audioBuffer || !sample.audioBuffer.length) throw new Error(`Son indisponible : ${sample.name}`);
  return sample as ResolvedSample;
};

export function createSampleAudioResolver(root: DirectoryHandle | null, isCurrent: () => boolean): SampleAudioResolver {
  const pending = new Map<string, Promise<ResolvedSample>>();
  return async (sample) => {
    if (!isCurrent()) throw new Error('Dossier de bibliothèque changé.');
    if (sample.audioBuffer) return requireLoadedSample(sample);
    if (!root || !sample.diskPath) throw new Error(`Source non connectée : ${sample.name}`);
    const path = sample.diskPath;
    const attach = (buffer: AudioBuffer): ResolvedSample => {
      const blob = getCachedBlobUrl(path);
      return { ...sample, audioBuffer: buffer, size: blob?.size ?? sample.size,
        blobUrl: blob?.url ?? sample.blobUrl, duration: buffer.duration,
        sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels };
    };
    const cached = getCachedBuffer(path);
    if (cached) return attach(cached);
    const existing = pending.get(path);
    if (existing) return attach((await existing).audioBuffer);
    const request = (async () => {
      const file = await readLibraryAudioFile(root, path);
      if (!isCurrent()) throw new Error('Dossier de bibliothèque changé.');
      const buffer = await audioEngine.decodeAudioData(await file.arrayBuffer());
      if (!isCurrent()) throw new Error('Dossier de bibliothèque changé.');
      if (!buffer.length) throw new Error(`Son vide : ${sample.name}`);
      cacheBuffer(path, buffer);
      cacheBlobUrl(path, URL.createObjectURL(file), file.size);
      return attach(buffer);
    })();
    pending.set(path, request);
    try { return await request; } finally { if (pending.get(path) === request) pending.delete(path); }
  };
}
