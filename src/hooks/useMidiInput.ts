import { useEffect, useRef, useState } from 'react';
import { usePlayInputStore } from '../stores/playInputStore';

export interface MidiPort { id: string; name: string }
export interface MidiStatus { status: string; ports: MidiPort[] }
interface MidiInputLike {
  id: string;
  name?: string | null;
  state?: string;
  onmidimessage: ((event: { data: Uint8Array }) => void) | null;
}
export interface MidiAccessLike {
  inputs: { values: () => IterableIterator<MidiInputLike> };
  onstatechange: (() => void) | null;
}

/** One owner per active playing surface. Every held note is tracked per
 * port/channel; release only when its last owner is gone. */
export function bindMidiAccess(
  access: MidiAccessLike,
  selected: string,
  press: (note: number, velocity: number) => void,
  release: (note: number) => void,
  report: (status: MidiStatus) => void,
  /** 0 : tous les canaux, sinon 1 à 16. */
  onlyChannel = 0,
): () => void {
  const bindings = new Map<MidiInputLike, Set<number>>();
  const counts = new Map<number, number>();
  const off = (held: Set<number>, key: number) => {
    if (!held.delete(key)) return;
    const note = key % 128;
    const count = counts.get(note) ?? 0;
    if (count <= 1) { counts.delete(note); release(note); }
    else counts.set(note, count - 1);
  };
  const disconnect = (input: MidiInputLike, held: Set<number>) => {
    input.onmidimessage = null;
    for (const key of held) off(held, key);
    bindings.delete(input);
  };
  const sync = () => {
    const ports = [...access.inputs.values()].filter(input => input.state !== 'disconnected');
    const chosen = ports.filter(input => !selected || input.id === selected);
    for (const [input, held] of bindings) if (!chosen.includes(input)) disconnect(input, held);
    for (const input of chosen) {
      if (bindings.has(input)) continue;
      const held = new Set<number>();
      bindings.set(input, held);
      input.onmidimessage = ({ data }) => {
        if (data.length < 3) return;
        const [status, note, velocity] = data;
        if (note > 127 || velocity > 127) return;
        const channel = status & 15;
        if (onlyChannel && channel !== onlyChannel - 1) return;
        const command = status & 240;
        const key = channel * 128 + note;
        if (command === 0x90 && velocity > 0) {
          if (held.has(key)) return;
          held.add(key);
          const count = counts.get(note) ?? 0;
          counts.set(note, count + 1);
          if (!count) press(note, velocity);
        } else if (command === 0x80 || (command === 0x90 && velocity === 0)) {
          off(held, key);
        } else if (command === 0xb0 && (note === 120 || note === 123)) {
          for (const owned of held) if (Math.floor(owned / 128) === channel) off(held, owned);
        }
      };
    }
    report({
      ports: ports.map(p => ({ id: p.id, name: p.name || p.id })),
      status: chosen.length ? `MIDI : ${chosen.map(p => p.name || p.id).join(', ')}`
        : selected ? 'MIDI — entrée sélectionnée absente' : 'MIDI connecté — aucun clavier détecté',
    });
  };
  access.onstatechange = sync;
  sync();
  return () => {
    access.onstatechange = null;
    for (const [port, held] of bindings) disconnect(port, held);
  };
}

export function useMidiInput(
  active: boolean,
  onPress: (note: number, velocity: number) => void,
  onRelease: (note: number) => void,
): MidiStatus {
  const selected = usePlayInputStore(s => s.midiPort);
  const channel = usePlayInputStore(s => s.midiChannel);
  const [result, setResult] = useState<MidiStatus>({ status: 'MIDI non connecté', ports: [] });
  const callbacks = useRef({ onPress, onRelease });
  callbacks.current = { onPress, onRelease };
  useEffect(() => {
    if (!active) return;
    if (!('requestMIDIAccess' in navigator)) {
      setResult({ status: 'MIDI indisponible dans cet environnement', ports: [] });
      return;
    }
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    const request = (navigator as unknown as { requestMIDIAccess: (options: { sysex: boolean }) => Promise<MidiAccessLike> }).requestMIDIAccess;
    void request.call(navigator, { sysex: false }).then(access => {
      if (cancelled) return;
      cleanup = bindMidiAccess(access, selected, (n, v) => callbacks.current.onPress(n, v), n => callbacks.current.onRelease(n), setResult, channel);
    }).catch(() => {
      if (!cancelled) setResult({ status: 'MIDI refusé ou indisponible', ports: [] });
    });
    return () => { cancelled = true; cleanup?.(); };
  }, [active, selected, channel]);
  return result;
}
