import { it, expect } from 'vitest';
import { requireOriginalSampler } from './op1SynthTransfer';
import { writeOp1Aiff } from './hardware/op1og';
import { encodeOp1SynthPatch, defaultSynthPatchJson, OP1_SYNTH_FRAMES } from './op1SynthPatch';
it('accepts original sampler and refuses Field without rewriting', async () => {
  const mono = new Float32Array([0, 0.25, -0.25, 0]);
  const metadata = {
    type: 'sampler',
    synth_version: 1,
    base_freq: 442,
    name: 'Original',
    knobs: [1, 2, 3],
    adsr: [4, 5],
  };
  const og = await writeOp1Aiff(mono, metadata).arrayBuffer();
  const result = requireOriginalSampler(og);
  expect(result.header.json).toEqual(metadata);
  expect(result.decoded.frames).toBe(4);
  const field = await encodeOp1SynthPatch(
    new Float32Array(OP1_SYNTH_FRAMES),
    new Float32Array(OP1_SYNTH_FRAMES),
    defaultSynthPatchJson('Field', 440)
  ).arrayBuffer();
  expect(() => requireOriginalSampler(field)).toThrow('incompatible');
});
