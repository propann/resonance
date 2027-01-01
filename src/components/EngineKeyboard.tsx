/**
 * The physical keyboard of an engine: two octaves of piano keys, played with
 * the mouse, the typing keyboard (home row = white keys, row above = black
 * ones, same physical keys on AZERTY and QWERTY) or a MIDI controller —
 * the OP-1 over its USB cable, or anything else that shows up.
 *
 * Drawn with a real piano's proportions: a black key is 58% of a white
 * key's width and 63% of its length, the front edges are rounded, and the
 * keys disappear under the burgundy felt strip at the back.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayInputStore } from '../stores/playInputStore';
import { shouldPlay, noteForKey, MIN_OCTAVE, MAX_OCTAVE } from '../services/playableKeys';

/** The letter a typing key carries, shown on the key it plays. */
const KEY_LABELS: Record<string, string> = {
  KeyQ: 'Q', KeyS: 'S', KeyD: 'D', KeyF: 'F', KeyG: 'G', KeyH: 'H', KeyJ: 'J',
  KeyK: 'K', KeyL: 'L', Semicolon: ';',
  Digit2: '2', Digit3: '3', Digit5: '5', Digit6: '6', Digit7: '7',
  Digit9: '9', Digit0: '0',
};

/** One octave: the white keys, with the semitone each one carries. */
const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
/** The black key sitting between a white key and its right neighbour. */
const BLACK_AFTER_WHITE: Record<number, number | undefined> = {
  0: 1, 2: 3, 4: undefined, 5: 6, 7: 8, 9: 10, 11: undefined,
};
/** White keys across the two octaves — the unit the black keys divide. */
const WHITE_COUNT = 14;
/** Real piano proportions: black key = 58% of a white key's width. */
const BLACK_WIDTH_RATIO = 0.58;
/** …and 63% of its length. */
const BLACK_HEIGHT_RATIO = 0.63;
/** Visible white key length on screen: h-32 minus the felt padding. */
const WHITE_KEY_PX = 128 - 7;
const BLACK_KEY_PX = Math.round(WHITE_KEY_PX * BLACK_HEIGHT_RATIO);

interface EngineKeyboardProps {
  /** Notes currently held, to light the keys up. */
  heldNotes: ReadonlySet<number>;
  onPress: (note: number, velocity?: number) => void;
  onRelease: (note: number) => void;
  /** Octave of the leftmost key. */
  octave: number;
  onOctaveChange: (octave: number) => void;
  /** What the MIDI detection found, shown next to the octave controls. */
  midiStatus?: string;
}

/**
 * Binds the typing keyboard while mounted: keydown plays, keyup releases,
 * losing focus releases everything so no note rings forever.
 */
function useTypingKeys(onPress: (note: number) => void, onRelease: (note: number) => void, octave: number) {
  const enabled = usePlayInputStore(s => s.pcEnabled);
  const keyNotes = useRef(new Map<string, number>());
  const octaveRef = useRef(octave);
  octaveRef.current = octave;
  const pressRef = useRef(onPress);
  pressRef.current = onPress;
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !shouldPlay(event)) return;
      const note = noteForKey(event.code, octaveRef.current);
      if (note === undefined || keyNotes.current.has(event.code)) return;
      event.preventDefault();
      keyNotes.current.set(event.code, note);
      pressRef.current(note);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const note = keyNotes.current.get(event.code);
      if (note === undefined) return;
      keyNotes.current.delete(event.code);
      releaseRef.current(note);
    };
    const onBlur = () => {
      for (const note of keyNotes.current.values()) releaseRef.current(note);
      keyNotes.current.clear();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      onBlur();
    };
  }, [enabled]);
}

export const EngineKeyboard: React.FC<EngineKeyboardProps> = ({
  heldNotes,
  onPress,
  onRelease,
  octave,
  onOctaveChange,
  midiStatus,
}) => {
  useTypingKeys(onPress, onRelease, octave);

  // Mouse/touch: a key sounds on pointer-down and stops on up or leave.
  const [mouseNote, setMouseNote] = useState<number | null>(null);
  const pressMouse = useCallback(
    (note: number) => {
      setMouseNote(note);
      onPress(note, 110);
    },
    [onPress]
  );
  const releaseMouse = useCallback(
    (note: number) => {
      setMouseNote((prev) => (prev === note ? null : prev));
      onRelease(note);
    },
    [onRelease]
  );

  const keyProps = (note: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      const key = e.target as HTMLElement;
      if (key.hasPointerCapture?.(e.pointerId)) key.releasePointerCapture(e.pointerId);
      pressMouse(note);
    },
    onPointerUp: () => mouseNote === note && releaseMouse(note),
    onPointerCancel: () => mouseNote === note && releaseMouse(note),
    onPointerLeave: () => mouseNote === note && releaseMouse(note),
  });

  /** The typing letter for a note, from the layout it belongs to. */
  const labelForNote = (note: number, layoutOctave: number) =>
    KEY_LABELS[
      Object.keys(KEY_LABELS).find((code) => noteForKey(code, layoutOctave) === note) ?? ''
    ] ?? '';

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 px-1">
        <span className="min-w-0 truncate font-mono text-[10px] uppercase tracking-widest text-(--text-2)">
          Clavier — rangée du bas : touches blanches · rangée du haut : noires {midiStatus ? `· ${midiStatus}` : ''}
        </span>
        <div className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-(--text-2)">
          <button
            onClick={() => onOctaveChange(Math.max(MIN_OCTAVE, octave - 1))}
            disabled={octave <= MIN_OCTAVE}
            className="border border-(--control) px-1.5 hover:border-(--ink) disabled:opacity-30"
            title="Octave en dessous"
          >
            −
          </button>
          <span className="w-8 text-center font-bold text-(--bas)">C{octave}</span>
          <button
            onClick={() => onOctaveChange(Math.min(MAX_OCTAVE, octave + 1))}
            disabled={octave >= MAX_OCTAVE}
            className="border border-(--control) px-1.5 hover:border-(--ink) disabled:opacity-30"
            title="Octave au-dessus"
          >
            +
          </button>
        </div>
      </div>

      {/* The keyboard: keys slide under the burgundy felt at the back, the
          way they do on the instrument. Pressing a key sinks it. */}
      <div className="relative select-none rounded-md bg-(--display-bg) p-[3px] shadow-[inset_0_2px_8px_rgba(0,0,0,0.5)]" style={{ touchAction: 'none' }}>
        {/* felt strip */}
        <div className="absolute inset-x-[3px] top-[3px] z-20 h-[7px] rounded-t-[3px] bg-gradient-to-b from-[#9E1B2E] via-[#6E0F1F] to-[#3B0812] shadow-[0_2px_5px_rgba(0,0,0,0.7)]" />

        {/* white keys */}
        <div className="flex h-32 pt-[7px]">
          {Array.from({ length: 2 }).flatMap((_, octaveIndex) =>
            WHITE_SEMITONES.map((semitone) => {
              const note = (octave + octaveIndex + 1) * 12 + semitone;
              const held = heldNotes.has(note);
              return (
                <button
                  key={note}
                  {...keyProps(note)}
                  title={`Note ${note}`}
                  className={`relative flex flex-1 items-end justify-center rounded-b-[4px] border-x border-b pb-1 font-mono text-[10px] transition-[transform,filter] duration-75 ${
                    held
                      ? 'translate-y-[2px] border-[#005CAA] bg-gradient-to-b from-[#DFEDF9] via-[#C9E0F5] to-[#A8CBEA] text-[#0E4473] shadow-[inset_0_1px_3px_rgba(0,0,0,0.2)]'
                      : 'border-[#B9B5AC] bg-gradient-to-b from-[#FBFAF6] via-[#F2F0EA] to-[#DBD7CC] text-[#202321] shadow-[inset_0_-3px_5px_rgba(0,0,0,0.12),0_2px_3px_rgba(0,0,0,0.5)] hover:from-[#FFFFFF]'
                  }`}
                >
                  {labelForNote(note, octave + octaveIndex)}
                </button>
              );
            })
          )}
        </div>

        {/* black keys — 58% of a white key's width, 63% of its length */}
        <div className="pointer-events-none absolute inset-x-[3px] top-[10px]">
          {Array.from({ length: 2 }).flatMap((_, octaveIndex) =>
            WHITE_SEMITONES.flatMap((semitone, whiteIndex) => {
              const black = BLACK_AFTER_WHITE[semitone];
              if (black === undefined) return [];
              const note = (octave + octaveIndex + 1) * 12 + black;
              const held = heldNotes.has(note);
              const unit = 100 / WHITE_COUNT;
              const left = (whiteIndex + 1 + octaveIndex * 7) * unit;
              return (
                <button
                  key={note}
                  {...keyProps(note)}
                  title={`Note ${note}`}
                  className={`pointer-events-auto absolute top-0 flex -translate-x-1/2 items-end justify-center rounded-b-[3px] border border-black/90 font-mono text-[10px] transition-[transform,filter] duration-75 ${
                    held
                      ? 'translate-y-[2px] bg-gradient-to-b from-[#1B4E82] via-[#14436E] to-[#0D3050] text-[#93C9FF] shadow-[0_3px_4px_rgba(0,0,0,0.8)]'
                      : 'bg-gradient-to-b from-[#43424E] via-[#232228] to-[#0A0A0E] text-[#B2C3C0] shadow-[0_3px_4px_rgba(0,0,0,0.8),inset_0_1px_1px_rgba(255,255,255,0.14)] hover:from-[#55545F]'
                  }`}
                  style={{
                    left: `${left}%`,
                    width: `${unit * BLACK_WIDTH_RATIO}%`,
                    height: `${BLACK_KEY_PX}px`,
                    zIndex: 10,
                  }}
                >
                  {labelForNote(note, octave + octaveIndex)}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
