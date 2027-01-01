/** Les deux calques de l'onde (D01) : le fond porte le son, le dessus reste léger. */
import { describe, expect, it } from 'vitest';
import type { SampleItem } from '../../types/sample';
import { drawWaveBackground, drawWaveOverlay, type WaveBackground, type WaveOverlay } from './drawWaveform';
import { getWaveformPalette } from './themes';

const SR = 44100, W = 800, H = 200;
const data = Float32Array.from({ length: SR }, (_, i) => Math.sin(i / 20) * 0.5);
const sample = {
  id: 's', name: 's', duration: 1, slices: [],
  audioBuffer: { numberOfChannels: 1, length: SR, sampleRate: SR, duration: 1, getChannelData: () => data },
} as unknown as SampleItem;

/** Un contexte qui note chaque appel au lieu de dessiner. */
function recorder() {
  const calls: { name: string; args: unknown[] }[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, key: string) => key in t ? t[key] : (...args: unknown[]) => {
      calls.push({ name: key, args });
      if (key === 'measureText') return { width: 10 };
      if (key.startsWith('create')) return { addColorStop() {} };
      return undefined;
    },
    set: (t, key: string, value) => { t[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}
const layer = { sample, zoomLevel: 1, scrollOffset: 0, draggingSliceIndex: null };
const back: WaveBackground = {
  ...layer, showChannels: 'mono', showWaveform: true, showSpectrogram: false, showMultiBand: false, showPitchContour: false,
  showRmsEnvelope: false, showSliceMarkers: false, spectrogramOpacity: 1, spectroData: null, multiBandData: null,
  themeColors: getWaveformPalette('signal-lab'), activeSliceHover: null, selectedSlice: null,
};
const over: WaveOverlay = {
  ...layer, hoverTime: null, isCurrentSample: true, currentTime: 0.5, zone: null, zoneDrag: null, cursorSec: null, scrubSec: null,
  gainPoints: [], isVolumeEditing: false, selectedPointId: null,
};
const overlay = (scene: Partial<WaveOverlay>) => { const r = recorder(); drawWaveOverlay(r.ctx, W, H, { ...over, ...scene }); return r.calls; };

describe('calques de l’onde', () => {
  it('le fond couvre tout le cadre et trace le son', () => {
    const r = recorder();
    drawWaveBackground(r.ctx, W, H, back);
    expect(r.calls.some((c) => c.name === 'fillRect' && c.args.join() === `0,0,${W},${H}`)).toBe(true);
    expect(r.calls.length).toBeGreaterThan(W / 2);
  });

  it('une image de lecture ne redessine pas l’onde : bien moins d’appels, aucun recouvrement', () => {
    const r = recorder();
    drawWaveBackground(r.ctx, W, H, back);
    const calls = overlay({});
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThan(r.calls.length / 10);
    expect(calls.some((c) => c.name === 'fillRect' && c.args.join() === `0,0,${W},${H}`)).toBe(false);
  });

  it('la tête de lecture est au bon endroit, et suit le zoom', () => {
    const at = (x: number, scene: Partial<WaveOverlay>) =>
      overlay(scene).some((c) => c.name === 'moveTo' && Math.abs(Number(c.args[0]) - x) < 0.01);
    expect(at(W / 2, {})).toBe(true);
    expect(at(W / 2, { zoomLevel: 2, scrollOffset: W / 2 })).toBe(true);
    expect(at(W / 2, { currentTime: 0.25 })).toBe(false);
  });
});
