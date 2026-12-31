/**
 * Wiring every audio module of the rack repeats. Two pieces are shared here:
 * the disconnect sweep (a node already torn down with its graph must not
 * throw during teardown) and the dry/wet pair behind a Mix knob.
 */

/** Disconnect every node given, ignoring the ones already gone. */
export const disposeNodes = (...nodes: Array<AudioNode | undefined>) => {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      /* noop */
    }
  }
};

/** Stop sources (oscillators, buffer sources) and disconnect them. */
export const stopNodes = (...nodes: Array<OscillatorNode | AudioBufferSourceNode | undefined>) => {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.stop();
      node.disconnect();
    } catch {
      /* already stopped */
    }
  }
};

/**
 * The dry/wet pair a Mix knob rides on: `input` reaches `output` untouched
 * through `dry`, and the effect chain feeds `wet` (the module wires its own
 * chain into `wet`; it is already connected to `output`).
 */
export const wetDry = (ctx: BaseAudioContext, input: AudioNode, output: AudioNode) => {
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  input.connect(dry).connect(output);
  wet.connect(output);

  return {
    dry,
    wet,
    /** 0 = all dry, 1 = all wet. */
    setMix(mix: number) {
      wet.gain.value = mix;
      dry.gain.value = 1 - mix;
    },
  };
};
