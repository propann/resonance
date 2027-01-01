import { create } from 'zustand';

const KEY = 'resonance.pc-notes';
function initialPcEnabled() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
interface PlayInputState {
  pcEnabled: boolean;
  setPcEnabled: (enabled: boolean) => void;
  midiPort: string;
  setMidiPort: (id: string) => void;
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
}));
