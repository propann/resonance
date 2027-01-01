import { usePlayInputStore } from '../stores/playInputStore';
import type { MidiStatus } from '../hooks/useMidiInput';

export function PlayInputControls({ midi }: { midi: MidiStatus }) {
  const pcEnabled = usePlayInputStore(s => s.pcEnabled);
  const setPcEnabled = usePlayInputStore(s => s.setPcEnabled);
  const port = usePlayInputStore(s => s.midiPort);
  const setPort = usePlayInputStore(s => s.setMidiPort);
  const channel = usePlayInputStore(s => s.midiChannel);
  const setChannel = usePlayInputStore(s => s.setMidiChannel);
  return (
    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-(--text-2)">
      <button type="button" aria-pressed={pcEnabled} title="Active uniquement les raccourcis de notes du clavier PC"
        onClick={() => setPcEnabled(!pcEnabled)}
        className="border border-(--control) px-1.5 py-0.5">
        Clavier PC : {pcEnabled ? 'ON' : 'OFF'}
      </button>
      <label>MIDI{' '}
        <select aria-label="Entrée MIDI" value={port} onChange={e => setPort(e.target.value)}
          className="max-w-40 border border-(--control) bg-(--paper) text-(--ink) p-0.5">
          <option value="">Toutes les entrées</option>
          {port && !midi.ports.some(p => p.id === port) && <option value={port}>Entrée absente</option>}
          {midi.ports.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <label>Canal{' '}
        <select aria-label="Canal MIDI" value={channel} onChange={e => setChannel(Number(e.target.value))}
          className="border border-(--control) bg-(--paper) text-(--ink) p-0.5">
          <option value={0}>Tous</option>
          {Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <span role="status">{midi.status}</span>
    </div>
  );
}
