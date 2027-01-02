import { describe, expect, it, vi } from 'vitest';

import { createMicSession, type MicRecorderLike, type MicStreamLike } from './micSession';

// N19/N20 (P0) — fake drivers, audit-03 style: real lifecycle, no hardware.

const track = () => ({ stop: vi.fn() });
const streamOf = (...tracks: Array<{ stop: ReturnType<typeof vi.fn> }>): MicStreamLike => ({ getTracks: () => tracks });

const recorder = (overrides: Partial<MicRecorderLike> = {}): MicRecorderLike => ({
  ondataavailable: null,
  onstop: null,
  start: vi.fn(),
  stop: vi.fn(),
  ...overrides,
});

const timers = () => {
  const ids: number[] = [];
  let n = 0;
  return {
    setIntervalFn: vi.fn((_cb: () => void, _ms: number) => { ids.push(++n); return n; }),
    clearIntervalFn: vi.fn((id: unknown) => { const i = ids.indexOf(id as number); if (i >= 0) ids.splice(i, 1); }),
    active: () => ids.length,
  };
};

describe('N19 — every failure after getUserMedia releases tracks and timers', () => {

  it('MediaRecorder constructor throws → tracks stopped, error rethrown, no timer left', async () => {
    const t = track();
    const t2 = track();
    const tm = timers();
    const onError = vi.fn();
    const session = createMicSession({
      getUserMedia: async () => streamOf(t, t2),
      createRecorder: () => { throw new Error('MediaRecorder indisponible'); },
      setIntervalFn: tm.setIntervalFn,
      clearIntervalFn: tm.clearIntervalFn,
    }, { onError });
    await expect(session.start()).rejects.toThrow('MediaRecorder indisponible');
    expect(t.stop).toHaveBeenCalledTimes(1);
    expect(t2.stop).toHaveBeenCalledTimes(1);
    expect(tm.active()).toBe(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(session.active).toBe(false);
  });

  it('recorder.start() throws → same cleanup', async () => {
    const t = track();
    const tm = timers();
    const session = createMicSession({
      getUserMedia: async () => streamOf(t),
      createRecorder: () => recorder({ start: vi.fn(() => { throw new Error('start refusé'); }) }),
      setIntervalFn: tm.setIntervalFn,
      clearIntervalFn: tm.clearIntervalFn,
    });
    await expect(session.start()).rejects.toThrow('start refusé');
    expect(t.stop).toHaveBeenCalledTimes(1);
    expect(tm.active()).toBe(0);
  });

  it('getUserMedia itself rejects → nothing to clean, error surfaces', async () => {
    const session = createMicSession({
      getUserMedia: async () => { throw new Error('permission refusée'); },
      createRecorder: vi.fn(),
    });
    await expect(session.start()).rejects.toThrow('permission refusée');
    expect(session.active).toBe(false);
  });
});

describe('N20 — a session stopped/disposed while waiting never starts late', () => {

  it('permission resolves after dispose() → recorder never starts, tracks stopped', async () => {
    const t = track();
    let resolvePerm!: (s: MicStreamLike) => void;
    const createRecorder = vi.fn(() => recorder());
    const session = createMicSession({
      getUserMedia: () => new Promise<MicStreamLike>((res) => { resolvePerm = res; }),
      createRecorder,
    });
    const pending = session.start();
    session.dispose(); // fermeture du modal pendant l'attente de permission
    resolvePerm(streamOf(t));
    const started = await pending;
    expect(started).toBe(false);
    expect(createRecorder).not.toHaveBeenCalled();
    expect(t.stop).toHaveBeenCalledTimes(1);
    expect(session.active).toBe(false);
  });

  it('stop() during the await → same: no late start, tracks released', async () => {
    const t = track();
    let resolvePerm!: (s: MicStreamLike) => void;
    const rec = recorder();
    const session = createMicSession({
      getUserMedia: () => new Promise<MicStreamLike>((res) => { resolvePerm = res; }),
      createRecorder: () => rec,
    });
    const pending = session.start();
    session.stop();
    resolvePerm(streamOf(t));
    expect(await pending).toBe(false);
    expect(rec.start).not.toHaveBeenCalled();
    expect(t.stop).toHaveBeenCalledTimes(1);
  });
});

describe('nominal lifecycle', () => {

  it('start → recorder.start + timer; stop → recorder.stop, tracks stopped, timer cleared', async () => {
    const t = track();
    const rec = recorder();
    rec.stop = vi.fn(() => { rec.onstop?.(); }); // vrai MediaRecorder: stop() flush puis onstop
    const tm = timers();
    const onStopped = vi.fn();
    const session = createMicSession({
      getUserMedia: async () => streamOf(t),
      createRecorder: () => rec,
      setIntervalFn: tm.setIntervalFn,
      clearIntervalFn: tm.clearIntervalFn,
    }, { onStopped });
    expect(await session.start()).toBe(true);
    expect(rec.start).toHaveBeenCalledWith(100);
    expect(tm.active()).toBe(1);
    expect(session.active).toBe(true);
    session.stop();
    expect(rec.stop).toHaveBeenCalledTimes(1);
    expect(t.stop).toHaveBeenCalledTimes(1);
    expect(tm.active()).toBe(0);
    expect(onStopped).toHaveBeenCalledTimes(1);
    expect(session.active).toBe(false);
  });

  it('chunks flow to onChunk only when non-empty', async () => {
    const rec = recorder();
    const onChunk = vi.fn();
    const session = createMicSession({
      getUserMedia: async () => streamOf(track()),
      createRecorder: () => rec,
    }, { onChunk });
    await session.start();
    rec.ondataavailable?.({ data: { size: 0 } });
    rec.ondataavailable?.({ data: { size: 42 } });
    expect(onChunk).toHaveBeenCalledTimes(1);
    session.stop();
  });
});
