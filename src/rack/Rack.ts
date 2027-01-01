import { coerceParams } from './params';
import { requireModuleDef } from './registry';
import type { ParamValues, RackNode, RackState } from './types';

/**
 * Resolve a worklet file under the app's base URL so it works both in the dev
 * server (base "/") and in the packaged Electron app loaded from file:// (base
 * "./").
 */
export function workletUrl(file: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}/worklets/${file}`;
}

/** Load an AudioWorklet module once per (context, url). */
const workletLoads = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>();

export function ensureWorklet(ctx: BaseAudioContext, url: string): Promise<void> {
  let perCtx = workletLoads.get(ctx);
  if (!perCtx) {
    perCtx = new Map();
    workletLoads.set(ctx, perCtx);
  }
  let load = perCtx.get(url);
  if (!load) {
    const cache = perCtx;
    // Un chargement raté n'est pas gardé : le prochain essai repart (N23).
    load = ctx.audioWorklet.addModule(url).catch((error: unknown) => {
      cache.delete(url);
      throw error;
    });
    cache.set(url, load);
  }
  return load;
}

interface LiveModule {
  id: string;
  type: string;
  node: RackNode;
  params: ParamValues;
}

/** A module that is switched on but could not be built. */
export interface RackFailure {
  id: string;
  type: string;
  message: string;
}

/**
 * Runtime for one rack in one AudioContext. Builds `input -> [enabled modules]
 * -> output`. The same class runs against a realtime AudioContext (monitoring)
 * and an OfflineAudioContext (bounce) — see `renderRackOffline`.
 *
 * Source modules (input === null) are supported as the chain head; the current
 * proof modules are all inserts.
 */
export class Rack {
  readonly input: GainNode;
  readonly output: GainNode;
  /** Where the rack's input and every source module meet before the inserts. */
  private readonly sum: GainNode;
  private readonly ctx: BaseAudioContext;
  private live: LiveModule[] = [];
  /** Bumped by every rebuild and by dispose: a late build knows it is stale. */
  private generation = 0;
  /** Enabled modules missing from the chain. Monitoring goes on without them; a bounce refuses. */
  failures: RackFailure[] = [];

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.sum = ctx.createGain();
    this.input.connect(this.sum);
    this.sum.connect(this.output);
  }

  /** Tear down the current chain and build the one described by `state`. */
  async setState(state: RackState): Promise<void> {
    this.teardown();
    const generation = ++this.generation;
    const failures: RackFailure[] = [];

    const enabled = state.modules.filter((m) => m.enabled);
    const built: LiveModule[] = [];
    for (const instance of enabled) {
      const def = requireModuleDef(instance.type);
      const params = coerceParams(def, instance.params);
      try {
        const node = await def.createNode(this.ctx, params);
        if (generation !== this.generation) {
          // The rack was closed or rebuilt meanwhile: free everything (N22).
          for (const stale of [...built.map((m) => m.node), node]) stale.dispose();
          return;
        }
        built.push({ id: instance.id, type: instance.type, node, params });
      } catch (error) {
        // A module that fails to build (e.g. missing worklet) is skipped so the
        // rest of the chain still works.
        failures.push({ id: instance.id, type: instance.type, message: error instanceof Error ? error.message : String(error) });
        console.error(`[rack] module "${instance.type}" failed to build — skipped`, error);
      }
    }

    if (generation !== this.generation) {
      for (const stale of built) stale.node.dispose();
      return;
    }

    // Rewire. Sources (input === null) are summed together with the rack's own
    // input — that is what lets a sound engine be layered over a sample rather
    // than replacing it — and the inserts chain from that sum to the output.
    try {
      this.input.disconnect();
    } catch {
      // nothing connected yet
    }
    this.sum.disconnect();

    this.input.connect(this.sum);
    for (const m of built) {
      if (!m.node.input) m.node.output.connect(this.sum);
    }

    let cursor: AudioNode = this.sum;
    for (const m of built) {
      if (!m.node.input) continue;
      cursor.connect(m.node.input);
      cursor = m.node.output;
    }
    cursor.connect(this.output);

    this.live = built;
    this.failures = failures;
  }

  /** Apply a partial parameter change to one live module, no rebuild. */
  updateModuleParams(id: string, partial: ParamValues): void {
    const m = this.live.find((x) => x.id === id);
    if (!m) return;
    const def = requireModuleDef(m.type);
    m.params = coerceParams(def, { ...m.params, ...partial });
    m.node.update(m.params);
  }

  hasModule(id: string): boolean {
    return this.live.some((m) => m.id === id);
  }

  /** How many modules are actually live — a module that failed to build is not. */
  get moduleCount(): number {
    return this.live.length;
  }

  dispose(): void {
    this.generation++;
    this.teardown();
    try {
      this.input.disconnect();
    } catch {
      /* noop */
    }
    try {
      this.output.disconnect();
    } catch {
      /* noop */
    }
  }

  private teardown(): void {
    for (const m of this.live) {
      try {
        m.node.dispose();
      } catch (error) {
        console.warn(`[rack] dispose failed for ${m.type}`, error);
      }
    }
    this.live = [];
  }

  /**
   * Play a note on every module that answers to one.
   *
   * The sources are silent at rest, so this is what makes them sound at all.
   * Effects leave `noteOn` undefined and are simply skipped.
   */
  noteOn(note: number, velocity: number): void {
    for (const m of this.live) m.node.noteOn?.(note, velocity);
  }

  noteOff(note: number): void {
    for (const m of this.live) m.node.noteOff?.(note);
  }

  /** True when the chain holds something that has to be played to be heard. */
  hasPlayableSource(): boolean {
    return this.live.some((m) => typeof m.node.noteOn === 'function');
  }
}

/**
 * Render a source buffer through a rack in an OfflineAudioContext.
 * `tailSec` extends the render past the source for delay/reverb tails.
 */
export async function renderRackOffline(
  state: RackState,
  source: AudioBuffer,
  tailSec = 0
): Promise<AudioBuffer> {
  const extra = Math.max(0, Math.ceil(tailSec * source.sampleRate));
  const ctx = new OfflineAudioContext(
    source.numberOfChannels,
    source.length + extra,
    source.sampleRate
  );
  const rack = new Rack(ctx);
  try {
  await rack.setState(state);
  // What is written must be what was asked for (N21).
  if (rack.failures.length) {
    throw new Error(`Rendu refusé, module(s) hors service : ${rack.failures.map((f) => f.type).join(', ')}.`);
  }

  const src = ctx.createBufferSource();
  src.buffer = source;
  src.connect(rack.input);
  rack.output.connect(ctx.destination);
  src.start();

  // The sources are gated now, so a bounce has to play them: without a note
  // the envelopes stay shut and the render comes back silent.
  //
  // The note is struck and left held. Releasing it would need a timer, and a
  // timer means nothing here — an OfflineAudioContext's clock does not advance
  // with the wall clock, so a `setTimeout` fires while the context still reads
  // time zero and cuts the note it was meant to end. Held, the envelope
  // reaches its sustain and stays there for the whole render, which is what a
  // bounce wants anyway.
  if (rack.hasPlayableSource()) rack.noteOn(60, 110);

  return await ctx.startRendering();
  } finally {
    rack.dispose();
  }
}
