// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AudioRecorderModal } from './AudioRecorderModal';
import { OutputRouting, useAudioRouting } from '../services/audioRouting';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const fake = vi.hoisted(() => ({
  source: { connect: vi.fn(), disconnect: vi.fn() },
  analyser: { fftSize: 0 },
  setOutputDevice: vi.fn(),
}));
vi.mock('../services/audioEngine', () => ({
  audioEngine: { getAudioContext: () => ({
    createMediaStreamSource: () => fake.source,
    createAnalyser: () => fake.analyser,
    decodeAudioData: vi.fn(async () => ({ duration: 1 })),
  }) },
}));
vi.mock('../services/audioGraph', () => ({
  audioGraph: { setOutputDevice: fake.setOutputDevice },
}));
vi.mock('../stores/transportStore', () => ({ useAudition: () => {} }));

class Track extends EventTarget {
  label = 'OP-1 original';
  stop = vi.fn();
}
class Recorder {
  state = 'inactive'; mimeType = 'audio/webm';
  onstop?: () => void;
  ondataavailable?: (event: {data: Blob}) => void;
  onerror?: () => void;
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.onstop?.(); }
}

it('ouvre le vrai panneau enregistreur sans micro, utilise l’entrée exacte, signale sa perte et le retour choisi au défaut', async () => {
  const track = new Track();
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => stream);
  const media = Object.assign(new EventTarget(), {
    enumerateDevices: vi.fn(async () => [
      { kind: 'audioinput', deviceId: 'op1-in', label: 'OP-1 USB in' },
      { kind: 'audiooutput', deviceId: 'op1-out', label: 'OP-1 USB out' },
    ]),
    getUserMedia,
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: media });
  Object.assign(globalThis, { MediaRecorder: Recorder });
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  const routing = new OutputRouting();
  const sink = { sinkId: '', setSinkId: vi.fn(async (id: string) => { sink.sinkId = id; }) };
  routing.attach(sink);
  fake.setOutputDevice.mockImplementation((id: string) => routing.select(id));
  useAudioRouting.getState().setInput('');
  const box = document.createElement('div'); document.body.append(box);
  const root = createRoot(box);
  const pick = (label: string, value: string) => {
    const select = box.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;
    select.value = value; select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  try {
    await act(async () => root.render(<AudioRecorderModal isOpen onClose={() => {}} onSaveRecordedSample={() => {}}/>));
    expect(box.textContent).toContain('OP-1 USB in');
    expect(getUserMedia).not.toHaveBeenCalled();
    act(() => pick('Entrée audio', 'op1-in'));
    expect(localStorage.getItem('resonance.audio-input')).toBe('op1-in');
    act(() => pick('Sortie audio', 'op1-out'));
    await act(async () => [...box.querySelectorAll('button')].find(b => b.textContent === 'Appliquer la sortie')!.click());
    expect(sink.setSinkId).toHaveBeenCalledWith('op1-out');
    expect(box.textContent).toContain('routage confirmé par Web Audio');
    expect(localStorage.getItem('resonance.audio-output')).toBe('op1-out');
    await act(async () => box.querySelector<HTMLButtonElement>('#start-recording-btn')!.click());
    expect(getUserMedia).toHaveBeenCalledWith({ audio: {
      deviceId: { exact: 'op1-in' }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 },
    } });
    expect(box.textContent).toContain('Entrée active : OP-1 original');
    await act(async () => track.dispatchEvent(new Event('ended')));
    expect(box.textContent).toMatch(/Entrée audio interrompue|Capture interrompue/);
    expect(track.stop).toHaveBeenCalled();
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error(), { name: 'NotFoundError' }));
    await act(async () => box.querySelector<HTMLButtonElement>('#start-recording-btn')!.click());
    expect(box.textContent).toContain('Entrée audio introuvable');
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    act(() => pick('Entrée audio',''));
    getUserMedia.mockResolvedValueOnce(stream);
    await act(async () => box.querySelector<HTMLButtonElement>('#start-recording-btn')!.click());
    expect(getUserMedia.mock.calls[2][0]).not.toHaveProperty('audio.deviceId');
  } finally { await act(async () => root.unmount()); box.remove(); }
});
