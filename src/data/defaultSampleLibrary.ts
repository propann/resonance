import { FolderItem } from '../types/sample';

// This is the exact hierarchy created in the working folder. Keeping a single
// definition here prevents the UI from advertising folders that do not exist.
export const DEFAULT_FOLDERS: FolderItem[] = [
  { id: 'f-root-oneshots', name: '01_ONE_SHOTS', path: '/01_ONE_SHOTS', color: 'var(--focus)', icon: 'Zap', count: 0 },
  { id: 'f-os-drums', name: '01_DRUMS', path: '/01_ONE_SHOTS/01_DRUMS', color: 'var(--focus)', icon: 'Drum', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-os-drums-kicks', name: '01_KICKS', path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', color: 'var(--focus)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-drums-snares', name: '02_SNARES', path: '/01_ONE_SHOTS/01_DRUMS/02_SNARES', color: 'var(--error)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-drums-hats', name: '03_HATS', path: '/01_ONE_SHOTS/01_DRUMS/03_HATS', color: 'var(--hw)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-drums-claps', name: '04_CLAPS', path: '/01_ONE_SHOTS/01_DRUMS/04_CLAPS', color: 'var(--hw)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-drums-cymbals', name: '05_CYMBALS', path: '/01_ONE_SHOTS/01_DRUMS/05_CYMBALS', color: 'var(--warning)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-drums-percs', name: '06_PERCS', path: '/01_ONE_SHOTS/01_DRUMS/06_PERCS', color: 'var(--focus)', icon: 'Drum', count: 0, parentId: 'f-os-drums' },
  { id: 'f-os-bass', name: '02_BASS_808', path: '/01_ONE_SHOTS/02_BASS_808', color: 'var(--bas)', icon: 'Flame', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-os-melodic', name: '03_MELODIC', path: '/01_ONE_SHOTS/03_MELODIC', color: 'var(--focus)', icon: 'Music', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-os-vocals', name: '04_VOCALS', path: '/01_ONE_SHOTS/04_VOCALS', color: 'var(--error)', icon: 'Mic', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-os-fx', name: '05_FX_TEXTURES', path: '/01_ONE_SHOTS/05_FX_TEXTURES', color: 'var(--warning)', icon: 'Sparkles', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-root-multisound', name: '06_KITS_MULTI', path: '/01_ONE_SHOTS/06_KITS_MULTI', color: 'var(--hw)', icon: 'Layers', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-os-review', name: '07_A_VERIFIER', path: '/01_ONE_SHOTS/07_A_VERIFIER', color: 'var(--warning)', icon: 'Sparkles', count: 0, parentId: 'f-root-oneshots' },
  { id: 'f-root-loops', name: '02_LOOPS', path: '/02_LOOPS', color: 'var(--focus)', icon: 'Repeat', count: 0 },
  { id: 'f-lp-drums', name: '01_DRUM_LOOPS', path: '/02_LOOPS/01_DRUM_LOOPS', color: 'var(--focus)', icon: 'Drum', count: 0, parentId: 'f-root-loops' },
  { id: 'f-lp-melodic', name: '02_MELODIC_LOOPS', path: '/02_LOOPS/02_MELODIC_LOOPS', color: 'var(--focus)', icon: 'Music', count: 0, parentId: 'f-root-loops' },
  { id: 'f-lp-vocals', name: '03_VOCAL_LOOPS', path: '/02_LOOPS/03_VOCAL_LOOPS', color: 'var(--error)', icon: 'Mic', count: 0, parentId: 'f-root-loops' },
  { id: 'f-lp-atmo', name: '04_TEXTURES', path: '/02_LOOPS/04_TEXTURES', color: 'var(--bas)', icon: 'Layers', count: 0, parentId: 'f-root-loops' },
  { id: 'f-root-hardware', name: '03_HARDWARE', path: '/03_HARDWARE', color: 'var(--hw)', icon: 'Cpu', count: 0 },
  { id: 'f-op1-synth-patches', name: 'OP-1_SYNTH_PATCHES', path: '/03_HARDWARE/OP-1_SYNTH_PATCHES', color: 'var(--hw)', icon: 'Music', count: 0, parentId: 'f-root-hardware' },
  { id: 'f-op1-patches', name: 'OP-1_DRUM_PATCHES', path: '/03_HARDWARE/OP-1_DRUM_PATCHES', color: 'var(--hw)', icon: 'Disc', count: 0, parentId: 'f-root-hardware' },
];
