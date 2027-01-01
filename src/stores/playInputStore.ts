import { create } from 'zustand';

const KEY = 'resonance.pc-notes';
const CHANNEL_KEY = 'resonance.midi-channel';
const DRUM_NOTE_KEY = 'resonance.midi-drum-note';
/** Note MIDI du premier pad, réglable. (Sur l'OP-1, cette touche est un fa.) */
export const DEFAULT_DRUM_NOTE = 24;
function stored(key: string, min: number, max: number, fallback: number) {
  try {
    const text = localStorage.getItem(key);
    const value = Number(text);
    return text !== null && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  } catch { return fallback; }
}
function store(key: string, value: number) {
  try { localStorage.setItem(key, String(value)); } catch { /* optional storage */ }
}
function initialPcEnabled() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
interface PlayInputState {
  pcEnabled: boolean;
  setPcEnabled: (enabled: boolean) => void;
  midiPort: string;
  setMidiPort: (id: string) => void;
  /** 0 : tous les canaux, sinon 1 à 16. */
  midiChannel: number;
  setMidiChannel: (channel: number) => void;
  /** Note MIDI du premier pad des kits (les 24 pads suivent). */
  drumNote: number;
  setDrumNote: (note: number) => void;
}
/** PC note shortcuts are persistent. MIDI input is independent; a port choice
 * lasts for this session, avoiding stale hardware IDs across restarts. */
export const usePlayInputStore = create<PlayInputState>((set) => ({
  pcEnabled: initialPcEnabled(),
  setPcEnabled: (pcEnabled) => {
    try { localStorage.setItem(KEY, pcEnabled ? 'on' : 'off'); } catch { /* optional storage */ }
    set({ pcEnabled });
  },
  midiPort: '',
  setMidiPort: (midiPort) => set({ midiPort }),
  midiChannel: stored(CHANNEL_KEY, 0, 16, 0),
  setMidiChannel: (channel) => {
    if (!Number.isInteger(channel) || channel < 0 || channel > 16) return;
    store(CHANNEL_KEY, channel);
    set({ midiChannel: channel });
  },
  drumNote: stored(DRUM_NOTE_KEY, 0, 104, DEFAULT_DRUM_NOTE),
  setDrumNote: (note) => {
    if (!Number.isInteger(note) || note < 0 || note > 104) return;
    store(DRUM_NOTE_KEY, note);
    set({ drumNote: note });
  },
}));
