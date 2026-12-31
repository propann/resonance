export type NativeEngineId =
  | 'mutable-plaits'
  | 'mutable-clouds'
  | 'mutable-rings'
  | 'mutable-elements'
  /** Prévu (ROADMAP « Moteurs natifs ») : pas encore compilé, aucun dossier
   * dans public/engines/ — le chargement échouera tant qu'il n'existe pas. */
  | 'dexed';

/** One knob: what to call it, what it spans, and where it starts. */
export interface EngineParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Shown after the value, when the number means something on its own. */
  unit?: string;
}

export interface EngineBridge {
  readonly id: NativeEngineId;
  readonly version: string;
  /**
   * The models this engine offers, when it has more than one. Plaits carries
   * sixteen behind the same set of knobs, and the interface lists them by
   * name rather than by index.
   */
  readonly models?: readonly string[];
  /**
   * The knobs this engine answers to, with the range each one lives in.
   *
   * Picking a model is only half of an engine: Plaits' sixteen models all run
   * through the same harmonics / timbre / morph, and without them the engine
   * offers sixteen fixed sounds instead of sixteen instruments. The interface
   * reads this rather than knowing anything about a particular engine.
   */
  readonly paramSpecs?: readonly EngineParamSpec[];
  load(): Promise<void>;
  setParameter(name: string, value: number): void;
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  render(durationSeconds: number, sampleRate: number): Promise<AudioBuffer>;
  /**
   * Engines that transform a sound rather than make one — Clouds grains what
   * it is fed. Absent on the voices, which have nothing to transform.
   *
   * The buffer comes back at the rate it went in: the engines run at their own
   * fixed rate on the hardware, and resampling around that is the bridge's
   * job, not the caller's.
   */
  process?(input: AudioBuffer): Promise<AudioBuffer>;
  dispose(): void;
}

/**
 * Loads a compiled AudioWorklet/WASM engine without bundling it into the app.
 * The generated module must expose `createEngineBridge()` in `/engines/<id>/bridge.js`.
 */
/**
 * Imports a URL the bundler must not look at.
 *
 * The engines live in `public/`, so they are copied into the build untouched
 * and served as plain files. Vite refuses to resolve such a file from source
 * code when it can recognise the specifier. The URL is assembled at runtime
 * (nothing literal to match) and the import carries `@vite-ignore`, so the
 * bundler leaves it alone — and no `new Function` is needed, which keeps the
 * Content-Security-Policy free of 'unsafe-eval'.
 */
const importAtRuntime = (url: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ url);

/**
 * One bridge instance per engine, kept once loaded: a WASM module takes
 * seconds to fetch and compile (Elements is 556 ko), and closing the page
 * should not throw the work away.
 */
const bridgeCache = new Map<NativeEngineId, EngineBridge>();

export async function loadEngineBridge(id: NativeEngineId): Promise<EngineBridge> {
  const cached = bridgeCache.get(id);
  if (cached) return cached;
  // Root-relative ("/engines/…") breaks in production: a file:// page
  // resolves it against the drive root (file:///C:/engines/…), not the
  // folder the app lives in. Resolving against the page keeps dev
  // (http://localhost:3000/engines/…) and the built app
  // (…/dist/engines/…) both pointing at the shipped bridges.
  const moduleUrl = new URL(['engines', id, 'bridge.js'].join('/'), document.baseURI).href;
  try {
    const module = await importAtRuntime(moduleUrl) as { createEngineBridge?: () => Promise<EngineBridge> | EngineBridge };
    if (!module.createEngineBridge) throw new Error(`Bridge invalide pour ${id}`);
    const bridge = await module.createEngineBridge();
    bridgeCache.set(id, bridge);
    return bridge;
  } catch (error) {
    throw new Error(`Le moteur ${id} n'est pas encore compile pour cette plateforme. (${String(error)})`);
  }
}
