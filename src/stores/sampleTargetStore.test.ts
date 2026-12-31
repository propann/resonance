import { beforeEach, describe, expect, it } from 'vitest';
import type { SampleItem } from '../types/sample';
import { useSampleTargetStore, openSlicerModal } from './sampleTargetStore';
import { useLibraryStore } from './libraryStore';
import { useToastStore } from './toastStore';

const mkSample = (id: string): SampleItem => ({ id, name: id } as unknown as SampleItem);

beforeEach(() => {
  useSampleTargetStore.setState({ slicer: null });
  useLibraryStore.setState({ samples: [], selectedSampleId: null });
  useToastStore.setState({ toasts: [] });
});

describe('openSlicerModal', () => {
  it('stores an explicit sample as the slicer target', () => {
    const s = mkSample('kick-01');
    openSlicerModal(s);
    expect(useSampleTargetStore.getState().slicer).toBe(s);
  });

  it('falls back to the library-selected sample when none is passed', () => {
    const sel = mkSample('selected');
    useLibraryStore.setState({ samples: [sel, mkSample('other')], selectedSampleId: 'selected' });
    openSlicerModal();
    expect(useSampleTargetStore.getState().slicer).toBe(sel);
  });

  it('toasts and opens nothing when there is no sample at all', () => {
    openSlicerModal();
    expect(useSampleTargetStore.getState().slicer).toBeNull();
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('info');
  });

  it('setSlicerTarget(null) clears the slot — that is the slicer closing', () => {
    openSlicerModal(mkSample('x'));
    useSampleTargetStore.getState().setSlicerTarget(null);
    expect(useSampleTargetStore.getState().slicer).toBeNull();
  });

  // The effects rack lost its modal: it is a column now, always mounted on
  // the library's selected sample, so nothing has to be "opened" for it.
  it('no longer knows a rack target', () => {
    expect('rack' in useSampleTargetStore.getState()).toBe(false);
  });
});
