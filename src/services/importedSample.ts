import type { SampleItem } from '../types/sample';
import {
  assignEp133Slot, calculateAudioMetrics, classifyGenre, classifySample, detectAutoSlices, detectBpm, detectLoopVsOneShot, detectPitchAndKey,
} from './audioAnalyzer';
import { gainToTarget } from './audioTargets';

/**
 * Un son qui entre dans l'application (micro, fichiers déposés) : les mêmes
 * mesures et la même fiche partout. L'appelant complète ce qui lui est propre.
 */
export function sampleFromBuffer(
  buffer: AudioBuffer,
  own: Pick<SampleItem, 'id' | 'name' | 'originalFileName' | 'size' | 'blobUrl' | 'folderId' | 'folderPath'> & { tags: string[]; slot: number }
): SampleItem {
  const { tags, slot, ...rest } = own;
  const metrics = calculateAudioMetrics(buffer);
  const pitch = detectPitchAndKey(buffer);
  const loop = detectLoopVsOneShot(buffer);
  const bpm = loop.bpm || detectBpm(buffer);
  const slices = detectAutoSlices(buffer, { sensitivity: 0.5 });
  const classification = classifySample(buffer, own.name, metrics, slices.length);
  const genre = classifyGenre(own.name, bpm, loop.isLoop, classification.type);
  return {
    ...rest,
    format: 'wav',
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    bitDepth: 24,
    channels: buffer.numberOfChannels,
    bpm,
    key: pitch?.keyString,
    musicalMode: pitch?.mode,
    confidence: pitch?.confidence,
    pitchHz: pitch?.pitchHz,
    type: classification.type,
    category: loop.isLoop ? 'loop' : 'one-shot',
    genre,
    isLoop: loop.isLoop,
    loopBars: loop.estimatedBars,
    isMultiSound: classification.isMultiSound,
    lufs: metrics.lufs,
    loudnessGainDb: gainToTarget(metrics.lufs, loop.isLoop),
    ep133Slot: assignEp133Slot(classification.type, loop.isLoop, slot),
    tags: [...classification.tags, ...tags],
    favorite: false,
    rating: 0,
    spectralCentroid: metrics.spectralCentroid,
    dynamicRangeDb: metrics.dynamicRangeDb,
    peakDb: metrics.peakDb,
    rmsDb: metrics.rmsDb,
    zeroCrossingRate: metrics.zeroCrossingRate,
    slices,
    audioBuffer: buffer,
    dateAdded: Date.now(),
  };
}
