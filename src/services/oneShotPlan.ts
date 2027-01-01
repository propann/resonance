import type { SliceRegion } from '../types/sample';

export const ONE_SHOT_PLAN_VERSION = 'energy-transients-v1';
export interface OneShotOptions {
  sensitivity?: number;
  minSliceDurationMs?: number;
  silenceThresholdDb?: number;
  maxSlices?: number;
}
export interface PcmSource {
  sampleRate: number;
  length: number;
  duration: number;
  numberOfChannels: number;
  getChannelData(c: number): Float32Array;
}
export interface SlicePlan {
  version: string;
  regions: SliceRegion[];
  warnings: string[];
  source: { rate: number; frames: number; channels: number };
  settings: Required<OneShotOptions>;
}
const colors = ['#93C9FF', '#C3ACEA', '#F0A5A6', '#FF9F9F', '#FF9A4D', '#64D9BC'];
const bounded = (n: number | undefined, fallback: number, min: number, max: number) =>
  Number.isFinite(n) ? Math.min(max, Math.max(min, n!)) : fallback;

/** A single candidate planner for the existing slicer and CLI. Exact sample
 * boundaries; energy per channel, not a phase-cancelling mono mix. No tempo
 * grid, fabricated first hit, classification, or mandatory number of pads. */
export function planOneShots(source: PcmSource, options: OneShotOptions = {}): SlicePlan {
  const settings = {
    sensitivity: bounded(options.sensitivity, 0.6, 0.1, 1),
    minSliceDurationMs: bounded(options.minSliceDurationMs, 80, 20, 500),
    silenceThresholdDb: bounded(options.silenceThresholdDb, -38, -90, -12),
    maxSlices: Math.floor(bounded(options.maxSlices, 32, 1, 128)),
  };
  const rate = source.sampleRate,
    frames = source.length,
    channels = source.numberOfChannels;
  const result: SlicePlan = {
    version: ONE_SHOT_PLAN_VERSION,
    regions: [],
    warnings: [],
    source: { rate, frames, channels },
    settings,
  };
  if (
    !Number.isFinite(rate) ||
    rate <= 0 ||
    !Number.isInteger(frames) ||
    frames < 2 ||
    !Number.isInteger(channels) ||
    channels < 1 ||
    channels > 32
  ) {
    result.warnings.push('PCM absent ou invalide.');
    return result;
  }
  const data = Array.from({ length: channels }, (_, c) => source.getChannelData(c));
  if (data.some((d) => !d || d.length !== frames)) {
    result.warnings.push('Canaux PCM de tailles différentes.');
    return result;
  }
  const means = data.map((d) => {
    let sum = 0;
    for (const x of d) {
      if (!Number.isFinite(x)) return NaN;
      sum += x;
    }
    return sum / frames;
  });
  if (means.some((m) => !Number.isFinite(m))) {
    result.warnings.push('PCM non fini.');
    return result;
  }
  // 5 ms windows including partial final window. Max energy of individual
  // channels; a stereo antiphase source still has real signal.
  const hop = Math.max(1, Math.round(rate * 0.005)),
    n = Math.ceil(frames / hop);
  const envelope = new Float32Array(n);
  let peak = 0;
  for (let w = 0; w < n; w++) {
    const start = w * hop,
      end = Math.min(frames, start + hop);
    let power = 0;
    for (let c = 0; c < channels; c++) {
      let sum = 0;
      for (let i = start; i < end; i++) {
        const x = data[c][i] - means[c];
        sum += x * x;
      }
      power = Math.max(power, sum / (end - start));
    }
    envelope[w] = Math.sqrt(power);
    peak = Math.max(peak, envelope[w]);
  }
  const gate = Math.max(10 ** (settings.silenceThresholdDb / 20), peak * 0.025);
  if (peak < gate || peak < 1 / 32768) {
    result.warnings.push('Silence, DC ou niveau sous le seuil : aucune découpe.');
    return result;
  }
  const minFrames = Math.ceil((rate * settings.minSliceDurationMs) / 1000),
    maxFrames = Math.floor(rate * 2.5),
    release = Math.ceil((0.025 * rate) / hop),
    pre = Math.round(0.005 * rate),
    post = Math.round(0.01 * rate);
  const intervals: Array<{ start: number; end: number }> = [];
  let onset = -1,
    lastSound = -1,
    previous = 0;
  const close = (end: number) => {
    if (onset >= 0) intervals.push({ start: onset, end: Math.min(frames, end) });
    onset = -1;
    lastSound = -1;
  };
  for (let w = 0; w < n; w++) {
    const rms = envelope[w],
      start = w * hop;
    if (rms >= gate) {
      if (onset < 0) onset = start;
      else if (
        start - onset >= minFrames &&
        rms >= Math.max(gate * 1.5, previous * (2.5 - settings.sensitivity * 0.85)) &&
        rms - previous >= peak * (0.12 - 0.08 * settings.sensitivity)
      ) {
        // Strong re-attack: boundary shared by adjacent regions, no overlap.
        close(start);
        onset = start;
      }
      lastSound = w;
    } else if (onset >= 0 && w - lastSound >= release) {
      close(Math.min(start, (lastSound + 1) * hop + post));
    }
    previous = rms;
  }
  if (onset >= 0) close(Math.min(frames, (lastSound + 1) * hop + post));
  let previousEnd = 0;
  for (let i = 0; i < intervals.length; i++) {
    const raw = intervals[i];
    const start = Math.max(previousEnd, raw.start - pre);
    let end = Math.min(raw.end, intervals[i + 1]?.start ?? frames);
    // Pad short tails only into verified space, not the next attack.
    if (end - start < minFrames)
      end = Math.min(intervals[i + 1]?.start ?? frames, Math.max(end, start + minFrames));
    if (end - start < minFrames) {
      result.warnings.push(`Attaque ${i + 1} trop courte ou en fin de fichier : à vérifier.`);
      continue;
    }
    if (end - start > maxFrames) {
      result.warnings.push(`Région ${i + 1} >2,5 s : boucle/tenue possible, laissée intacte.`);
      continue;
    }
    if (result.regions.length >= settings.maxSlices) {
      result.warnings.push(
        'Limite de régions atteinte : le reste n’est pas assimilé à un one-shot.'
      );
      break;
    }
    const index = result.regions.length + 1;
    result.regions.push({
      id: `slice-${start}-${end}`,
      index,
      startSec: start / rate,
      endSec: end / rate,
      label: `Hit ${index}`,
      color: colors[(index - 1) % colors.length],
    });
    previousEnd = end;
  }
  if (!result.regions.length && !result.warnings.length)
    result.warnings.push('Aucune attaque isolable : vérifier seuil et source.');
  return result;
}

/** Revalidate operator-selected or saved regions before exporting. No silent
 * padding or clipping of invalid bounds, and no overlapping derivatives. */
export function validatedFrameRegions(source: PcmSource, slices: SliceRegion[]) {
  if (!slices.length) throw new Error('Aucune région à extraire.');
  let previousEnd = 0;
  return [...slices]
    .sort((a, b) => a.startSec - b.startSec)
    .map((slice) => {
      const start = Math.round(slice.startSec * source.sampleRate),
        end = Math.round(slice.endSec * source.sampleRate);
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < previousEnd ||
        start < 0 ||
        end > source.length ||
        end <= start ||
        end - start > 2.5 * source.sampleRate
      )
        throw new Error(`Bornes non valides pour ${slice.label}`);
      let audible = false;
      for (let c = 0; c < source.numberOfChannels; c++) {
        const d = source.getChannelData(c);
        let min = Infinity,
          max = -Infinity;
        for (let i = start; i < end; i++) {
          const v = d[i];
          if (!Number.isFinite(v)) throw new Error('PCM non fini');
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
        audible ||= max - min >= 2 / 32768;
      }
      if (!audible) throw new Error(`Région sans signal AC : ${slice.label}`);
      previousEnd = end;
      return { slice, start, end };
    });
}
