import { calculateTruePeakDb, measureLufs } from './audioLoudnessStandard';
import { LIBRARY_TRUE_PEAK_DB, TARGET_LUFS_LOOP } from './audioTargets';
import JSZip from 'jszip';
import { ONE_SHOT_PLAN_VERSION, validatedFrameRegions, type OneShotOptions } from './oneShotPlan';
import { BatchConvertSettings, SampleItem, SliceRegion } from '../types/sample';
import { batchGenerateOp1Kits } from './op1PatchEncoder';
import { requireLoadedSample, type SampleAudioResolver } from './sampleAudioResolver';
import { resampleBuffer } from './resample';
import {
  EP133_SAMPLE_RATE,
  allocateEp133Slots,
  ep133FileName,
  ep133WavOptions,
} from './hardware/ep133';

/**
 * Encodes an AudioBuffer into a WAV Blob (16-bit, 24-bit, or 32-bit float PCM) with optional loudness leveling and BWF/ACID metadata
 */
export function audioBufferToWavBlob(
  buffer: AudioBuffer,
  options?: {
    bitDepth?: 16 | 24 | 32;
    sampleRate?: number;
    normalize?: boolean;
    loudnessMatch?: boolean;
    targetLufs?: number;
    targetPeakDb?: number;
    removeDc?: boolean;
    /** Exact Float32 PCM derivative; no gain, DC removal, saturation or resampling. */
    preservePcm?: boolean;
    monoSum?: boolean;
    trimSilence?: boolean;
    silenceThresholdDb?: number;
    startSec?: number;
    endSec?: number;
    bpm?: number;
    rootKey?: string;
  }
): Blob {
  const bitDepth = options?.bitDepth ?? 16;
  const normalize = options?.normalize ?? false;
  const loudnessMatch = options?.loudnessMatch ?? false;
  const targetPeakDb = options?.targetPeakDb ?? -0.3;
  const preserve = options?.preservePcm === true;
  if(preserve && (bitDepth!==32 || options?.normalize || options?.loudnessMatch || options?.removeDc || options?.monoSum || options?.trimSilence || (options?.sampleRate && options.sampleRate!==buffer.sampleRate))) throw new Error("Options incompatibles avec une copie PCM fidèle.");
  const removeDc = preserve ? false : options?.removeDc ?? true;
  const monoSum = options?.monoSum ?? false;

  const targetSampleRate = options?.sampleRate || buffer.sampleRate;
  const sourceBuffer = resampleBuffer(buffer, targetSampleRate);
  const srcSampleRate = sourceBuffer.sampleRate;
  const numChannels = monoSum ? 1 : sourceBuffer.numberOfChannels;

  let startSample = Math.max(0, (preserve ? Math.round : Math.floor)((options?.startSec ?? 0) * srcSampleRate));
  let endSample = Math.min(
    sourceBuffer.length,
    (preserve ? Math.round : Math.floor)((options?.endSec ?? sourceBuffer.duration) * srcSampleRate)
  );

  // Le signal réellement écrit : la moyenne des canaux en mono, sinon chaque canal.
  const sources = Array.from({ length: sourceBuffer.numberOfChannels }, (_, c) => sourceBuffer.getChannelData(c));
  let written: Float32Array[] = sources;
  if (monoSum && sources.length > 1) {
    const mono = new Float32Array(sourceBuffer.length);
    for (const source of sources) for (let i = 0; i < mono.length; i++) mono[i] += source[i] / sources.length;
    written = [mono];
  }

  // Le silence se juge sur ce qui sera écrit, tous canaux confondus (E01).
  if (options?.trimSilence) {
    const thresh = Math.pow(10, (options.silenceThresholdDb ?? -48) / 20);
    const quiet = (i: number) => written.every((data) => Math.abs(data[i]) < thresh);
    let from = startSample;
    let to = endSample;
    while (from < to && quiet(from)) from++;
    while (to > from && quiet(to - 1)) to--;
    // Rien au-dessus du seuil : on garde le son entier plutôt que d'écrire
    // une fausse trame vide.
    if (to > from) { startSample = from; endSample = to; }
  }

  if (!Number.isSafeInteger(startSample) || !Number.isSafeInteger(endSample) || endSample <= startSample) {
    throw new Error(preserve ? 'Bornes PCM invalides' : 'Aucun son entre ces bornes.');
  }
  const length = endSample - startSample;
  const channels = written.map((data) => data.slice(startSample, endSample));

  // Remove DC offset & calculate metrics
  let maxPeak = 0;
  for (let c = 0; c < numChannels; c++) {
    const data = channels[c];
    if (removeDc) {
      let mean = 0;
      for (let i = 0; i < length; i++) mean += data[i];
      mean /= length;
      for (let i = 0; i < length; i++) data[i] -= mean;
    }
    for (let i = 0; i < length; i++) {
      const absVal = Math.abs(data[i]);
      if (absVal > maxPeak) maxPeak = absVal;
    }
  }

  // Calculate Gain Factor
  let gain = 1.0;
  if (loudnessMatch && length > 100) {
    // Même mesure et même plafond que le tri de la bibliothèque (CONVENTION.md §3).
    const work = { length, sampleRate: srcSampleRate, numberOfChannels: numChannels, getChannelData: (c: number) => channels[c] } as unknown as AudioBuffer;
    const lufs = measureLufs(work);
    const wanted = lufs > -70 ? (options?.targetLufs ?? TARGET_LUFS_LOOP) - lufs : 0;
    gain = Math.pow(10, Math.min(wanted, LIBRARY_TRUE_PEAK_DB - 0.1 - calculateTruePeakDb(work)) / 20);
  } else if (normalize && maxPeak > 0.0001) {
    const targetAmp = Math.pow(10, targetPeakDb / 20);
    gain = targetAmp / maxPeak;
  }

  // Apply gain with soft saturation limiting
  for (let c = 0; c < numChannels; c++) {
    const data = channels[c];
    for (let i = 0; i < length; i++) {
      if(preserve){if(!Number.isFinite(data[i]))throw new Error("PCM non fini");continue;}
      const scaled = data[i] * gain;
      // Soft-knee ceiling limit to prevent digital distortion
      if (scaled > 0.98) {
        data[i] = 0.98 + (1 - Math.exp(-(scaled - 0.98))) * 0.02;
      } else if (scaled < -0.98) {
        data[i] = -0.98 - (1 - Math.exp(-(-scaled - 0.98))) * 0.02;
      } else {
        data[i] = scaled;
      }
    }
  }

  // Format header configuration
  const outSampleRate = srcSampleRate;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = outSampleRate * blockAlign;
  const dataSize = length * blockAlign;
  const headerSize = 44;
  // Un bloc RIFF de taille impaire est suivi d'un octet nul (E02).
  const pad = dataSize % 2;
  const totalSize = headerSize + dataSize + pad;

  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF Header
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize + pad, true);
  writeString(8, 'WAVE');

  // 'fmt ' chunk
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  const audioFormat = bitDepth === 32 ? 3 : 1;
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, outSampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  // 'data' chunk
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  // Write audio samples
  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = channels[c][i];
        const val = s < 0 ? s * 0x8000 : s * 0x7fff;
        view.setInt16(offset, Math.max(-32768, Math.min(32767, Math.floor(val))), true);
        offset += 2;
      }
    }
  } else if (bitDepth === 24) {
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < numChannels; c++) {
        const s = channels[c][i];
        const val = s < 0 ? s * 0x800000 : s * 0x7fffff;
        const intVal = Math.max(-8388608, Math.min(8388607, Math.floor(val)));
        view.setUint8(offset, intVal & 0xff);
        view.setUint8(offset + 1, (intVal >> 8) & 0xff);
        view.setUint8(offset + 2, (intVal >> 16) & 0xff);
        offset += 3;
      }
    }
  } else if (bitDepth === 32) {
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < numChannels; c++) {
        view.setFloat32(offset, channels[c][i], true);
        offset += 4;
      }
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}


/**
 * Multi-Sound Slice Pack Export: creates a zip with all slices
 */
export async function exportSlicesZip(sample: SampleItem, slices: SliceRegion[], settings?: OneShotOptions): Promise<Blob> {
  const source=sample.audioBuffer;
  if (!source) throw new Error('AudioBuffer non chargé');
  const regions=validatedFrameRegions(source,slices);
  const zip=new JSZip(); const cleanBaseName=sample.name.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,80)||'source';
  const folder=zip.folder(`${cleanBaseName}_slices`)||zip;
  const digest=async(bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const pcmHashes=await Promise.all(Array.from({length:source.numberOfChannels},(_,c)=>{
    const data=source.getChannelData(c);return digest(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength) as ArrayBuffer);
  }));
  const outputs=[];
  for(const [i,{slice,start,end}] of regions.entries()){
    const wav=audioBufferToWavBlob(source,{startSec:start/source.sampleRate,endSec:end/source.sampleRate,bitDepth:32,preservePcm:true});
    const bytes=await wav.arrayBuffer();
    const fileName=`${cleanBaseName}_slice_${String(i+1).padStart(2,'0')}.wav`;
    folder.file(fileName,bytes);
    outputs.push({fileName,startFrame:start,endFrameExclusive:end,frames:end-start,label:slice.label,declaredType:slice.detectedType??null,sha256:await digest(bytes)});
  }
  folder.file('MANIFEST.json',JSON.stringify({version:1,algorithm:ONE_SHOT_PLAN_VERSION,settings:settings??null,source:{name:sample.originalFileName||sample.name,id:sample.id,pcmSha256PerChannel:pcmHashes,rate:source.sampleRate,frames:source.length,channels:source.numberOfChannels},encoding:'WAV IEEE float32, original rate/channels, exclusive frame end, no DSP',outputs},null,2));
  return zip.generateAsync({type:'blob'});
}

/**
 * Dedicated Teenage Engineering EP-133 K.O. II Project Pack Exporter.
 * Standardised downstream format: 16-bit / 44.1 kHz / mono, 001-999 pad-grouped
 * folders. Spec lives in `services/hardware/ep133.ts`.
 */
export async function exportEp133ProjectPack(
  samples: SampleItem[],
  options?: {
    useMono?: boolean;
    startingSlot?: number;
    loudnessMatch?: boolean;
    sampleRate?: 44100 | 48000;
    resolveAudio?: SampleAudioResolver;
  },
  onProgress?: (current: number, total: number, name: string) => void
): Promise<Blob> {
  if (!samples.length) throw new Error('Aucun son à exporter.');
  if (samples.length > 999) throw new Error('Sélectionnez au maximum 999 sons pour EP-133.');
  const zip = new JSZip();
  const epFolder = zip.folder('EP-133_KO_II_PROJECT_PACK') || zip;
  const useMono = options?.useMono ?? true;
  const targetSampleRate = options?.sampleRate ?? EP133_SAMPLE_RATE;
  const loudnessMatch = options?.loudnessMatch ?? true;

  // Tous les numéros sont décidés avant d'écrire : un refus ne laisse rien derrière lui.
  const places = allocateEp133Slots(samples, options?.startingSlot);

  for (let i = 0; i < samples.length; i++) {
    const sample = await (options?.resolveAudio ?? requireLoadedSample)(samples[i]);

    const { slot: slotNumber, folder } = places[i];
    const subFolder = epFolder.folder(folder) || epFolder;

    const wavBlob = audioBufferToWavBlob(sample.audioBuffer, {
      ...ep133WavOptions(sample),
      sampleRate: targetSampleRate,
      monoSum: useMono,
      normalize: !loudnessMatch,
      loudnessMatch,
    });

    const fileName = ep133FileName(slotNumber, sample.name, {
      key: sample.key,
      bpm: sample.bpm,
      genre: sample.genre,
    });

    if (subFolder.file(fileName)) throw new Error(`Nom de fichier en double : ${fileName}`);
    subFolder.file(fileName, wavBlob);
    onProgress?.(i + 1, samples.length, sample.name);
  }

  // Add Readme info for Teenage Engineering users
  const readme = `=== TEENAGE ENGINEERING EP-133 K.O. II SAMPLE PACK ===
Generated by Resonance Studio PRO

SPECIFICATIONS:
- Format: 16-bit / ${targetSampleRate} Hz PCM WAV (${useMono ? 'MONO - 50% Memory Saver' : 'STEREO'})
- Volume: Loudness gain where measured; digital sample peaks checked
- Slots: ${options?.startingSlot ? `numbered one after the other from ${String(places[0].slot).padStart(3, '0')} to ${String(places[places.length - 1].slot).padStart(3, '0')}` : 'each sound sits inside the slot range written on its folder'}; no slot is used twice

TRANSFER INSTRUCTIONS:
1. Connect your EP-133 K.O. II via USB-C to your computer.
2. Open Google Chrome and go to the official Teenage Engineering Sample Tool:
   https://teenage.engineering/apps/ep-sample-tool
3. Drag & drop the sound files directly onto the corresponding sound slots!
`;
  epFolder.file('README_EP133_INSTRUCTIONS.txt', readme);

  return await zip.generateAsync({ type: 'blob' });
}

/**
 * Universal Batch Convert & Process with Hardware Presets
 */
export async function processBatchConvert(
  samples: SampleItem[],
  settings: BatchConvertSettings,
  onProgress?: (index: number, total: number, currentName: string) => void,
  resolveAudio: SampleAudioResolver = requireLoadedSample
): Promise<Blob> {
  if (!samples.length) throw new Error('Aucun son à convertir.');
  if (settings.hardwarePreset === 'ep133') {
    return await exportEp133ProjectPack(
      samples,
      {
        useMono: settings.channels === 'mono',
        sampleRate: settings.sampleRate === 48000 ? 48000 : EP133_SAMPLE_RATE,
        loudnessMatch: settings.loudnessMatch,
        resolveAudio,
      },
      onProgress
    );
  }

  if (settings.hardwarePreset === 'op1') {
    return await batchGenerateOp1Kits(
      samples,
      {
        packName: 'Resonance_OP1',
        loudnessMatch: settings.loudnessMatch,
        useMono: settings.channels === 'mono',
        resolveAudio,
      },
      (progress, currentKit) => {
        if (onProgress) {
          onProgress(Math.round((progress / 100) * samples.length), samples.length, currentKit);
        }
      }
    );
  }

  if (settings.targetFormat !== 'wav') throw new Error('Format non disponible : choisir WAV.');
  const zip = new JSZip();
  const total = samples.length;

  for (let i = 0; i < samples.length; i++) {
    const sample = await resolveAudio(samples[i]);

    const wavBlob = audioBufferToWavBlob(sample.audioBuffer, {
      bitDepth: settings.bitDepth,
      sampleRate: settings.sampleRate === 'original' ? sample.audioBuffer.sampleRate : settings.sampleRate,
      normalize: settings.normalize,
      loudnessMatch: settings.loudnessMatch,
      targetLufs: settings.targetLufs,
      targetPeakDb: settings.targetPeakDb,
      removeDc: settings.removeDcOffset,
      monoSum: settings.channels === 'mono',
      trimSilence: settings.trimSilence,
      silenceThresholdDb: settings.silenceThresholdDb,
      bpm: sample.bpm,
      rootKey: sample.key,
    });

    let fileName = settings.fileNamePattern
      .replace('{name}', sample.name)
      .replace('{type}', sample.type)
      .replace('{key}', sample.key || 'NoKey')
      .replace('{bpm}', sample.bpm ? `${sample.bpm}` : '00')
      .replace('{ep133_slot}', String(sample.ep133Slot || (i + 1)).padStart(3, '0'))
      .replace('{genre}', sample.genre ? sample.genre.replace(/[^a-zA-Z0-9_-]/g, '_') : 'General')
      .replace(/[^a-zA-Z0-9_\-.]/g, '_');

    if (!fileName.endsWith('.wav')) {
      fileName += '.wav';
    }

    if (settings.splitByCategories) {
      const folderName = sample.isLoop ? 'Loops' : `${sample.type.toUpperCase()}S`;
      const targetFolder = zip.folder(folderName) || zip;
      if (targetFolder.file(fileName)) throw new Error(`Nom de fichier en double : ${fileName}`);
      targetFolder.file(fileName, wavBlob);
    } else {
      if (zip.file(fileName)) throw new Error(`Nom de fichier en double : ${fileName}`);
      zip.file(fileName, await wavBlob.arrayBuffer());
    }
    onProgress?.(i + 1, total, sample.name);
  }

  return await zip.generateAsync({ type: 'blob' });
}

/**
 * Exports multiple samples packaged into a structured ZIP archive
 */
export async function exportMultipleWavsAsZip(
  samples: { sample: SampleItem; destinationPath: string }[],
  options?: {
    onProgress?: (current: number, total: number, name: string) => void;
    resolveAudio?: SampleAudioResolver;
  }
): Promise<Blob> {
  const zip = new JSZip();
  const total = samples.length;
  if (!total) throw new Error('Aucun son à exporter.');

  for (let i = 0; i < samples.length; i++) {
    const item = samples[i];
    const s = await (options?.resolveAudio ?? requireLoadedSample)(item.sample);

    const wavBlob = audioBufferToWavBlob(s.audioBuffer, {
      bitDepth: 24,
      sampleRate: s.audioBuffer.sampleRate,
      normalize: false,
      removeDc: true,
      bpm: s.bpm,
      rootKey: s.key,
    });

    // Remove leading slash if present for zip relative paths
    const cleanPath = item.destinationPath.startsWith('/')
      ? item.destinationPath.slice(1)
      : item.destinationPath;

    if (zip.file(cleanPath)) throw new Error(`Chemin de fichier en double : ${cleanPath}`);
    zip.file(cleanPath, await wavBlob.arrayBuffer());
    options?.onProgress?.(i + 1, total, s.name);
  }

  return await zip.generateAsync({ type: 'blob' });
}

/**
 * Triggers browser download of a Blob
 */
export function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

