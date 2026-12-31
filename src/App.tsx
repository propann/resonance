import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from './stores/toastStore';
import { Toaster } from './components/Toaster';
import { useResizablePanels } from './hooks/useResizablePanels';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useWorkFolder } from './hooks/useWorkFolder';
import { useUiStore } from './stores/uiStore';
import { useLibraryStore } from './stores/libraryStore';
import { useSampleTargetStore } from './stores/sampleTargetStore';
import { useOp1Store } from './stores/op1Store';
import { activeAudition } from './stores/transportStore';
import { useDebouncedValue } from './hooks/useDebouncedValue';
import { sortLibrary } from './services/librarySorter';
import { hydrateManifestEntries } from './services/libraryManifest';
import { filterAndSortSamples } from './services/sampleFilter';
import {
  cacheBlobUrl,
  cacheBuffer,
  getCachedBlobUrl,
  getCachedBuffer,
} from './services/audioBufferCache';
import { usePatchStore } from './stores/patchStore';
import { SampleItem, SliceRegion } from './types/sample';
import { AppMenuBar } from './components/AppMenuBar';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { SampleTable } from './components/SampleTable';
import { WaveformCanvas } from './components/WaveformCanvas';
import { AtelierColumn } from './components/AtelierColumn';
import { TimbreMap } from './components/TimbreMap';
import { Splitter } from './components/Splitter';
import { AppModals } from './components/AppModals';
import { audioEngine } from './services/audioEngine';
import {
  calculateAudioMetrics,
  classifySample,
  detectPitchAndKey,
} from './services/audioAnalyzer';
import {
  audioBufferToWavBlob,
  triggerFileDownload,
  exportEp133ProjectPack,
  exportMultipleWavsAsZip,
} from './services/audioConverter';
import {
  autoOrganizeLibrary,
  classifySampleForLibrary,
} from './services/proFolderOrganizer';
import {
  getDirectoryForPath,
  writeUniqueFile,
  writeLibraryManifest,
  deleteLibrarySamples,
  readLibraryAudioFile,
  getLastSampleId,
  setLastSampleId,
  type WorkFolderAudioFile,
} from './services/localLibrary';

export default function App() {
  const samples = useLibraryStore((s) => s.samples);
  const setSamples = useLibraryStore((s) => s.setSamples);
  const folders = useLibraryStore((s) => s.folders);
  const selectedSampleId = useLibraryStore((s) => s.selectedSampleId);
  const setSelectedSampleId = useLibraryStore((s) => s.setSelectedSampleId);
  const selectedSampleIds = useLibraryStore((s) => s.selectedSampleIds);
  const setSelectedSampleIds = useLibraryStore((s) => s.setSelectedSampleIds);

  // Dynamic Resizable Windows & Panels
  const {
    sidebarWidth,
    waveformHeight,
    atelierWidth,
    isResizingSidebar,
    isResizingWaveform,
    isResizingAtelier,
    startSidebarResize,
    startWaveformResize,
    startAtelierResize,
  } = useResizablePanels();

  // UI shell state (modal windows, workspace view)
  const modals = useUiStore((s) => s.modals);
  const activeView = useUiStore((s) => s.activeView);
  const openModal = useUiStore((s) => s.openModal);

  // Poll the OP-1 hardware: plugging the machine in disk mode shows up live.
  useEffect(() => useOp1Store.getState().startPolling(), []);
  const closeModal = useUiStore((s) => s.closeModal);
  const setActiveView = useUiStore((s) => s.setActiveView);
  const toggleView = useUiStore((s) => s.toggleView);

  // Which sample the slicer modal acts on.
  const slicerSample = useSampleTargetStore((s) => s.slicer);
  const setSlicerTarget = useSampleTargetStore((s) => s.setSlicerTarget);

  const [pendingCurationFiles, setPendingCurationFiles] = useState<Array<File | WorkFolderAudioFile>>([]);
  const [pendingFilesAlreadyArchived, setPendingFilesAlreadyArchived] = useState(false);
  const [isCuratorProcessing, setIsCuratorProcessing] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  /**
   * Bumped when a sample's audio finishes loading. It is the whole reason the
   * interface notices: the buffer itself lives in the cache, not in `samples`,
   * so nothing else would tell React that a wave is ready to draw.
   */
  const [loadedAudioVersion, setLoadedAudioVersion] = useState(0);
  const [autoLoudnessLeveling, setAutoLoudnessLeveling] = useState<boolean>(
    audioEngine.isAutoLoudnessEnabled()
  );

  const hydrateManifestSamples = (entries: Array<Record<string, unknown>>) => {
    const hydrated = hydrateManifestEntries(entries);
    setSamples((previous) => {
      const byId = new Map(previous.map((sample) => [sample.id, sample]));
      hydrated.forEach((sample) => { if (!byId.has(sample.id)) byId.set(sample.id, sample); });
      return [...byId.values()];
    });
  };

  const {
    libraryRoot,
    libraryName,
    workFolderStatus,
    diskSampleCount,
    diskFolderCounts,
    incomingCount,
    incomingIsPartial,
    failedIncomingCount,
    setFailedIncomingCount,
    adoptExternalRoot,
    chooseLibrary,
    reactivateWorkFolder,
    refreshLibrary,
    cleanEmptyFolders,
    processReception,
  } = useWorkFolder({
    isCuratorOpen: modals.autoCurator,
    isCuratorProcessing,
    onManifestSamples: hydrateManifestSamples,
    onReceptionFilesReady: (files, openCurator) => {
      setPendingFilesAlreadyArchived(true);
      setPendingCurationFiles(files);
      if (openCurator) openModal('autoCurator');
    },
  });

  // Hidden file input: the IMPORTER button and the FICHIER menu open it.
  const menuFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedSampleId || !libraryRoot) return;
    // Read `samples` fresh from the store so this effect fires only on a
    // selection or work-folder change, not on every library mutation.
    const selected = useLibraryStore
      .getState()
      .samples.find((sample) => sample.id === selectedSampleId);
    if (!selected || getCachedBuffer(selected.diskPath ?? '') || selected.audioBuffer || !selected.diskPath) return;
    let cancelled = false;
    const loadSelectedAudio = async () => {
      try {
        // Going back to a sample used to read its file over IPC and decode it
        // again, every time. The cache makes a return trip free, which is what
        // moving through a folder mostly consists of.
        const file = await readLibraryAudioFile(libraryRoot, selected.diskPath!);
        const audioBuffer = await audioEngine.decodeAudioData(await file.arrayBuffer());
        if (cancelled) return;
        cacheBuffer(selected.diskPath!, audioBuffer);
        cacheBlobUrl(selected.diskPath!, URL.createObjectURL(file), file.size);
        // Deliberately NOT written into `samples`.
        //
        // Doing so replaced the array, which invalidated the filtered-and-
        // sorted memo, which re-sorted 283 000 items — 113 ms by date, 374 ms
        // by name — on every single selection. That is what made the playhead
        // jump: it is painted from requestAnimationFrame, and a main thread
        // busy for a third of a second skips it forward instead of advancing
        // it. The buffer reaches the interface through `withLoadedAudio`
        // below, on the one sample that needs it.
        setLoadedAudioVersion((version) => version + 1);
      } catch (error) {
        console.error('Impossible de charger le sample sélectionné depuis le dossier de travail', error);
      }
    };
    void loadSelectedAudio();
    return () => { cancelled = true; };
  }, [selectedSampleId, libraryRoot]);

  // Filters State
  const filterState = useLibraryStore((s) => s.filterState);
  const setFilterState = useLibraryStore((s) => s.setFilterState);

  // The library intentionally starts empty: users import their own source material.

  // Filtered and Sorted Samples list
  // The typed query drives the input; the filter waits for it to settle.
  const searchQuery = useDebouncedValue(filterState.searchQuery, 200);

  const filteredSamples = useMemo(
    () => filterAndSortSamples(samples, folders, filterState, searchQuery),
    [samples, folders, filterState, searchQuery]
  );

  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Subscribe to audio engine playback state changes
  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      setIsPlaying(state.isPlaying);
    });
    return () => unsub();
  }, []);

  /**
   * Hand a sample its decoded audio, from the cache rather than from the list.
   *
   * The buffer is kept outside `samples` on purpose — writing it in replaced
   * the array and re-sorted 283 000 items on every selection. Merging it here
   * costs one object, and only the samples actually being looked at get it.
   */
  const withLoadedAudio = useCallback(
    (sample: SampleItem | null): SampleItem | null => {
      if (!sample?.diskPath || sample.audioBuffer) return sample;
      const buffer = getCachedBuffer(sample.diskPath);
      if (!buffer) return sample;
      const blob = getCachedBlobUrl(sample.diskPath);
      return {
        ...sample,
        audioBuffer: buffer,
        blobUrl: blob?.url || sample.blobUrl,
        size: blob?.size ?? sample.size,
        duration: buffer.duration,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
      };
    },
    // Recomputed when a load lands, which is what makes the buffer appear.
    [loadedAudioVersion]
  );

  const selectedSample = useMemo(
    () =>
      withLoadedAudio(samples.find((s) => s.id === selectedSampleId) || filteredSamples[0] || null),
    [samples, selectedSampleId, filteredSamples, withLoadedAudio]
  );

  // A sample-scoped modal stores a snapshot of its target sample; re-resolve it
  // against the live library so a later disk-decode (audioBuffer) reaches the modal.
  const liveSample = useCallback(
    (snap: SampleItem | null): SampleItem | null =>
      snap ? withLoadedAudio(samples.find((s) => s.id === snap.id) ?? snap) : null,
    [samples, withLoadedAudio]
  );

  // Restore the last-worked sample once the library is populated, and persist
  // the current selection so a fresh launch lands on it.
  const restoredSampleRef = useRef(false);
  useEffect(() => {
    if (restoredSampleRef.current || samples.length === 0 || selectedSampleId) return;
    restoredSampleRef.current = true;
    void getLastSampleId().then((id) => {
      if (id && samples.some((s) => s.id === id)) setSelectedSampleId(id);
    });
  }, [samples, selectedSampleId, setSelectedSampleId]);
  useEffect(() => {
    if (!selectedSampleId) return;
    const t = setTimeout(() => setLastSampleId(selectedSampleId), 600);
    return () => clearTimeout(t);
  }, [selectedSampleId]);

  // The saved rack patches feed the PATCHS menu.
  const refreshPatches = usePatchStore((s) => s.refresh);
  const applyPatch = usePatchStore((s) => s.apply);
  useEffect(() => {
    void refreshPatches();
  }, [refreshPatches]);

  // A loaded patch lands straight in the workshop column's chain: there is no
  // window left to open.
  const handleLoadPatch = useCallback(
    (patchId: string) => void applyPatch(patchId),
    [applyPatch]
  );

  // Master Playback Transport Handlers (Available globally across all screens)
  const handleTogglePlayPause = useCallback(() => {
    // The page you are on owns the space bar: the waveform's zone, a modal's
    // audition… Only with nothing registered does it fall back to the library
    // selection, so one press never starts two sounds.
    const audition = activeAudition();
    if (audition) {
      audition.toggle();
      return;
    }
    const st = audioEngine.getState();
    if (st.isPlaying) {
      audioEngine.pause();
    } else if (selectedSample && selectedSample.audioBuffer) {
      audioEngine.play(selectedSample.audioBuffer, selectedSample.id, selectedSample.loudnessGainDb);
    } else if (filteredSamples.length > 0) {
      const first = filteredSamples[0];
      setSelectedSampleId(first.id);
      if (first.audioBuffer) {
        audioEngine.play(first.audioBuffer, first.id, first.loudnessGainDb);
      }
    }
  }, [selectedSample, filteredSamples]);

  const handlePlayNext = useCallback(() => {
    if (filteredSamples.length === 0) return;
    const idx = filteredSamples.findIndex((s) => s.id === selectedSampleId);
    const nextIdx = (idx + 1) % filteredSamples.length;
    const nextSample = filteredSamples[nextIdx];
    setSelectedSampleId(nextSample.id);
    if (nextSample.audioBuffer) {
      audioEngine.play(nextSample.audioBuffer, nextSample.id, nextSample.loudnessGainDb);
    }
  }, [filteredSamples, selectedSampleId]);

  const handlePlayPrev = useCallback(() => {
    if (filteredSamples.length === 0) return;
    const idx = filteredSamples.findIndex((s) => s.id === selectedSampleId);
    const prevIdx = (idx - 1 + filteredSamples.length) % filteredSamples.length;
    const prevSample = filteredSamples[prevIdx];
    setSelectedSampleId(prevSample.id);
    if (prevSample.audioBuffer) {
      audioEngine.play(prevSample.audioBuffer, prevSample.id, prevSample.loudnessGainDb);
    }
  }, [filteredSamples, selectedSampleId]);

  const handleToggleAutoLoudness = () => {
    const newVal = !autoLoudnessLeveling;
    setAutoLoudnessLeveling(newVal);
    audioEngine.setAutoLoudness(newVal);
  };

  // Escape closes whichever modal is open.
  const closeTopModal = useCallback(() => {
    if (slicerSample) {
      setSlicerTarget(null);
      return;
    }
    const openKey = (Object.keys(modals) as Array<keyof typeof modals>).find((k) => modals[k]);
    if (openKey) closeModal(openKey);
  }, [slicerSample, modals, closeModal]);

  // Global transport & workspace keyboard shortcuts
  useKeyboardShortcuts({
    onCloseTopModal: closeTopModal,
    onTogglePlayPause: handleTogglePlayPause,
    onPlayNext: handlePlayNext,
    onPlayPrev: handlePlayPrev,
    onToggleLoop: () => audioEngine.toggleLoop(),
    onOpenBatchNaming: () => openModal('batchNaming'),
    onReactivateWorkFolder: () => void reactivateWorkFolder(),
    onOpenDocumentation: () => openModal('doc'),
    onToggleView: toggleView,
  });

  // All normal imports enter the curator so originals can be archived and
  // processing/classification uses one single pipeline.
  const handleImportFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setPendingCurationFiles(files);
    openModal('autoCurator');
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    toast.info("Déposez les sons directement dans le dossier de travail : l'application les détecte et les trie automatiquement.");
  };

  const handleToggleFavorite = (sampleId: string) => {
    setSamples((prev) =>
      prev.map((s) => (s.id === sampleId ? { ...s, favorite: !s.favorite } : s))
    );
  };

  /**
   * Deleting used to be a memory-only trick: the sound came back at the next
   * manifest hydrate. It now removes the file and its manifest entry — the
   * same contract as the de-duplication tool — after an explicit confirm.
   */
  const deleteSamplesFromLibrary = async (ids: string[]) => {
    if (ids.length === 0) return;
    const label = ids.length === 1 ? 'ce son' : `${ids.length} sons`;
    if (!window.confirm(`Supprimer ${label} du dossier de travail ? Les fichiers seront perdus.`)) {
      return;
    }
    const doomed = useLibraryStore.getState().samples.filter((s) => ids.includes(s.id));
    const diskPaths = doomed.map((s) => s.diskPath).filter((p): p is string => !!p);
    setSamples((prev) => prev.filter((s) => !ids.includes(s.id)));
    setSelectedSampleIds((prev) => prev.filter((id) => !ids.includes(id)));
    if (selectedSampleId && ids.includes(selectedSampleId)) setSelectedSampleId(null);
    if (!libraryRoot || diskPaths.length === 0) return;
    try {
      await deleteLibrarySamples(libraryRoot, diskPaths);
      await refreshLibrary();
    } catch (error) {
      console.error('Suppression impossible', error);
      toast.error("Le fichier n'a pas pu être supprimé du dossier de travail.");
      await refreshLibrary();
    }
  };

  const handleDeleteSample = (sampleId: string) => {
    void deleteSamplesFromLibrary([sampleId]);
  };

  const handleDeleteSelectedSamples = () => {
    void deleteSamplesFromLibrary(selectedSampleIds);
  };

  /**
   * Sorting pass on disk: every sound moves to the folder the current rules
   * place it in — the drums still loose in 01_DRUMS, and anything an earlier
   * pass filed elsewhere. Files are moved, never rewritten, so no audio is
   * re-encoded. A sound nobody can name stays exactly where it is.
   */
  const handleAutoOrganizeLibrary = async () => {
    const { organizedSamples } = autoOrganizeLibrary(samples);
    setSamples(organizedSamples);
    if (!libraryRoot) return;
    try {
      // A large library takes a couple of minutes: report each quarter rather
      // than leave the pass looking stuck.
      let nextMark = 0.25;
      const result = await sortLibrary(libraryRoot, {
        onProgress: (done, total) => {
          if (total < 5000 || done / total < nextMark) return;
          toast.info(`Rangement en cours : ${Math.round(nextMark * 100)} %…`);
          nextMark += 0.25;
        },
      });

      const { moved, renamed, skipped, failed } = result;
      if (moved === 0) {
        toast.info('Tri à jour : aucun son à déplacer.');
      } else {
        const top = Object.entries(result.perMove)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([move, count]) => `${count} vers ${move.split(' -> ')[1].split('/').pop()}`)
          .join(', ');
        toast.success(`${moved.toLocaleString('fr-FR')} son(s) rangé(s) — ${top}.`);
      }
      if (renamed > 0) {
        toast.info(`${renamed} son(s) renommé(s) : le dossier avait déjà ce nom, rien n'a été écrasé.`);
      }
      if (skipped > 0) {
        toast.info(`${skipped.toLocaleString('fr-FR')} son(s) laissé(s) en place : leur nom ne dit rien.`);
      }
      if (failed > 0) toast.error(`${failed} fichier(s) n'ont pas pu être déplacés.`);
      await refreshLibrary();
    } catch (error) {
      console.error('Rangement de la bibliothèque impossible', error);
      toast.error('Impossible de ranger la bibliothèque.');
    }
  };

  const handleApplyCuration = (curatedSamples: SampleItem[]) => {
    setSamples((current) => {
      const curatedIds = new Set(curatedSamples.map((sample) => sample.id));
      return [...curatedSamples, ...current.filter((sample) => !curatedIds.has(sample.id))];
    });
  };

  const handleExportEp133Pack = async () => {
    if (samples.length === 0) {
      toast.info('Aucun sample dans la bibliothèque à exporter.');
      return;
    }
    try {
      const zipBlob = await exportEp133ProjectPack(samples, {
        useMono: true,
        loudnessMatch: true,
      });
      triggerFileDownload(zipBlob, `Resonance_EP133_KO_II_Pack_${Date.now().toString(36)}.zip`);
    } catch (err) {
      console.error('Erreur export EP-133:', err);
      toast.error("Une erreur est survenue lors de l'exportation du pack EP-133.");
    }
  };

  const handleExportZip = async () => {
    const targetSamples =
      selectedSampleIds.length > 0
        ? samples.filter((s) => selectedSampleIds.includes(s.id))
        : filteredSamples;

    if (targetSamples.length === 0) {
      toast.info('Aucun sample à exporter.');
      return;
    }

    try {
      const itemsToExport = targetSamples.map((s) => ({
        sample: s,
        destinationPath: `${s.category === 'loop' ? 'Loops' : `${s.type.toUpperCase()}S`}/${s.name}.wav`,
      }));
      const zipBlob = await exportMultipleWavsAsZip(itemsToExport);
      triggerFileDownload(zipBlob, `Resonance_Selection_${Date.now().toString(36)}.zip`);
    } catch (err) {
      console.error('Erreur export ZIP:', err);
      toast.error("Une erreur est survenue lors de l'exportation ZIP.");
    }
  };

  const handleUpdateSampleSlices = (sampleId: string, newSlices: SliceRegion[]) => {
    setSamples((prev) =>
      prev.map((s) =>
        s.id === sampleId
          ? {
              ...s,
              slices: newSlices,
              isMultiSound: newSlices.length > 1,
            }
          : s
      )
    );
  };

  const handleAddExtractedSamples = (
    extracted: Array<{ fileName: string; blob: Blob; audioBuffer: AudioBuffer; duration: number }>
  ) => {
    const newItems: SampleItem[] = extracted.map((ex, i) => {
      const metrics = calculateAudioMetrics(ex.audioBuffer);
      const pitchKey = detectPitchAndKey(ex.audioBuffer);
      const classification = classifySample(ex.audioBuffer, ex.fileName, metrics, 0);

      return {
        id: `extracted-${Date.now().toString(36)}-${i}`,
        name: ex.fileName.replace(/\.[^/.]+$/, ''),
        originalFileName: ex.fileName,
        format: 'wav',
        size: ex.blob.size,
        duration: ex.duration,
        sampleRate: ex.audioBuffer.sampleRate,
        bitDepth: 24,
        channels: ex.audioBuffer.numberOfChannels,
        type: classification.type,
        category: 'one-shot',
        genre: 'Universal / Multi-Genre',
        isLoop: false,
        lufs: metrics.lufs,
        loudnessGainDb: 0,
        key: pitchKey?.keyString,
        tags: [...classification.tags, 'extracted-slice'],
        folderId: 'f-drums',
        folderPath: '/Extracted_Slices',
        favorite: false,
        rating: 4,
        spectralCentroid: metrics.spectralCentroid,
        dynamicRangeDb: metrics.dynamicRangeDb,
        peakDb: metrics.peakDb,
        rmsDb: metrics.rmsDb,
        zeroCrossingRate: metrics.zeroCrossingRate,
        slices: [],
        blobUrl: URL.createObjectURL(ex.blob),
        audioBuffer: ex.audioBuffer,
        dateAdded: Date.now(),
        isMultiSound: false,
      };
    });

    setSamples((prev) => [...newItems, ...prev]);
    if (newItems.length > 0) {
      setSelectedSampleId(newItems[0].id);
      audioEngine.play(newItems[0].audioBuffer!, newItems[0].id, 0);
    }
  };

  const handleApplyBatchRename = (updatedSamples: SampleItem[]) => {
    setSamples(updatedSamples);
  };

  /**
   * Write a finished OP-1 patch where the device expects it. The folder is one
   * of the ones the library creates at startup, so it is always there.
   */
  const handleSaveOp1Kit = async (name: string, aiff: Blob) => {
    if (!libraryRoot) {
      toast.info('Connecte le dossier de travail pour enregistrer le kit.');
      return;
    }
    try {
      const directory = await getDirectoryForPath(libraryRoot, '/03_HARDWARE/OP-1_DRUM_PATCHES');
      const fileName = await writeUniqueFile(directory, `${name}.aif`, aiff);
      await writeLibraryManifest(libraryRoot, [
        {
          path: '/03_HARDWARE/OP-1_DRUM_PATCHES',
          fileName,
          name,
          type: 'multi-sound',
          category: 'multi-sound',
          format: 'op-1-aiff',
        },
      ]);
      toast.success(`Patch OP-1 écrit : 03_HARDWARE/OP-1_DRUM_PATCHES/${fileName}`);
    } catch (error) {
      console.error('Écriture du patch OP-1 impossible', error);
      toast.error("Le patch OP-1 n'a pas pu être écrit sur le disque.");
    }
  };

  const handleSaveProcessedAsNew = async (newSample: SampleItem) => {
    setSamples((prev) => [newSample, ...prev]);
    setSelectedSampleId(newSample.id);
    if (newSample.audioBuffer) {
      audioEngine.play(newSample.audioBuffer, newSample.id, newSample.loudnessGainDb);
    }
    if (!libraryRoot || !newSample.audioBuffer) return;
    try {
      const folder = classifySampleForLibrary(newSample);
      const directory = await getDirectoryForPath(libraryRoot, folder.folderPath);
      const blob = audioBufferToWavBlob(newSample.audioBuffer, { bitDepth: 24, normalize: false });
      const fileName = await writeUniqueFile(directory, `${newSample.name}.wav`, blob);
      await writeLibraryManifest(libraryRoot, [{
        name: newSample.name,
        fileName,
        originalName: newSample.originalFileName,
        path: folder.folderPath,
        type: newSample.type,
        category: folder.category,
        bpm: newSample.bpm,
        key: newSample.key,
        tags: newSample.tags,
        duration: newSample.duration,
        sampleRate: newSample.sampleRate,
        bitDepth: 24,
        format: 'wav',
        derivedFrom: newSample.id,
        processing: 'dsp-rack',
      }]);
      await refreshLibrary();
    } catch (error) {
      console.error('Impossible de sauvegarder le rendu DSP dans la bibliothèque', error);
      toast.error("Le rendu DSP est visible dans l'application mais n'a pas pu être écrit dans le dossier de travail.");
    }
  };

  const handleToggleSelectSample = (sampleId: string) => {
    setSelectedSampleIds((prev) =>
      prev.includes(sampleId) ? prev.filter((id) => id !== sampleId) : [...prev, sampleId]
    );
  };

  const handleSelectAllSamples = (selectAll: boolean) => {
    if (selectAll) {
      setSelectedSampleIds(filteredSamples.map((s) => s.id));
    } else {
      setSelectedSampleIds([]);
    }
  };

  return (
    <div
      id="app-root-container"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex flex-col h-screen w-screen bg-[#0A0A0B] text-[#EDEDEE] overflow-hidden font-sans relative antialiased"
    >
      {/* Hidden File Inputs for Menu Bar Actions */}
      <input
        ref={menuFileInputRef}
        type="file"
        multiple
        accept="audio/*,.wav,.mp3,.ogg,.flac,.aiff,.aif,.webm,.m4a"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleImportFiles(e.target.files);
          }
        }}
        className="hidden"
      />

      {/* Drag & Drop Fullscreen Overlay */}
      {isDraggingOver && (
        <div className="absolute inset-0 z-50 bg-[#0A0A0B]/90 backdrop-blur-md border-2 border-dashed border-[#00F0FF] flex flex-col items-center justify-center pointer-events-none animate-in fade-in">
          <div className="w-16 h-16 rounded-xl bg-[#00F0FF]/10 border border-[#00F0FF]/30 flex items-center justify-center text-[#00F0FF] mb-4 animate-bounce">
            <span className="text-3xl font-extrabold">+</span>
          </div>
          <h2 className="text-lg font-bold text-[#EDEDEE] tracking-tight">Utilisez le dossier de travail</h2>
          <p className="text-xs font-mono text-[#00F0FF] mt-1">
            Déposez vos sons dans le dossier connecté : Resonance les détecte et les classe automatiquement.
          </p>
        </div>
      )}

      {/* 1. TOP CLASSIC DAW MENU BAR */}
      <AppMenuBar
        onChooseLibrary={chooseLibrary}
        onProcessReception={libraryRoot ? processReception : undefined}
        onRefreshLibrary={libraryRoot ? refreshLibrary : undefined}
        onCleanEmptyFolders={libraryRoot ? cleanEmptyFolders : undefined}
        onAutoOrganizeLibrary={libraryRoot ? handleAutoOrganizeLibrary : undefined}
        isBackgroundProcessing={isCuratorProcessing}
        libraryName={libraryName}
        onOpenEp133Export={handleExportEp133Pack}
        onSelectAll={() => handleSelectAllSamples(true)}
        onDeselectAll={() => handleSelectAllSamples(false)}
        onDeleteSelected={handleDeleteSelectedSamples}
        onExportZip={handleExportZip}
        autoLoudnessLeveling={autoLoudnessLeveling}
        onToggleAutoLoudness={handleToggleAutoLoudness}
        activeView={activeView}
        onViewChange={setActiveView}
        onLoadPatch={(patchId) => void handleLoadPatch(patchId)}
      />

      {/* 2. COMPACT HEADER */}
      <Header
        searchQuery={filterState.searchQuery}
        onSearchChange={(q) => setFilterState((prev) => ({ ...prev, searchQuery: q }))}
        onReactivateWorkFolder={() => void reactivateWorkFolder()}
        workFolderName={libraryName}
        workFolderStatus={workFolderStatus}
        incomingCount={incomingCount}
        incomingIsPartial={incomingIsPartial}
        failedIncomingCount={failedIncomingCount}
        onImportFiles={() => menuFileInputRef.current?.click()}
        isPlaying={isPlaying}
        onTogglePlayPause={handleTogglePlayPause}
        onPlayNext={handlePlayNext}
        onPlayPrev={handlePlayPrev}
        currentSampleName={selectedSample?.name}
        samplesCount={Math.max(samples.length, diskSampleCount)}
      />

      {/* 3. MAIN WORKSPACE WITH RESIZABLE SPLITTERS */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Sidebar */}
        <Sidebar
          width={sidebarWidth}
          folders={folders}
          samples={samples}
          filterState={filterState}
          onFilterChange={(newF) => setFilterState((prev) => ({ ...prev, ...newF }))}
          activeView={activeView}
          onViewChange={setActiveView}
          physicalSampleCount={diskSampleCount}
          diskFolderCounts={diskFolderCounts}
        />

        {/* Vertical Splitter Handle (Resize Sidebar Width with Mouse Drag) */}
        <Splitter
          orientation="vertical"
          onResizeStart={startSidebarResize}
          isResizing={isResizingSidebar}
          title="Glisser pour redimensionner la barre latérale"
        />

        {/* Center Content Pane */}
        <main className="flex-1 flex flex-col p-2.5 overflow-hidden gap-2 bg-[#060609] min-w-0">
          {activeView === 'library' ? (
            <>
              {/* Top Waveform Visualizer with Compact Transport Bar on Top & Draggable Markers */}
              {selectedSample ? (
                <WaveformCanvas
                  height={waveformHeight}
                  sample={selectedSample}
                  onUpdateSlices={handleUpdateSampleSlices}
                  onAddExtractedSamples={handleAddExtractedSamples}
                  onNextSample={() => {
                    if (filteredSamples.length > 0) {
                      const idx = filteredSamples.findIndex((s) => s.id === selectedSampleId);
                      const next = filteredSamples[(idx + 1) % filteredSamples.length];
                      setSelectedSampleId(next.id);
                      if (next.audioBuffer) audioEngine.play(next.audioBuffer, next.id, next.loudnessGainDb);
                    }
                  }}
                  onPrevSample={() => {
                    if (filteredSamples.length > 0) {
                      const idx = filteredSamples.findIndex((s) => s.id === selectedSampleId);
                      const prev = filteredSamples[(idx - 1 + filteredSamples.length) % filteredSamples.length];
                      setSelectedSampleId(prev.id);
                      if (prev.audioBuffer) audioEngine.play(prev.audioBuffer, prev.id, prev.loudnessGainDb);
                    }
                  }}
                />
              ) : (
                <div className="h-20 bg-[#0E0E14] border-2 border-[#1E1E26] flex flex-col items-center justify-center gap-1 text-[10px] font-pixel text-[#A6A6B5] pixel-box">
                  <span>AUCUN SAMPLE SÉLECTIONNÉ</span>
                  <span className="text-[10px] font-mono text-[#5A5A68]">
                    ESPACE écouter · ↑ ↓ parcourir · F2 carte timbrale · F1 aide
                  </span>
                </div>
              )}

              {/* Horizontal Splitter Handle (Resize Waveform Height with Mouse Drag) */}
              <Splitter
                orientation="horizontal"
                onResizeStart={startWaveformResize}
                isResizing={isResizingWaveform}
                title="Glisser pour redimensionner la hauteur de la forme d'onde"
              />

              {/* Spreadsheet Resizable Sample Table */}
              <SampleTable
                samples={filteredSamples}
                selectedSampleId={selectedSampleId}
                onSelectSample={(s) => setSelectedSampleId(s.id)}
                onToggleFavorite={handleToggleFavorite}
                onDeleteSample={handleDeleteSample}
                filterState={filterState}
                onFilterChange={(newF) => setFilterState((prev) => ({ ...prev, ...newF }))}
                selectedSampleIds={selectedSampleIds}
                onToggleSelectSample={handleToggleSelectSample}
                onSelectAllSamples={handleSelectAllSamples}
                onChooseFolder={chooseLibrary}
                onImport={() => menuFileInputRef.current?.click()}
              />
            </>
          ) : (
            /* 2D Timbre Galaxy View */
            <TimbreMap
              samples={filteredSamples}
              selectedSampleId={selectedSampleId}
              onSelectSample={(s) => setSelectedSampleId(s.id)}
            />
          )}
        </main>

        {/* Vertical splitter for the workshop column */}
        <Splitter
          orientation="vertical"
          onResizeStart={startAtelierResize}
          isResizing={isResizingAtelier}
          title="Glisser pour redimensionner l'atelier"
        />

        {/* Workshop column: effects, engines, patches, slicing, OP-1 kit */}
        <aside style={{ width: atelierWidth }} className="flex-shrink-0 overflow-hidden">
          <AtelierColumn
            sample={selectedSample}
            onSaveAsNewSample={handleSaveProcessedAsNew}
            onClearSample={() => setSelectedSampleId(null)}
            onSaveOp1Kit={handleSaveOp1Kit}
            onOpenSlicer={(s) => setSlicerTarget(s)}
          />
        </aside>
      </div>

      <AppModals
        samples={samples}
        filteredSamples={filteredSamples}
        selectedSample={selectedSample}
        selectedSampleIds={selectedSampleIds}
        liveSample={liveSample}
        slicerSample={slicerSample}
        setSlicerTarget={setSlicerTarget}
        libraryRoot={libraryRoot}
        libraryName={libraryName}
        adoptExternalRoot={adoptExternalRoot}
        refreshLibrary={refreshLibrary}
        pendingCurationFiles={pendingCurationFiles}
        pendingFilesAlreadyArchived={pendingFilesAlreadyArchived}
        onInitialFilesHandled={() => {
          setPendingCurationFiles([]);
          setPendingFilesAlreadyArchived(false);
        }}
        onProcessingChange={setIsCuratorProcessing}
        onQueueResult={({ errors }) => setFailedIncomingCount(errors)}
        onApplyCuration={handleApplyCuration}
        onUpdateSampleSlices={handleUpdateSampleSlices}
        onExtractSlicesToLibrary={(extracted) => setSamples((prev) => [...extracted, ...prev])}
        onImportNewSamples={(newS) => {
          setSamples((prev) => [...newS, ...prev]);
          if (newS.length > 0) setSelectedSampleId(newS[0].id);
        }}
        onSaveRecordedSample={(newS) => void handleSaveProcessedAsNew(newS)}
        onSaveOp1Kit={handleSaveOp1Kit}
        onApplyBatchRename={handleApplyBatchRename}
      />

      <Toaster />
    </div>
  );
}
