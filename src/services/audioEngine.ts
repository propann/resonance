/**
 * Pro Low-Latency Web Audio Engine
 * Provides instant auditioning, pitch shift, reverse, loop slicing, filter & FFT analyzer
 */

import { audioGraph } from './audioGraph';
import { decodeAiff, looksLikeAiff } from './aiffDecoder';
import { decodeNativeWav } from './nativeWav';

export interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  sampleId: string | null;
  volume: number;
  autoLoudnessLeveling: boolean;
  pitchSemitones: number;
  pitchCents: number;
  playbackRate: number;
  isReversed: boolean;
  isLooping: boolean;
  loopStart: number;
  loopEnd: number;
  filterCutoff: number; // 20Hz - 20000Hz
  filterType: 'allpass' | 'lowpass' | 'highpass';
  stereoPan: number; // -1 to +1
}

type PlaybackListener = (state: PlaybackState) => void;
type AnalyserListener = (timeData: Uint8Array, freqData: Uint8Array) => void;

export interface PlayOptions {
  /** Début et fin de la zone jouée, en secondes dans le son joué. */
  startSec?: number;
  endSec?: number;
  /** Point de départ à l'intérieur de la zone ; son début par défaut. */
  offsetSec?: number;
  loop?: boolean;
  reverse?: boolean;
  loudnessGainDb?: number;
  pitchSemitones?: number;
  /** Force de frappe MIDI, 1 à 127 ; plein niveau si absente. */
  velocity?: number;
}

/** What is playing, as it was asked for: seeking and reversing restart from this. */
interface PlaySession {
  /** The sound the right way round, never the reversed copy. */
  buffer: AudioBuffer;
  sampleId: string;
  reverse: boolean;
  loudnessGainDb?: number;
  pitchSemitones?: number;
  velocity?: number;
}

class AudioEngine {
  private ctx: AudioContext | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private session: PlaySession | null = null;
  /** Source seconds per second of playback: speed and pitch together. */
  private rate = 1;
  private gainNode: GainNode | null = null;
  private loudnessGainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private pannerNode: StereoPannerNode | null = null;
  private filterNode: BiquadFilterNode | null = null;

  private startTime: number = 0;
  private pauseOffset: number = 0;
  private animationFrameId: number | null = null;

  private state: PlaybackState = {
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    sampleId: null,
    volume: 0.9,
    autoLoudnessLeveling: true,
    pitchSemitones: 0,
    pitchCents: 0,
    playbackRate: 1.0,
    isReversed: false,
    isLooping: false,
    loopStart: 0,
    loopEnd: 0,
    filterCutoff: 20000,
    filterType: 'allpass',
    stereoPan: 0,
  };

  private stateListeners: Set<PlaybackListener> = new Set();
  private analyserListeners: Set<AnalyserListener> = new Set();

  constructor() {
    // Lazy init audio context on first user interaction
  }

  public getAudioContext(): AudioContext {
    const ctx = audioGraph.getContext();
    if (!this.ctx) {
      this.ctx = ctx;
      this.setupNodes();
    }
    return ctx;
  }

  private setupNodes() {
    if (!this.ctx) return;

    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = this.state.volume;

    this.loudnessGainNode = this.ctx.createGain();
    this.loudnessGainNode.gain.value = 1.0;

    this.analyserNode = this.ctx.createAnalyser();
    this.analyserNode.fftSize = 512;
    this.analyserNode.smoothingTimeConstant = 0.8;

    this.filterNode = this.ctx.createBiquadFilter();
    this.filterNode.type = 'allpass';
    this.filterNode.frequency.value = this.state.filterCutoff;

    try {
      this.pannerNode = this.ctx.createStereoPanner();
      this.pannerNode.pan.value = this.state.stereoPan;
    } catch {
      this.pannerNode = null;
    }

    // Connect chain: Source -> Filter -> Panner -> LoudnessGain -> MasterGain -> Analyser -> Destination
    if (this.pannerNode) {
      this.filterNode.connect(this.pannerNode);
      this.pannerNode.connect(this.loudnessGainNode);
    } else {
      this.filterNode.connect(this.loudnessGainNode);
    }
    this.loudnessGainNode.connect(this.gainNode);
    this.gainNode.connect(this.analyserNode);
    this.analyserNode.connect(audioGraph.getMasterInput());
  }

  public isAutoLoudnessEnabled(): boolean {
    return this.state.autoLoudnessLeveling;
  }

  public setAutoLoudness(enabled: boolean): void {
    this.state.autoLoudnessLeveling = enabled;
    if (this.loudnessGainNode && this.ctx) {
      if (!enabled) {
        this.loudnessGainNode.gain.setValueAtTime(1.0, this.ctx.currentTime);
      }
    }
    this.notify();
  }

  public subscribe(listener: PlaybackListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => this.stateListeners.delete(listener);
  }

  public subscribeAnalyser(listener: AnalyserListener): () => void {
    this.analyserListeners.add(listener);
    return () => this.analyserListeners.delete(listener);
  }

  private notify() {
    this.stateListeners.forEach((l) => l({ ...this.state }));
  }

  /**
   * Decode a file, falling back to our own reader for AIFF.
   *
   * Chrome refuses AIFF outright on this platform — plain `AIFF` as readily as
   * `AIFC` — and that silently stranded 78 000 files in the drop folder: each
   * one failed to decode, so none ever became something the library could
   * file, and nothing said why. The browser is asked first regardless, so if a
   * platform ever does support it, that path is the one taken.
   */
  public async decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.getAudioContext();
    // Un WAV simple est lu à sa vraie fréquence (E16) : le navigateur, lui, le
    // convertit en silence à la fréquence de la carte son.
    const wav = decodeNativeWav(new Uint8Array(arrayBuffer));
    if (wav) {
      try {
        const native = ctx.createBuffer(wav.channels.length, wav.channels[0].length, wav.sampleRate);
        wav.channels.forEach((data, channel) => native.copyToChannel(data as Float32Array<ArrayBuffer>, channel));
        return native;
      } catch {
        // Fréquence que le navigateur ne sait pas représenter : décodage habituel.
      }
    }
    // Use clone if needed to prevent detachment
    const copy = arrayBuffer.slice(0);
    try {
      return await ctx.decodeAudioData(copy);
    } catch (error) {
      if (!looksLikeAiff(arrayBuffer)) throw error;
      const decoded = decodeAiff(arrayBuffer);
      if (!decoded) throw error;

      const buffer = ctx.createBuffer(
        decoded.channels.length,
        Math.max(1, decoded.frames),
        decoded.sampleRate
      );
      decoded.channels.forEach((data, channel) => buffer.copyToChannel(data, channel));
      return buffer;
    }
  }

  /**
   * Reverse an audio buffer
   */
  public reverseBuffer(buffer: AudioBuffer): AudioBuffer {
    const ctx = this.getAudioContext();
    const newBuf = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const srcData = buffer.getChannelData(c);
      const destData = newBuf.getChannelData(c);
      for (let i = 0; i < buffer.length; i++) {
        destData[i] = srcData[buffer.length - 1 - i];
      }
    }
    return newBuf;
  }

  /**
   * Play a specific buffer or segment
   */
  public play(
    buffer: AudioBuffer,
    sampleId: string,
    options?:
      | number
      | PlayOptions
  ) {
    const ctx = this.getAudioContext();
    this.stop(false);

    const opts = typeof options === 'number' ? { loudnessGainDb: options } : options;

    let activeBuffer = buffer;
    const reverse = opts?.reverse ?? this.state.isReversed;
    if (reverse) {
      activeBuffer = this.reverseBuffer(buffer);
    }
    this.session = { buffer, sampleId, reverse, loudnessGainDb: opts?.loudnessGainDb, pitchSemitones: opts?.pitchSemitones, velocity: opts?.velocity };

    // Apply auto-gain leveling if enabled
    const touch = opts?.velocity === undefined ? 1 : Math.max(1, Math.min(127, opts.velocity)) / 127;
    if (this.loudnessGainNode) {
      if (this.state.autoLoudnessLeveling && opts?.loudnessGainDb !== undefined) {
        const linearGain = Math.pow(10, opts.loudnessGainDb / 20);
        this.loudnessGainNode.gain.setValueAtTime(linearGain * touch, ctx.currentTime);
      } else {
        this.loudnessGainNode.gain.setValueAtTime(touch, ctx.currentTime);
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = activeBuffer;

    // Pitch & playback rate
    const totalPitchSemitones = opts?.pitchSemitones ?? (this.state.pitchSemitones + this.state.pitchCents / 100);
    const pitchRatio = Math.pow(2, totalPitchSemitones / 12);
    this.rate = this.state.playbackRate * pitchRatio;
    source.playbackRate.value = this.rate;

    // Setup looping
    const startSec = opts?.startSec ?? 0;
    const endSec = opts?.endSec ?? activeBuffer.duration;
    const isLooping = opts?.loop ?? this.state.isLooping;

    if (isLooping) {
      source.loop = true;
      source.loopStart = startSec;
      source.loopEnd = endSec;
    }

    if (this.filterNode) {
      source.connect(this.filterNode);
    } else if (this.gainNode) {
      source.connect(this.gainNode);
    }

    const startOffset = Math.max(0, Math.min(opts?.offsetSec ?? startSec, activeBuffer.duration));
    const playDuration = Math.max(0.01, endSec - startOffset);

    if (isLooping) {
      source.start(0, startOffset);
    } else {
      source.start(0, startOffset, playDuration);
    }

    this.currentSource = source;
    this.startTime = ctx.currentTime - startOffset / this.rate;
    this.pauseOffset = startOffset;

    this.state = {
      ...this.state,
      isPlaying: true,
      sampleId,
      duration: activeBuffer.duration,
      currentTime: startOffset,
      isLooping,
      loopStart: startSec,
      loopEnd: endSec,
    };
    this.notify();

    source.onended = () => {
      // Fin naturelle : les écrans doivent le savoir (N07).
      if (this.currentSource === source) this.stop();
    };

    this.startTracking();
  }

  public pause() {
    if (!this.state.isPlaying || !this.ctx) return;
    this.pauseOffset = this.position();
    this.stop(false);
    this.state.currentTime = this.pauseOffset;
    this.notify();
  }

  public stop(notify = true) {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch {
        // ignore already stopped
      }
      this.currentSource = null;
    }

    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    if (notify) {
      this.state = {
        ...this.state,
        isPlaying: false,
        currentTime: 0,
      };
      this.pauseOffset = 0;
      this.notify();
    } else {
      this.state.isPlaying = false;
    }
  }

  /** Where the playhead is, in the played sound, loops taken into account. */
  private position(): number {
    const { isLooping, loopStart, loopEnd, duration } = this.state;
    if (!this.ctx) return this.state.currentTime;
    const at = (this.ctx.currentTime - this.startTime) * this.rate;
    if (isLooping && loopEnd > loopStart) {
      return at < loopEnd ? Math.max(0, at) : loopStart + ((at - loopStart) % (loopEnd - loopStart));
    }
    return Math.max(0, Math.min(at, loopEnd > loopStart ? loopEnd : duration));
  }

  /** Restart the running sound with everything it was started with. */
  private restart(offsetSec: number, change: Partial<PlayOptions> = {}): void {
    if (!this.session) return;
    const { buffer, sampleId, reverse, loudnessGainDb, pitchSemitones, velocity } = this.session;
    this.play(buffer, sampleId, {
      startSec: this.state.loopStart,
      endSec: this.state.loopEnd || buffer.duration,
      loop: this.state.isLooping,
      reverse,
      loudnessGainDb,
      pitchSemitones,
      velocity,
      offsetSec,
      ...change,
    });
  }

  public seek(timeSec: number) {
    if (this.state.isPlaying && this.session) {
      const { loopStart, loopEnd, duration } = this.state;
      const at = Math.max(0, Math.min(timeSec, duration));
      // Hors de la zone jouée, on quitte la zone ; dedans, elle est gardée.
      if (at >= loopStart && at < loopEnd) this.restart(at);
      else this.restart(at, { startSec: 0, endSec: duration });
    } else {
      this.pauseOffset = timeSec;
      this.state.currentTime = timeSec;
      this.notify();
    }
  }

  public toggleLoop(): boolean {
    const at = this.state.isPlaying ? this.position() : 0;
    this.state.isLooping = !this.state.isLooping;
    if (this.state.isPlaying && this.session) this.restart(at);
    else this.notify();
    return this.state.isLooping;
  }

  public toggleReverse(): boolean {
    const at = this.state.isPlaying ? this.position() : 0;
    this.state.isReversed = !this.state.isReversed;
    if (this.state.isPlaying && this.session && this.session.reverse !== this.state.isReversed) {
      // Le même instant du son, vu dans l'autre sens ; la zone aussi.
      const { duration, loopStart, loopEnd } = this.state;
      this.restart(Math.max(0, duration - at), {
        reverse: this.state.isReversed,
        startSec: Math.max(0, duration - (loopEnd || duration)),
        endSec: duration - loopStart,
      });
    } else {
      this.notify();
    }
    return this.state.isReversed;
  }

  private startTracking() {
    const timeData = new Uint8Array(256);
    const freqData = new Uint8Array(256);

    const update = () => {
      if (!this.state.isPlaying || !this.ctx) return;

      this.state.currentTime = this.position();
      this.notify();

      if (this.analyserNode && this.analyserListeners.size > 0) {
        this.analyserNode.getByteTimeDomainData(timeData);
        this.analyserNode.getByteFrequencyData(freqData);
        this.analyserListeners.forEach((l) => l(timeData, freqData));
      }

      this.animationFrameId = requestAnimationFrame(update);
    };

    this.animationFrameId = requestAnimationFrame(update);
  }

  public getState(): PlaybackState {
    return { ...this.state };
  }
}

export const audioEngine = new AudioEngine();
