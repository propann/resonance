// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { writeOp1Aiff } from '../services/hardware/op1og';
import { Op1KitBuilderModal } from './Op1KitBuilderModal';
import { useUiStore } from '../stores/uiStore';
import { SynthKitBuilderModal } from './SynthKitBuilderModal';
import type { DesktopFS } from '../services/desktopBridge';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../services/audioEngine', () => {
  const buffer = (c: number, l: number, r: number) => {
    const channels = Array.from({ length: c }, () => new Float32Array(l));
    return {
      numberOfChannels: c,
      length: l,
      sampleRate: r,
      duration: l / r,
      getChannelData: (ch: number) => channels[ch],
      copyToChannel: (data: Float32Array, ch: number) => channels[ch].set(data),
    };
  };
  return {
    audioEngine: {
      stop: vi.fn(),
      play: vi.fn(),
      getAudioContext: () => ({ createBuffer: buffer }),
      decodeAudioData: async () => {
        const b = buffer(1, 4410, 44100);
        b.getChannelData(0)[2205] = 0.5;
        return b;
      },
    },
  };
});
vi.mock('./MiniWaveform', () => ({ MiniWaveform: () => null }));
let renderer: ReturnType<typeof createRoot>;
beforeEach(() => {
  const root = document.createElement('div');
  document.body.append(root);
  renderer = createRoot(root);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  act(() => renderer.unmount());
  delete window.resonanceFS;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
it('real synth studio loads OG into center and refusal keeps editor untouched', async () => {
  vi.stubGlobal('Blob', NodeBlob);
  const og = await writeOp1Aiff(new Float32Array([0, 0.2, -0.2, 0]), {
    type: 'sampler',
    synth_version: 1,
    base_freq: 442,
    name: 'Original loaded',
    knobs: [1, 2, 3],
    adsr: [4, 5],
  }).arrayBuffer();
  const bad = new ArrayBuffer(16);
  const read = vi.fn(async (rel: string) => (rel.includes('original') ? og : bad));
  window.resonanceFS = {
    readDir: async () =>
      ['original.aif', 'field.aif'].map((name) => ({
        name,
        isFile: true,
        isDir: false,
        size: 0,
        mtimeMs: 0,
      })),
    readFile: read,
  } as unknown as DesktopFS;
  await act(async () =>
    renderer.render(
      <SynthKitBuilderModal
        isOpen
        onClose={() => undefined}
        availableSamples={[]}
        resolveAudio={async () => {
          throw new Error('not used');
        }}
        libraryRoot="fixture"
      />
    )
  );
  const find = (text: string) =>
    [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === text)!;
  await act(async () => find('original').click());
  expect((document.querySelector('input[placeholder="mon patch"]') as HTMLInputElement).value).toBe(
    'Original loaded'
  );
  expect(
    (document.querySelector('[aria-label="Fréquence de référence (Hz)"]') as HTMLInputElement).value
  ).toBe('442');
  expect(read).toHaveBeenCalledWith('03_HARDWARE/OP-1_SYNTH_PATCHES/original.aif', 'fixture');
  await act(async () => find('field').click());
  expect((document.querySelector('input[placeholder="mon patch"]') as HTMLInputElement).value).toBe(
    'Original loaded'
  );
});

it('real drum editor reopens raw referenced source with preserved pitch, reverse, volume and playmode', async () => {
  const pack = {
    format: 'resonance-op1-pack',
    version: 2,
    target: 'op-1-drum-24',
    name: 'AZ_TEST',
    pads: [
      {
        pad: 1,
        source: '01_ONE_SHOTS/01_DRUMS/01_KICKS/Probe.wav',
        pitch: 7,
        reverse: true,
        playmode: 1,
        volume: 1234,
        gainDb: -3,
      },
    ],
  };
  const data = new TextEncoder().encode(JSON.stringify(pack)).buffer;
  const read = vi.fn(async (rel: string) =>
    rel.endsWith('.pack.json') ? data : new ArrayBuffer(16)
  );
  window.resonanceFS = {
    readDir: async () => [{ name: 'AZ_TEST.pack.json', isFile: true, isDir: false }],
    stat: async () => ({ exists: false }),
    readFile: read,
  } as unknown as DesktopFS;
  useUiStore.getState().editDrumPack('03_HARDWARE/OP-1_DRUM_PATCHES/AZ_TEST.pack.json');
  await act(async () =>
    renderer.render(
      <Op1KitBuilderModal
        isOpen
        onClose={() => undefined}
        libraryRoot="fixture"
        availableSamples={[]}
        resolveAudio={async () => {
          throw new Error('not used');
        }}
      />
    )
  );
  expect([...document.querySelectorAll('input')].some((e) => e.value === 'AZ_TEST')).toBe(true);
  expect(document.body.textContent).toContain('+7 st');
  expect(document.body.textContent).toContain('1234');
  expect(document.body.textContent).toContain('ACTIF');
  expect(read).toHaveBeenCalledWith(pack.pads[0].source, 'fixture');
});
