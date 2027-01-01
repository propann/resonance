import React, { lazy, Suspense } from 'react';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import type { SampleItem, SliceRegion } from '../types/sample';
import type { DirectoryHandle, WorkFolderAudioFile } from '../services/localLibrary';
import { useUiStore } from '../stores/uiStore';
import { AudioRecorderModal } from './AudioRecorderModal';

// Toujours monté (il range en arrière-plan), mais chargé après la fenêtre.
const AutoCuratorModal = lazy(() => import('./AutoCuratorModal').then((m) => ({ default: m.AutoCuratorModal })));
const AutoSlicerModal = lazy(() => import('./AutoSlicerModal').then((m) => ({ default: m.AutoSlicerModal })));
const BatchConverterModal = lazy(() => import('./BatchConverterModal').then((m) => ({ default: m.BatchConverterModal })));
const BatchNamingModal = lazy(() => import('./BatchNamingModal').then((m) => ({ default: m.BatchNamingModal })));
const DocumentationModal = lazy(() => import('./DocumentationModal').then((m) => ({ default: m.DocumentationModal })));
const KeyboardShortcutsModal = lazy(() => import('./KeyboardShortcutsModal').then((m) => ({ default: m.KeyboardShortcutsModal })));
const MarketBenchmarkModal = lazy(() => import('./MarketBenchmarkModal').then((m) => ({ default: m.MarketBenchmarkModal })));
const Op1KitBuilderModal = lazy(() => import('./Op1KitBuilderModal').then((m) => ({ default: m.Op1KitBuilderModal })));
const SynthKitBuilderModal = lazy(() => import('./SynthKitBuilderModal').then((m) => ({ default: m.SynthKitBuilderModal })));
const EnginesPage = lazy(() => import('./EnginesPage').then((m) => ({ default: m.EnginesPage })));
const LibraryDedupeModal = lazy(() => import('./LibraryDedupeModal').then((m) => ({ default: m.LibraryDedupeModal })));
const PatchesModal = lazy(() => import('./PatchesModal').then((m) => ({ default: m.PatchesModal })));

/**
 * Mounts a lazily-loaded modal only while it is open, so its chunk is fetched
 * on first use instead of at startup. Modals that must keep working while
 * closed (the auto-curator's background transfer, the recorder's mic
 * teardown) stay mounted.
 */
const LazyModal: React.FC<{ open: boolean; children: React.ReactNode }> = ({ open, children }) =>
  open ? <Suspense fallback={null}>{children}</Suspense> : null;

export interface AppModalsProps {
  /** The whole library, as the modals see it. */
  samples: SampleItem[];
  resolveAudio: SampleAudioResolver;
  /** The filtered view, for the converter's "selection or view" rule. */
  filteredSamples: SampleItem[];
  selectedSample: SampleItem | null;
  selectedSampleIds: string[];
  /** Resolves a slicer target against the live library (fresh audioBuffer). */
  liveSample: (snap: SampleItem | null) => SampleItem | null;
  slicerSample: SampleItem | null;
  setSlicerTarget: (sample: SampleItem | null) => void;

  // Work folder plumbing shared by several modals
  libraryRoot: string | null;
  libraryName: string | null;
  adoptExternalRoot: (root: DirectoryHandle) => void;
  refreshLibrary: () => Promise<void>;

  // Curator (eager: background transfer)
  pendingCurationFiles: Array<File | WorkFolderAudioFile>;
  pendingFilesAlreadyArchived: boolean;
  onInitialFilesHandled: () => void;
  onProcessingChange: (isProcessing: boolean) => void;
  onQueueResult: (result: { ready: number; errors: number }) => void;
  onApplyCuration: (curatedSamples: SampleItem[]) => void;

  // Individual modal handlers
  onUpdateSampleSlices: (sampleId: string, slices: SliceRegion[]) => void;
  onExtractSlicesToLibrary: (extracted: SampleItem[]) => void;
  onImportNewSamples: (newSamples: SampleItem[]) => void;
  onSaveRecordedSample: (sample: SampleItem) => Promise<boolean>;
  /** Le moteur rendu devient un sample ; le kit OP-1 part sur la machine. */
  onSaveOp1Kit: (name: string, aiff: Blob) => Promise<boolean>;
}

/**
 * Every modal window of the application, in one place. App keeps the layout
 * and the handlers; this component only wires them to the windows.
 */
export const AppModals: React.FC<AppModalsProps> = ({
  samples,
  resolveAudio,
  filteredSamples,
  selectedSample,
  selectedSampleIds,
  liveSample,
  slicerSample,
  setSlicerTarget,
  libraryRoot,
  libraryName,
  adoptExternalRoot,
  refreshLibrary,
  pendingCurationFiles,
  pendingFilesAlreadyArchived,
  onInitialFilesHandled,
  onProcessingChange,
  onQueueResult,
  onApplyCuration,
  onUpdateSampleSlices,
  onExtractSlicesToLibrary,
  onImportNewSamples,
  onSaveRecordedSample,
  onSaveOp1Kit,
}) => {
  const modals = useUiStore((s) => s.modals);
  const openModal = useUiStore((s) => s.openModal);
  const closeModal = useUiStore((s) => s.closeModal);

  return (
    <>
      {/* Auto-Curator Studio DSP Pipeline Modal */}
      <Suspense fallback={null}>
        <AutoCuratorModal
          isOpen={modals.autoCurator}
          onClose={() => closeModal('autoCurator')}
          librarySamples={samples}
          initialFiles={pendingCurationFiles}
          initialFilesAlreadyArchived={pendingFilesAlreadyArchived}
          onInitialFilesHandled={onInitialFilesHandled}
          libraryRoot={libraryRoot}
          libraryName={libraryName}
          onLibraryRootChange={adoptExternalRoot}
          onLibraryChanged={() => void refreshLibrary()}
          onProcessingChange={onProcessingChange}
          onQueueResult={onQueueResult}
          autoTransfer
          onApplyCuration={onApplyCuration}
        />
      </Suspense>

      {/* Market Benchmark Modal */}
      <LazyModal open={modals.benchmark}>
        <MarketBenchmarkModal
          isOpen={modals.benchmark}
          onClose={() => closeModal('benchmark')}
        />
      </LazyModal>

      {/* Slicer Modal */}
      <LazyModal open={!!slicerSample}>
        {slicerSample && (
          <AutoSlicerModal
            resolveAudio={resolveAudio}
            sample={liveSample(slicerSample)!}
            isOpen
            onClose={() => setSlicerTarget(null)}
            onUpdateSampleSlices={onUpdateSampleSlices}
            onExtractSlicesToLibrary={onExtractSlicesToLibrary}
          />
        )}
      </LazyModal>

      {/* Batch Converter Modal */}
      <LazyModal open={modals.batchConverter}>
        <BatchConverterModal
          resolveAudio={resolveAudio}
          samples={
            selectedSampleIds.length > 0
              ? samples.filter((s) => selectedSampleIds.includes(s.id))
              : filteredSamples
          }
          isOpen={modals.batchConverter}
          onClose={() => closeModal('batchConverter')}
        />
      </LazyModal>

      {/* OP-1 OG Drum Kit Builder Modal */}
      <LazyModal open={modals.op1Studio}>
        <Op1KitBuilderModal
          libraryRoot={libraryRoot}
          resolveAudio={resolveAudio}
          isOpen={modals.op1Studio}
          onClose={() => closeModal('op1Studio')}
          availableSamples={samples}
          currentSelectedSample={selectedSample}
          onImportNewSamples={onImportNewSamples}
        />
      </LazyModal>

      {/* OP-1 Synth Patch Builder — jumeau du Studio Kits, trois colonnes */}
      <LazyModal open={modals.op1Synth}>
        <SynthKitBuilderModal
          libraryRoot={libraryRoot}
          resolveAudio={resolveAudio}
          isOpen={modals.op1Synth}
          onClose={() => closeModal('op1Synth')}
          availableSamples={samples}
        />
      </LazyModal>

      {/* Engines Page — the native instruments, one plugin-like panel each */}
      <LazyModal open={modals.engines}>
        <EnginesPage
          resolveAudio={resolveAudio}
          isOpen={modals.engines}
          onClose={() => closeModal('engines')}
          sample={selectedSample}
          samples={samples}
          onSaveAsNewSample={onSaveRecordedSample}
          onSaveOp1Kit={onSaveOp1Kit}
        />
      </LazyModal>

      {/* Audio Recorder Modal */}
      <AudioRecorderModal
        isOpen={modals.recorder}
        onClose={() => closeModal('recorder')}
        onSaveRecordedSample={onSaveRecordedSample}
      />

      {/* Professional Batch Naming & Organization Modal */}
      <LazyModal open={modals.batchNaming}>
        <BatchNamingModal
          isOpen={modals.batchNaming}
          onClose={() => closeModal('batchNaming')}
          samples={selectedSampleIds.length > 0 ? samples.filter((s) => selectedSampleIds.includes(s.id)) : filteredSamples}
          resolveAudio={resolveAudio}
        />
      </LazyModal>

      {/* Keyboard Shortcuts Modal */}
      <LazyModal open={modals.shortcuts}>
        <KeyboardShortcutsModal
          isOpen={modals.shortcuts}
          onClose={() => closeModal('shortcuts')}
        />
      </LazyModal>

      {/* Documentation & Naming Conventions Modal */}
      <LazyModal open={modals.doc}>
        <DocumentationModal
          isOpen={modals.doc}
          onClose={() => closeModal('doc')}
          onOpenAutoCurator={() => {
            closeModal('doc');
            openModal('autoCurator');
          }}
        />
      </LazyModal>

      <LazyModal open={modals.dedupe}>
        <LibraryDedupeModal
          isOpen={modals.dedupe}
          onClose={() => closeModal('dedupe')}
          libraryRoot={libraryRoot}
          onLibraryChanged={() => void refreshLibrary()}
        />
      </LazyModal>

      <LazyModal open={modals.patches}>
        <PatchesModal
          isOpen={modals.patches}
          onClose={() => closeModal('patches')}
          onOpenRack={() => closeModal('patches')}
        />
      </LazyModal>
    </>
  );
};
