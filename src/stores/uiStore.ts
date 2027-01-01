import { create } from 'zustand';

/** Every top-level modal window App can show, keyed by a short name. */
export type ModalKey =
  | 'batchConverter'
  | 'recorder'
  | 'autoCurator'
  | 'benchmark'
  | 'op1Studio'
  | 'op1Synth'
  | 'engines'
  | 'batchNaming'
  | 'shortcuts'
  | 'doc'
  | 'patches'
  | 'dedupe';

export type WorkspaceView = 'library' | 'timbre';

const ALL_CLOSED: Record<ModalKey, boolean> = {
  batchConverter: false,
  recorder: false,
  autoCurator: false,
  benchmark: false,
  op1Studio: false,
  op1Synth: false,
  engines: false,
  batchNaming: false,
  shortcuts: false,
  doc: false,
  patches: false,
  dedupe: false,
};

interface UiStore {
  modals: Record<ModalKey, boolean>;
  activeView: WorkspaceView;
  pendingDrumPack: string|null;
  editDrumPack: (rel:string)=>void;
  consumeDrumPack: ()=>void;
  openModal: (key: ModalKey) => void;
  closeModal: (key: ModalKey) => void;
  setActiveView: (view: WorkspaceView) => void;
  toggleView: () => void;
}

/**
 * Pure UI shell state: which modal windows are open and which workspace view
 * is active. Sample selection, library data and the work folder live elsewhere.
 */
export const useUiStore = create<UiStore>((set) => ({
  modals: { ...ALL_CLOSED },
  activeView: 'library',
  pendingDrumPack:null,
  editDrumPack: rel=>set(s=>({pendingDrumPack:rel,modals:{...s.modals,engines:false,op1Studio:true}})),
  consumeDrumPack:()=>set({pendingDrumPack:null}),
  openModal: (key) => set((state) => ({ modals: { ...state.modals, [key]: true } })),
  closeModal: (key) => set((state) => ({ modals: { ...state.modals, [key]: false } })),
  setActiveView: (view) => set({ activeView: view }),
  toggleView: () =>
    set((state) => ({ activeView: state.activeView === 'library' ? 'timbre' : 'library' })),
}));
