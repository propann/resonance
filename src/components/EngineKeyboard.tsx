/**
 * The physical keyboard of an engine: two octaves of piano keys, played
 * with the mouse or the typing keyboard (the layout from playableKeys —
 * home row is the white keys, the row above holds the black ones, same
 * physical keys on AZERTY and QWERTY).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { shouldPlay, noteForKey, MIN_OCTAVE, MAX_OCTAVE } from '../services/playableKeys';

/** The letter a typing key carries, shown on the key it plays. */
const KEY_LABELS: Record<string, string> = {
  KeyQ: 'Q', KeyS: 'S', KeyD: 'D', KeyF: 'F', KeyG: 'G', KeyH: 'H', KeyJ: 'J',
  KeyK: 'K', KeyL: 'L', Semicolon: ';',
  Digit2: '2', Digit3: '3', Digit5: '5', Digit6: '6', Digit7: '7',
  Digit9: '9', Digit0: '0',
};

/** One octave of piano: white keys with the black ones sitting between. */
const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const BLACK_AFTER_WHITE: Record<number, number | undefined> = {
  0: 1, 2: 3, 4: undefined, 5: 6, 7: 8, 9: 10, 11: undefined,
};

interface EngineKeyboardProps {
  /** Notes currently held, to light the keys up. */
  heldNotes: ReadonlySet<number>;
  onPress: (note: number, velocity?: number) => void;
  onRelease: (note: number) => void;
  /** Octave of the leftmost key. */
  octave: number;
  onOctaveChange: (octave: number) => void;
}

/**
 * Binds the typing keyboard while mounted: keydown plays, keyup releases,
 * losing focus releases everything so no note rings forever.
 */
function useTypingKeys(onPress: (note: number) => void, onRelease: (note: number) => void, octave: number) {
  const keyNotes = useRef(new Map<string, number>());
  const octaveRef = useRef(octave);
  octaveRef.current = octave;
  const pressRef = useRef(onPress);
  pressRef.current = onPress;
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!shouldPlay(event)) return;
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
  }, []);
}

export const EngineKeyboard: React.FC<EngineKeyboardProps> = ({
  heldNotes,
  onPress,
  onRelease,
  octave,
  onOctaveChange,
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

  const octaveDown = () => onOctaveChange(Math.max(MIN_OCTAVE, octave - 1));
  const octaveUp = () => onOctaveChange(Math.min(MAX_OCTAVE, octave + 1));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between px-1">
        <span className="font-mono text-[8px] uppercase tracking-widest text-[#55556A]">
          Clavier — rangée du bas = touches blanches, rangée du haut = noires
        </span>
        <div className="flex items-center gap-1 font-mono text-[9px] text-[#A5A5B5]">
          <button
            onClick={octaveDown}
            disabled={octave <= MIN_OCTAVE}
            className="border border-[#2A2438] px-1.5 hover:border-[#A855F7] disabled:opacity-30"
            title="Octave en dessous"
          >
            −
          </button>
          <span className="w-8 text-center font-bold text-[#C4B5FD]">C{octave}</span>
          <button
            onClick={octaveUp}
            disabled={octave >= MAX_OCTAVE}
            className="border border-[#2A2438] px-1.5 hover:border-[#A855F7] disabled:opacity-30"
            title="Octave au-dessus"
          >
            +
          </button>
        </div>
      </div>

      {/* Two octaves of keys. White keys flex evenly; black keys sit on top,
          offset to the boundary between the white keys they divide. */}
      <div className="relative select-none" style={{ touchAction: 'none' }}>
        <div className="flex h-24 w-full">
          {Array.from({ length: 2 }).flatMap((_, octaveIndex) =>
            WHITE_SEMITONES.map((semitone) => {
              const note = (octave + octaveIndex) * 12 + semitone;
              const held = heldNotes.has(note);
              return (
                <button
                  key={note}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    pressMouse(note);
                  }}
                  onPointerUp={() => releaseMouse(note)}
                  onPointerLeave={() => mouseNote === note && releaseMouse(note)}
                  className={`relative flex flex-1 items-end justify-center rounded-b-sm border border-[#1E1E28] pb-1 font-mono text-[8px] transition-colors ${
                    held
                      ? 'bg-[#A855F7] text-black'
                      : 'bg-gradient-to-b from-[#E8E8EC] to-[#C9C9D2] text-[#333] hover:from-white'
                  }`}
                  title={`Note ${note}`}
                >
                  {KEY_LABELS[
                    Object.keys(KEY_LABELS).find(
                      (code) => noteForKey(code, octave + octaveIndex) === note
                    ) ?? ''
                  ] ?? ''}
                </button>
              );
            })
          )}
        </div>
        {/* Black keys, positioned in fractions of the white-key row. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[62%]">
          {Array.from({ length: 2 }).flatMap((_, octaveIndex) =>
            WHITE_SEMITONES.flatMap((semitone, whiteIndex) => {
              const black = BLACK_AFTER_WHITE[semitone];
              if (black === undefined) return [];
              const note = (octave + octaveIndex) * 12 + black;
              const held = heldNotes.has(note);
              // 14 white keys total: each takes 100/14 % of the row.
              const unit = 100 / 14;
              const left = (whiteIndex + octaveIndex * 7) * unit;
              return (
                <button
                  key={note}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    pressMouse(note);
                  }}
                  onPointerUp={() => releaseMouse(note)}
                  onPointerLeave={() => mouseNote === note && releaseMouse(note)}
                  className={`pointer-events-auto absolute top-0 flex h-full items-end justify-center rounded-b-sm border border-black font-mono text-[8px] text-[#888] transition-colors ${
                    held ? 'bg-[#A855F7] text-black' : 'bg-gradient-to-b from-[#26262E] to-[#0A0A0F] hover:from-[#3A3A46]'
                  }`}
                  style={{ left: `${left}%`, width: `${unit}%`, transform: 'translateX(-50%)', zIndex: 2 }}
                  title={`Note ${note}`}
                >
                  {KEY_LABELS[
                    Object.keys(KEY_LABELS).find(
                      (code) => noteForKey(code, octave + octaveIndex) === note
                    ) ?? ''
                  ] ?? ''}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
