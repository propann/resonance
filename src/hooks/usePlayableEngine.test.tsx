// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePlayableEngine } from './usePlayableEngine';
import { PlayInputControls } from '../components/PlayInputControls';
import { usePlayInputStore } from '../stores/playInputStore';
import { synthRackEngine } from '../services/synthRackEngine';

vi.mock('../services/synthRackEngine', () => ({
  synthRackEngine: { noteOn: vi.fn(), noteOff: vi.fn() },
}));

class Port {
  state = 'connected';
  onmidimessage: ((e: { data: Uint8Array }) => void) | null = null;
  constructor(public id: string, public name: string) {}
  send(...bytes: number[]) { this.onmidimessage?.({ data: new Uint8Array(bytes) }); }
}

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const on = synthRackEngine.noteOn;
const off = synthRackEngine.noteOff;
function Harness({ active = true }: { active?: boolean }) {
  const player = usePlayableEngine(active);
  return <><PlayInputControls midi={player.midiStatus} /><input aria-label="Nom de sample"/>
    <output>{[...player.heldNotes].join(',')}</output></>;
}
afterEach(() => {
  vi.clearAllMocks();
  usePlayInputStore.getState().setPcEnabled(true);
  usePlayInputStore.getState().setMidiPort('');
});
describe('Contrôles du clavier de l’atelier', () => {
  it('désactive seulement les notes PC, garde le MIDI, libère les notes et suit le hotplug', async () => {
    const a = new Port('op1', 'OP-1');
    const b = new Port('other', 'Clavier 2');
    const access = { inputs: new Map([[a.id, a]]), onstatechange: null as (() => void) | null };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: vi.fn(async () => access) });
    const box = document.createElement('div'); document.body.append(box);
    const root = createRoot(box);
    const key = (type: string, code: string, target: EventTarget = window) =>
      target.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
    try {
      await act(async () => root.render(<Harness/>));
      expect(box.textContent).toContain('OP-1');
      expect(navigator.requestMIDIAccess).toHaveBeenCalledWith({ sysex: false });
      act(() => { key('keydown','KeyQ'); a.send(0x90,48,90); });
      expect(on).toHaveBeenCalledTimes(1); // shared note ownership
      act(() => box.querySelector('button')!.click());
      expect(localStorage.getItem('resonance.pc-notes')).toBe('off');
      expect(off).not.toHaveBeenCalled(); // MIDI still holds it
      act(() => { key('keyup','KeyQ'); key('keydown','KeyS'); a.send(0x90,48,0); });
      expect(off).toHaveBeenCalledWith(48);
      expect(on).toHaveBeenCalledTimes(1);
      expect(key('keydown','Space')).toBe(true);
      act(() => { a.send(0x91,60,55); access.inputs.set(b.id,b); access.onstatechange?.(); b.send(0x90,60,90); });
      expect(on).toHaveBeenLastCalledWith(60,55);
      act(() => a.send(0xb1,123,0));
      expect(box.querySelector('output')!.textContent).toBe('60');
      await act(async () => {
        const select = box.querySelector('select')!;
        select.value = 'other'; select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(off).toHaveBeenLastCalledWith(60);
      act(() => { b.send(0x90,62,70); a.send(0x90,61,80); });
      expect(on).toHaveBeenLastCalledWith(62,70);
      act(() => { b.state = 'disconnected'; access.onstatechange?.(); });
      expect(off).toHaveBeenLastCalledWith(62);
      expect(box.textContent).toContain('entrée sélectionnée absente');
      act(() => { b.state = 'connected'; access.onstatechange?.(); b.send(0x90,65,66); });
      expect(on).toHaveBeenLastCalledWith(65,66);
      act(() => box.querySelector('button')!.click());
      const input = box.querySelector('input')!;
      act(() => { key('keydown','KeyQ', input); key('keydown','KeyQ'); });
      expect(on).toHaveBeenLastCalledWith(48,100);
      act(() => window.dispatchEvent(new Event('blur')));
      expect(off).toHaveBeenLastCalledWith(48);
      await act(async () => root.render(<Harness active={false}/>));
      expect(off).toHaveBeenLastCalledWith(65);
      expect(b.onmidimessage).toBeNull();
    } finally { await act(async () => root.unmount()); box.remove(); }
  });
});
