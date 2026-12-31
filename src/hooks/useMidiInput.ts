/**
 * A MIDI controller — the OP-1 over its USB cable, or any keyboard — as an
 * input. Every note it sends reaches `onPress`/`onRelease` while `active`,
 * and the return line names what got detected, for the interface to show.
 *
 * Web MIDI binds one handler per input port, so the last consumer to mount
 * receives the messages: the atelier and the engines page do not fight over
 * a controller because only one of them binds at a time in practice.
 */
import { useEffect, useRef, useState } from 'react';

/** What the browser exposes for a MIDI port, without pulling in the DOM lib. */
interface MidiInputLike {
  name?: string;
  onmidimessage: ((event: { data: Uint8Array }) => void) | null;
}
interface MidiAccessLike {
  inputs: { values: () => IterableIterator<MidiInputLike> };
}

export function useMidiInput(
  active: boolean,
  onPress: (note: number, velocity: number) => void,
  onRelease: (note: number) => void
): string {
  const [status, setStatus] = useState('MIDI non connecté');
  // Refs so a new render's callbacks do not rebind the ports mid-chord.
  const pressRef = useRef(onPress);
  pressRef.current = onPress;
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;

  useEffect(() => {
    if (!active) return;
    if (!('requestMIDIAccess' in navigator)) {
      setStatus('MIDI indisponible dans cet environnement');
      return;
    }
    let access: MidiAccessLike | undefined;
    let cancelled = false;

    const connect = async () => {
      try {
        const request = (navigator as unknown as {
          requestMIDIAccess: () => Promise<MidiAccessLike>;
        }).requestMIDIAccess;
        access = await request.call(navigator);
        if (cancelled) return;
        const inputs = [...access.inputs.values()];
        setStatus(
          inputs.length
            ? `MIDI : ${inputs.map((input) => input.name || 'entrée').join(', ')}`
            : 'MIDI connecté — aucun clavier détecté'
        );
        for (const input of inputs) {
          input.onmidimessage = (event) => {
            const [statusByte, note, velocity = 0] = event.data;
            const command = statusByte & 0xf0;
            if (command === 0x90 && velocity > 0) pressRef.current(note, velocity);
            else if (command === 0x80 || (command === 0x90 && velocity === 0))
              releaseRef.current(note);
          };
        }
      } catch {
        if (!cancelled) setStatus('MIDI refusé ou indisponible');
      }
    };
    void connect();

    return () => {
      cancelled = true;
      if (access) for (const input of access.inputs.values()) input.onmidimessage = null;
    };
  }, [active]);

  return status;
}
