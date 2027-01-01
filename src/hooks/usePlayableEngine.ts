/**
 * Makes the engines playable: the computer keyboard and a MIDI controller both
 * drive the same instrument, and the notes being held are reported back so the
 * interface can light them up.
 *
 * MIDI used to be wired inside the Creator window and died with it; the typing
 * keyboard was not wired at all. Both live here now, so any part of the
 * interface can offer a playable engine.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { synthRackEngine } from '../services/synthRackEngine';
import { clampOctave, DEFAULT_OCTAVE, noteForKey, shouldPlay } from '../services/playableKeys';
import { usePlayInputStore } from '../stores/playInputStore';
import { useMidiInput, type MidiStatus } from './useMidiInput';


export interface PlayableEngine {
  /** MIDI notes currently held, from either keyboard. */
  heldNotes: Set<number>;
  octave: number;
  setOctave: (octave: number) => void;
  /** Play a note by hand, for a clickable key. */
  press: (note: number, velocity?: number) => void;
  release: (note: number) => void;
  /** What to tell the user about their controller. */
  midiStatus: MidiStatus;
}

/**
 * Bind the keyboards to the engine while `active` is true.
 *
 * Nothing is bound when inactive, so the space bar and the library shortcuts
 * keep working normally with the engines folded away.
 */
export function usePlayableEngine(
  active: boolean,
  /**
   * The live rack, when there is one. Its sources are gated, so the keyboard
   * has to reach them too — otherwise adding an oscillator to the chain gives
   * a module that can be seen but never played.
   */
  rack?: { noteOn: (note: number, velocity: number) => void; noteOff: (note: number) => void }
): PlayableEngine {
  const pcEnabled = usePlayInputStore(s => s.pcEnabled);
  const owners = useRef(new Map<number, number>());
  const [heldNotes, setHeldNotes] = useState<Set<number>>(new Set());
  const [octave, setOctaveState] = useState(DEFAULT_OCTAVE);

  // Which note each physical key started, so releasing after an octave change
  // stops the note that was actually sounded.
  const keyNotesRef = useRef(new Map<string, number>());

  // Kept in a ref so binding the keyboard does not depend on the rack object
  // being stable across renders.
  const rackRef = useRef(rack);
  rackRef.current = rack;

  const press = useCallback((note: number, velocity = 100) => {
    const count = owners.current.get(note) ?? 0;
    owners.current.set(note, count + 1);
    if (count) return;
    synthRackEngine.noteOn(note, velocity);
    rackRef.current?.noteOn(note, velocity);
    setHeldNotes((prev) => {
      if (prev.has(note)) return prev;
      const next = new Set(prev);
      next.add(note);
      return next;
    });
  }, []);

  const release = useCallback((note: number) => {
    const count = owners.current.get(note) ?? 0;
    if (!count) return;
    if (count > 1) { owners.current.set(note, count - 1); return; }
    owners.current.delete(note);
    synthRackEngine.noteOff(note);
    rackRef.current?.noteOff(note);
    setHeldNotes((prev) => {
      if (!prev.has(note)) return prev;
      const next = new Set(prev);
      next.delete(note);
      return next;
    });
  }, []);

  const setOctave = useCallback((next: number) => setOctaveState(clampOctave(next)), []);

  // --- the typing keyboard -------------------------------------------------
  useEffect(() => {
    if (!active || !pcEnabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !shouldPlay(event) || keyNotesRef.current.has(event.code) || document.querySelector('[data-resonance-dialog]')) return;
      const note = noteForKey(event.code, octave);
      if (note === undefined) return;
      event.preventDefault();
      keyNotesRef.current.set(event.code, note);
      press(note);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const note = keyNotesRef.current.get(event.code);
      if (note === undefined) return;
      keyNotesRef.current.delete(event.code);
      release(note);
    };

    // Losing focus mid-chord would otherwise leave the notes sounding forever.
    const onBlur = () => {
      for (const note of keyNotesRef.current.values()) release(note);
      keyNotesRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      onBlur();
    };
  }, [active, pcEnabled, octave, press, release]);

  // --- the MIDI controller ----------------------------------------------
  const midiStatus = useMidiInput(active, press, release);

  useEffect(() => {
    if (!active) return;
    return () => {
      for (const note of owners.current.keys()) {
        synthRackEngine.noteOff(note);
        rackRef.current?.noteOff(note);
      }
      owners.current.clear();
      setHeldNotes(new Set());
    };
  }, [active]);

  return { heldNotes, octave, setOctave, press, release, midiStatus };
}
