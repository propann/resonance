/**
 * N19/N20 — Microphone acquisition session, cancellable and leak-free.
 *
 * The old component code had two P0 holes:
 *  - N19: if `new MediaRecorder(stream)` threw after `getUserMedia` succeeded,
 *    the acquired tracks were never stopped (the catch only toasted).
 *  - N20: if the permission prompt resolved after the modal was closed, the
 *    capture started late anyway — recorder, timer and tracks left running.
 *
 * This module owns the whole lifecycle with a session token: any `stop()` or
 * `dispose()` invalidates the in-flight `start()`, stops every track, clears
 * every timer, and prevents any late start. Dependencies are injected so the
 * behaviour is testable in Node with fake drivers (audit 03 style).
 */

export interface MicTrackLike {
  stop(): void;
}

export interface MicStreamLike {
  getTracks(): MicTrackLike[];
}

export interface MicRecorderLike {
  ondataavailable: ((e: { data: { size: number } }) => void) | null;
  onstop: ((ev?: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface MicSessionDeps {
  getUserMedia: () => Promise<MicStreamLike>;
  createRecorder: (stream: MicStreamLike) => MicRecorderLike;
  setIntervalFn?: (cb: () => void, ms: number) => unknown;
  clearIntervalFn?: (id: unknown) => void;
}

export interface MicSessionCallbacks {
  /** Called once the stream is acquired and the session is valid — the live
   * visualizer hooks here. */
  onStream?: (stream: MicStreamLike) => void;
  onChunk?: (data: { size: number }) => void;
  onStopped?: () => void;
  onTick?: () => void;
  onError?: (err: unknown) => void;
}

export interface MicSession {
  /** Starts acquisition. Resolves when recording is live; rejects on error
   * (tracks/timers are always cleaned up). Resolves silently if the session
   * was stopped/disposed while waiting for the permission. */
  start(): Promise<boolean>;
  stop(): void;
  dispose(): void;
  readonly active: boolean;
}

export function createMicSession(deps: MicSessionDeps, callbacks: MicSessionCallbacks = {}): MicSession {
  const setIntervalFn = deps.setIntervalFn ?? ((cb: () => void, ms: number) => setInterval(cb, ms));
  const clearIntervalFn = deps.clearIntervalFn ?? ((id: unknown) => clearInterval(id as Parameters<typeof clearInterval>[0]));

  let token = 0;
  let stream: MicStreamLike | null = null;
  let recorder: MicRecorderLike | null = null;
  let timer: unknown = null;
  let running = false;

  const stopTracks = () => {
    if (stream) {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch { /* une piste déjà arrêtée ne bloque pas les autres */ }
      }
    }
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearIntervalFn(timer);
      timer = null;
    }
  };

  /** Full cleanup, idempotent — N19: every exception path funnels here. */
  const cleanup = () => {
    clearTimer();
    try { recorder?.stop(); } catch { /* stop() on an inactive recorder is a no-op */ }
    recorder = null;
    stopTracks();
    stream = null;
    running = false;
  };

  const stop = () => {
    token++; // invalide toute acquisition encore en attente (N20)
    if (running) {
      running = false;
      // onStopped est relayé par rec.onstop (dernier chunk flushé) ; si
      // stop() échoue, on l'appelle directement pour ne jamais le manquer.
      let relayed = false;
      try { recorder?.stop(); relayed = true; } catch { /* no-op */ }
      if (!relayed) callbacks.onStopped?.();
    }
    clearTimer();
    stopTracks();
    stream = null;
    recorder = null;
  };

  const start = async (): Promise<boolean> => {
    const session = ++token;
    let acquired: MicStreamLike | null = null;
    try {
      acquired = await deps.getUserMedia();
      // N20: permission resolved after stop()/dispose() — never start late.
      if (session !== token) {
        for (const track of acquired.getTracks()) { try { track.stop(); } catch { /* déjà arrêtée */ } }
        return false;
      }
      stream = acquired;
      callbacks.onStream?.(acquired);
      // N19: any failure below must release the acquired tracks — finally.
      const rec = deps.createRecorder(acquired);
      rec.ondataavailable = (e) => { if (e.data.size > 0) callbacks.onChunk?.(e.data); };
      rec.onstop = () => { callbacks.onStopped?.(); };
      recorder = rec;
      rec.start(100);
      running = true;
      timer = setIntervalFn(() => { callbacks.onTick?.(); }, 100);
      return true;
    } catch (err) {
      if (session === token) callbacks.onError?.(err);
      cleanup();
      throw err;
    }
  };

  return {
    start,
    stop,
    dispose: stop,
    get active() { return running; },
  };
}
