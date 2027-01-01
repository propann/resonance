/**
 * The base every rack-made sample stands on, and the one constructor that
 * turns a rendered buffer into a library sample. Shared by the atelier
 * (rack renders) and the engines page (native engine renders).
 */
import type { SampleItem } from '../types/sample';
import { audioBufferToWavBlob } from './audioConverter';
import { calculateAudioMetrics } from './audioAnalyzer';

/** Fields a chain that made its own sound needs to become a sample. */
export const SYNTH_SAMPLE_BASE = {
  format: 'wav' as const,
  type: 'other' as const,
  category: 'one-shot' as const,
  isLoop: false,
  genre: 'Universal / Multi-Genre' as const,
  tags: ['moteur', 'synthese'],
  folderId: 'f-os-fx',
  folderPath: '/01_ONE_SHOTS/05_FX_TEXTURES',
  favorite: false,
  rating: 0,
  bitDepth: 24,
  channels: 2,
  slices: [] as SampleItem['slices'],
  dateAdded: 0,
  spectralCentroid: 0,
  dynamicRangeDb: 0,
  peakDb: 0,
  rmsDb: 0,
  lufs: 0,
  loudnessGainDb: 0,
  zeroCrossingRate: 0,
};

/**
 * A buffer that came out of a rack or an engine becomes a library sample:
 * the shared base, a blob URL, the measured metrics. The producers each
 * hand-rolled this object before.
 */
export const makeRackSample = (
  base: Partial<SampleItem>,
  id: string,
  name: string,
  rendered: AudioBuffer,
  extra: Partial<SampleItem> = {}
): SampleItem => {
  const blob = audioBufferToWavBlob(rendered, { bitDepth: 24, normalize: false, removeDc: false });
  const metrics = calculateAudioMetrics(rendered);
  return {
    ...base,
    id,
    name,
    originalFileName: `${name}.wav`,
    audioBuffer: rendered,
    blobUrl: URL.createObjectURL(blob),
    size: blob.size,
    duration: rendered.duration,
    sampleRate: rendered.sampleRate,
    channels: rendered.numberOfChannels,
    ...metrics,
    ...extra,
  } as SampleItem;
};
