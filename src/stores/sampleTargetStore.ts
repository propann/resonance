import { create } from 'zustand';
import type { SampleItem } from '../types/sample';
import { useLibraryStore } from './libraryStore';
import { toast } from './toastStore';

/**
 * The sample the slicer acts on, when the slicer window is open. The other
 * sample-scoped windows (DSP lab, loudness standard) were never remounted
 * after the workshop column replaced them; the slicer is the one left.
 * Its open state is simply `slicer !== null` — no modal flag needed.
 */
interface SampleTargetStore {
  slicer: SampleItem | null;
  setSlicerTarget: (sample: SampleItem | null) => void;
}

export const useSampleTargetStore = create<SampleTargetStore>((set) => ({
  slicer: null,
  setSlicerTarget: (sample) => set({ slicer: sample }),
}));

/**
 * Guarded opener for the slicer, callable from anywhere (a table row, a
 * menu). Falls back to the library's selected sample; toasts when there is
 * none.
 */
export function openSlicerModal(sample?: SampleItem | null): void {
  const lib = useLibraryStore.getState();
  const resolved = sample ?? lib.samples.find((s) => s.id === lib.selectedSampleId) ?? null;
  if (!resolved) {
    toast.info("Sélectionne d'abord un sample.");
    return;
  }
  useSampleTargetStore.getState().setSlicerTarget(resolved);
}
