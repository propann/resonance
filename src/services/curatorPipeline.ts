/**
 * « Ranger », sans interface (D02) : préparer un son (nom, dossier, volume,
 * format), puis l'écrire, le relire, le noter au catalogue et seulement
 * ensuite mettre l'original de côté.
 */
import type { MusicGenre, SampleCategory, SampleItem, SampleType } from '../types/sample';
import type { AnalysisResult } from './analysisWorker';
import { assignEp133Slot, classifyGenre, generateEnrichedTags } from './audioAnalyzer';
import { audioBufferToWavBlob } from './audioConverter';
import { TARGET_LUFS_ONE_SHOT } from './audioTargets';
import {
  acquireLibraryMutation, getDirectoryForPath, getLibraryContentHashes, getProcessedSourceFingerprints, hashFileContent,
  readLibraryFileBlob, releaseLibraryMutation, reserveUniqueFileName, retireWorkFolderSources, runWithConcurrency,
  writeFileAt, writeLibraryManifest, type DirectoryHandle,
} from './localLibrary';
import { classifySampleForLibrary } from './proFolderOrganizer';
import { DEFAULT_NAMING_CONFIG, deriveSourceName, generateStandardSampleName, type NamingConventionConfig, type NamingConventionPreset } from './sampleNamingConvention';

/** Destination files written at once. */
const WRITE_CONCURRENCY = 6;

export interface CuratorItem {
  id: string;
  source: 'upload' | 'library';
  file?: File;
  originalName: string;
  cleanName: string;
  status: 'pending' | 'analyzing' | 'ready' | 'error';
  progress: number;
  audioBuffer?: AudioBuffer;
  duration: number;
  sampleRate: number;
  bitDepth: number;
  channels: number;
  bpm?: number;
  key?: string;
  pitchHz?: number;
  type: SampleType;
  category: SampleCategory;
  isLoop: boolean;
  loopBars?: number;
  genre: MusicGenre;
  tags: string[];
  timbralTags: string[];
  lufs: number;
  gainAdjustmentDb: number;
  targetFolderPath: string;
  targetFolderId: string;
  ep133Slot?: number;
  errorMessage?: string;
  sampleItem?: SampleItem;
  archivedToReception?: boolean;
  sourcePath?: string;
  isOp1Patch?: boolean;
}

export interface CurationSettings {
  targetFormat: '24b48k' | '16b44k';
  /** Volume des boucles ; les sons seuls suivent CONVENTION.md. */
  targetLufs: number;
  loudnessMatch: boolean;
  trimSilence: boolean;
  namingPreset: NamingConventionPreset;
  prefix: string;
}

/** Tout ce qu'un son analysé devient une fois rangé, sans rien écrire. */
export function curateSample(
  item: Pick<CuratorItem, 'id' | 'originalName' | 'sourcePath'>,
  buffer: AudioBuffer,
  isOp1Patch: boolean,
  analysis: AnalysisResult,
  index: number,
  settings: CurationSettings
): { item: Partial<CuratorItem>; encodeMs: number } {
  const { metrics, pitchKey, loopAnalysis, slices, classification, timbralTags } =
    analysis;
  const detectedBpm = analysis.bpm;

  // An OP-1 patch is a kit whatever the audio looks like, so its type is
  // decided here rather than by the classifier — and the two things that
  // read the type have to be worked out again from it.
  const sampleType = isOp1Patch ? 'multi-sound' : classification.type;
  const genre = isOp1Patch
    ? classifyGenre(sampleType, detectedBpm, metrics, item.originalName)
    : analysis.genre;
  const ep133Slot = isOp1Patch
    ? assignEp133Slot(sampleType, loopAnalysis.isLoop, index)
    : analysis.ep133Slot;
  const enrichedTags = generateEnrichedTags(
    {
      type: sampleType,
      category: isOp1Patch ? 'multi-sound' : loopAnalysis.isLoop ? 'loop' : 'one-shot',
      isLoop: isOp1Patch ? false : loopAnalysis.isLoop,
      key: pitchKey?.keyString,
      bpm: detectedBpm || loopAnalysis.bpm,
      loopBars: loopAnalysis.loopBars,
      genre,
      tags: [...classification.tags, ...timbralTags, ...(isOp1Patch ? ['op-1', 'op1-drum-patch', '24-pad'] : [])],
      ep133Slot,
      sampleRate: settings.targetFormat === '24b48k' ? 48000 : 44100,
      bitDepth: settings.targetFormat === '24b48k' ? 24 : 16,
    },
    buffer
  );

  // 8. Clean Standard Name Generation
  const namingConfig: NamingConventionConfig = {
    ...DEFAULT_NAMING_CONFIG,
    preset: settings.namingPreset,
    prefix: settings.prefix,
    includeKey: true,
    includeBpm: true,
    includeCategory: true,
    includeSpecs: true,
    includeSlot: false,
  };

  const targetBitDepth = settings.targetFormat === '24b48k' ? 24 : 16;
  const targetSampleRate = settings.targetFormat === '24b48k' ? 48000 : 44100;

  const curated: SampleItem = {
    id: item.id,
    // A source called "1-001_01" says nothing: fall back to its pack
    // folder, then to its timbre, so the library does not fill up with
    // AZ_808_01, AZ_808_01_2, AZ_808_01_3…
    name: deriveSourceName(item.originalName, item.sourcePath, {
      tags: [...classification.tags, ...timbralTags],
    }),
    originalFileName: item.originalName,
    format: isOp1Patch ? 'aiff' : 'wav',
    size: 0,
    duration: buffer.duration,
    sampleRate: targetSampleRate,
    bitDepth: targetBitDepth,
    channels: buffer.numberOfChannels,
    bpm: detectedBpm || loopAnalysis.bpm,
    key: pitchKey?.keyString,
    pitchHz: pitchKey?.pitchHz,
    type: sampleType,
    category: isOp1Patch ? 'multi-sound' : loopAnalysis.isLoop ? 'loop' : 'one-shot',
    isLoop: isOp1Patch ? false : loopAnalysis.isLoop,
    loopBars: loopAnalysis.loopBars,
    genre,
    tags: enrichedTags,
    folderId: 'f-drums',
    folderPath: '/01_DRUMS',
    favorite: false,
    rating: 0,
    spectralCentroid: metrics.spectralCentroid,
    dynamicRangeDb: metrics.dynamicRangeDb,
    peakDb: metrics.peakDb,
    rmsDb: metrics.rmsDb,
    lufs: metrics.lufs,
    loudnessGainDb: metrics.loudnessGainDb,
    zeroCrossingRate: metrics.zeroCrossingRate,
    slices,
    blobUrl: '',
    dateAdded: Date.now(),
    ep133Slot,
  };

  const standardCleanName = generateStandardSampleName(curated, namingConfig, index);

  // 9. Clean Target Folder
  const folderInfo = isOp1Patch
    ? { folderPath: '/03_HARDWARE/OP-1_DRUM_PATCHES', folderId: 'f-op1-patches', category: 'multi-sound' as const }
    : classifySampleForLibrary(curated);

  // 10. Generate Final Standardized WAV Blob
  const encodeStart = performance.now();
  const wavBlob = audioBufferToWavBlob(buffer, {
    bitDepth: targetBitDepth,
    sampleRate: targetSampleRate,
    normalize: true,
    loudnessMatch: settings.loudnessMatch,
    targetLufs: loopAnalysis.isLoop ? settings.targetLufs : TARGET_LUFS_ONE_SHOT,
    trimSilence: settings.trimSilence,
  });

  const encodeMs = performance.now() - encodeStart;
  const blobUrl = URL.createObjectURL(wavBlob);

  const finalSampleItem: SampleItem = {
    ...curated,
    name: isOp1Patch ? `OP1_${standardCleanName}` : standardCleanName,
    size: wavBlob.size,
    blobUrl,
    audioBuffer: buffer,
    folderPath: folderInfo.folderPath,
    folderId: folderInfo.folderId,
  };

  return {
    encodeMs,
    item: {
      status: 'ready',
      progress: 100,
      cleanName: finalSampleItem.name,
      bpm: detectedBpm || loopAnalysis.bpm,
      key: pitchKey?.keyString,
      pitchHz: pitchKey?.pitchHz,
      type: sampleType,
      category: curated.category,
      isLoop: isOp1Patch ? false : loopAnalysis.isLoop,
      loopBars: loopAnalysis.loopBars,
      genre: genre,
      tags: enrichedTags,
      timbralTags: timbralTags,
      lufs: metrics.lufs,
      gainAdjustmentDb: metrics.loudnessGainDb,
      targetFolderPath: folderInfo.folderPath,
      targetFolderId: folderInfo.folderId,
      ep133Slot: ep133Slot,
      sampleItem: finalSampleItem,
      isOp1Patch: isOp1Patch,
    },
  };
}

export interface TransferResult {
  written: number;
  /** Originaux sortis de la réception et gardés dans _MANIFEST/masters. */
  removedCount: number;
  duplicatesSkipped: number;
}

/** Écrit les sons préparés dans la bibliothèque, sous le verrou commun. */
export async function transferCuratedItems(root: DirectoryHandle, items: CuratorItem[]): Promise<TransferResult> {
  const mutationLease = await acquireLibraryMutation(root);
  try {
    const processedFingerprints = await getProcessedSourceFingerprints(root);
    const knownContentHashes = await getLibraryContentHashes(root);
    const transferredSourceFiles = new Map<string, { sha: string; identicalCopy: boolean }>();
    const pendingManifest: Array<Record<string, unknown>> = [];
    const pendingWrites: Array<{ relPath: string; blob: Blob; sha: string }> = [];
    let duplicatesSkipped = 0;
    const transferStart = performance.now();
    // The destination listings are deliberately NOT reset here.
    //
    // They used to be, to start each batch from a fresh view of the folder.
    // That cost a full `readDir` of every destination the batch touched, and
    // 01_KICKS now holds 39 620 files: over IPC that listing was taking some
    // twenty seconds per batch, dwarfing everything else in the transfer and
    // growing with the library.
    //
    // Nothing is lost by keeping it. The cache learns every name as it is
    // reserved, so our own writes stay accounted for, and `uniqueFileName`
    // confirms the one name it settles on with a `stat` before using it —
    // which is what actually guards against a file appearing behind our
    // back, not the wholesale reset.
    let hashMs = 0;
    let writeMs = 0;
    let blobMs = 0;
    let done = 0;
    let lastTick = performance.now();
    for (const item of items) {
      // Progress heartbeat: a transfer that crawls is otherwise a black box.
      if (performance.now() - lastTick > 5000) {
        lastTick = performance.now();
        console.info(
          `[curator] transfert ${done}/${items.length} — ` +
            `${((performance.now() - transferStart) / 1000).toFixed(1)} s ` +
            `(hachage ${Math.round(hashMs)} ms, blob ${Math.round(blobMs)} ms, écriture ${Math.round(writeMs)} ms)`
        );
      }
      done++;
      const sourceFingerprint = item.sourcePath && item.file
        ? `${item.sourcePath}:${item.file.size}:${item.file.lastModified}`
        : undefined;
      if (sourceFingerprint && processedFingerprints.has(sourceFingerprint)) {
        duplicatesSkipped++;
        // A manifest reference is not proof the actual output still exists.
        // Keep the duplicate source for review rather than deleting it.
        continue;
      }
      // Same bytes as a source already recorded: preserve the duplicate
      // for inspection; do not write another output or delete the only copy.
      const hashStart = performance.now();
      const contentHash = item.file ? await hashFileContent(item.file) : undefined;
      hashMs += performance.now() - hashStart;
      if (contentHash && knownContentHashes.has(contentHash)) {
        duplicatesSkipped++;
        continue;
      }
      const targetDirectory = await getDirectoryForPath(root, item.targetFolderPath);

      const blobStart = performance.now();
      const sourceBlob = item.isOp1Patch && item.file
        ? item.file
        : await fetch(item.sampleItem!.blobUrl).then((response) => response.blob());
      blobMs += performance.now() - blobStart;
      const extension = item.isOp1Patch ? '.aif' : '.wav';
      const filename = `${item.sampleItem!.name.replace(/\.(wav|aif|aiff)$/i, '')}${extension}`;
      // Name claimed now, bytes written later: the writes go out in parallel
      // once every destination is decided.
      const writtenFileName = await reserveUniqueFileName(targetDirectory, filename, root);
      const outputHash = await hashFileContent(sourceBlob);
      if (!outputHash) throw new Error('Impossible de vérifier le contenu de sortie : source conservée.');
      pendingWrites.push({ relPath: `${targetDirectory}/${writtenFileName}`, blob: sourceBlob, sha: outputHash });
      const manifestItem: Record<string, unknown> = {
        name: item.sampleItem!.name,
        fileName: writtenFileName,
        originalName: item.originalName,
        path: item.targetFolderPath,
        type: item.type,
        category: item.category,
        bpm: item.bpm,
        key: item.key,
        tags: item.tags,
        duration: item.duration,
        // Le fichier écrit, pas la source : un export en 48 kHz se dit 48 kHz.
        sampleRate: item.isOp1Patch ? item.sampleRate : item.sampleItem!.sampleRate,
        bitDepth: item.isOp1Patch ? item.bitDepth : item.sampleItem!.bitDepth,
        channels: item.channels,
        format: item.isOp1Patch ? 'op-1-aiff' : 'wav',
        sourceFingerprint,
        contentHash,
        outputContentHash: outputHash,
      };
      // Collected, then committed once for the whole batch: rewriting the
      // full manifest per file made every batch slower as the library grew.
      pendingManifest.push(manifestItem);
      if (sourceFingerprint) processedFingerprints.add(sourceFingerprint);
      if (contentHash) knownContentHashes.add(contentHash);
      if (item.sourcePath && contentHash) {
        transferredSourceFiles.set(item.sourcePath, { sha: contentHash, identicalCopy: outputHash === contentHash });
      }
    }
    // Writes overlap: one file at a time spent its life waiting on the disk.
    const writeStart = performance.now();
    await runWithConcurrency(pendingWrites, WRITE_CONCURRENCY, async (write) => {
      await writeFileAt(write.relPath, write.blob, root);
      const verified = await hashFileContent(await readLibraryFileBlob(write.relPath, root));
      if (verified !== write.sha) throw new Error('Empreinte de sortie incorrecte : sources conservées.');
    });
    writeMs = performance.now() - writeStart;

    // The sources only go once their destination *and* the manifest are on
    // disk — that order is the guarantee the working folder never loses a
    // sound.
    if (pendingManifest.length > 0) await writeLibraryManifest(root, pendingManifest, mutationLease);
    const removedCount = await retireWorkFolderSources(root, transferredSourceFiles);
    const written = items.length - duplicatesSkipped;
    console.info(
      `[curator] transfert de ${written} son(s) en ${((performance.now() - transferStart) / 1000).toFixed(1)} s ` +
        `(hachage ${Math.round(hashMs)} ms, blob ${Math.round(blobMs)} ms, écriture ${Math.round(writeMs)} ms)`
    );
    return { written, removedCount, duplicatesSkipped };
  } finally {
    await releaseLibraryMutation(mutationLease);
  }
}
