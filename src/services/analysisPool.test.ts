import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalysisPool } from './analysisPool';

const buffer = { numberOfChannels: 1, sampleRate: 48000, getChannelData: () => new Float32Array(4) } as unknown as AudioBuffer;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('analyse en arrière-plan', () => {
  it('rend la main quand un worker ne répond jamais', async () => {
    vi.useFakeTimers();
    const terminate = vi.fn();
    vi.stubGlobal('Worker', class { postMessage() {} terminate = terminate; });
    const result = expect(new AnalysisPool(1).analyse(buffer, 'a.wav', 1)).rejects.toThrow('analyse trop longue');
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
    expect(terminate).toHaveBeenCalledOnce();
  });
  it('ne tourne pas en rond quand aucun worker ne démarre (N01)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('Worker', class { constructor() { throw new Error('refusé'); } });
    await expect(new AnalysisPool(2).analyse(buffer, 'a.wav', 1)).rejects.toThrow('pool indisponible');
  });
  it('libère les demandes en attente à la fermeture (N02)', async () => {
    vi.stubGlobal('Worker', class { postMessage() {} terminate() {} });
    const pool = new AnalysisPool(1);
    const result = expect(pool.analyse(buffer, 'a.wav', 1)).rejects.toThrow('worker indisponible');
    pool.dispose();
    await result;
  });
});
