// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it, expect, vi } from 'vitest';
import { AutoSlicerModal } from './AutoSlicerModal';
import type { SampleItem } from '../types/sample';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../services/audioEngine', () => {
  function buffer(c: number, l: number, r: number) {
    const channels = Array.from({ length: c }, () => new Float32Array(l));
    return {
      numberOfChannels: c,
      length: l,
      sampleRate: r,
      duration: l / r,
      getChannelData: (ch: number) => channels[ch],
      copyToChannel: (d: Float32Array, ch: number) => channels[ch].set(d),
    };
  }
  return {
    audioEngine: {
      getAudioContext: () => ({ createBuffer: buffer }),
      play: vi.fn(),
      pause: vi.fn(),
      getState: () => ({ isPlaying: false }),
    },
  };
});
it('actual slicer loads only selected PCM, exposes candidates, extracts faithful session-only copies', async () => {
  const rate = 24000,
    len = rate * 1.5,
    right = Float32Array.from({ length: len }, (_, i) => {
      const t = i / rate;
      return [0.2, 0.7, 1.1].some((s) => t >= s && t < s + 0.06) ? 0.4 * Math.sin(i / 9) : 0;
    });
  const left = new Float32Array(len);
  const audio = {
    numberOfChannels: 2,
    length: len,
    sampleRate: rate,
    duration: 1.5,
    getChannelData: (c: number) => (c ? right : left),
  } as AudioBuffer;
  const sample = {
    id: 'fixture',
    name: 'Probe',
    originalFileName: 'probe.wav',
    duration: 1.5,
    channels: 2,
    sampleRate: rate,
    category: 'loop',
    type: 'loop',
    bpm: 123,
    key: 'A',
    tags: [],
    slices: [],
    diskPath: '02_LOOPS/Probe.wav',
  } as SampleItem;
  const resolved = vi.fn(async () => ({ ...sample, audioBuffer: audio }));
  const extract = vi.fn();
  const save = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const old = URL.createObjectURL;
  URL.createObjectURL = vi.fn(() => 'blob:fixture');
  vi.useFakeTimers();
  try {
    await act(async () =>
      root.render(
        <AutoSlicerModal
          sample={sample}
          resolveAudio={resolved}
          isOpen
          onClose={() => undefined}
          onUpdateSampleSlices={save}
          onExtractSlicesToLibrary={extract}
        />
      )
    );
    expect(resolved).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('3 slices');
    await act(async () => document.getElementById('extract-library-btn')!.click());
    expect(extract).toHaveBeenCalledOnce();
    const items = extract.mock.calls[0][0] as SampleItem[];
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.diskPath).toBeUndefined();
      expect(item.bpm).toBeUndefined();
      expect(item.key).toBeUndefined();
      expect(item.type).toBe('other');
      expect(item.sliceOrigin?.sourceId).toBe('fixture');
      expect(item.audioBuffer?.sampleRate).toBe(rate);
      expect(item.audioBuffer?.numberOfChannels).toBe(2);
      expect(item.audioBuffer?.getChannelData(1).some((v) => v !== 0)).toBe(true);
    }
    expect(save).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.clearAllTimers();
    vi.useRealTimers();
    URL.createObjectURL = old;
  }
});
