import type { ParamValues, RackModuleDef, RackNode } from '../types';
import { disposeNodes, wetDry } from './_shared';

export const ringModModule: RackModuleDef = {
  type: 'fx.ringmod',
  kind: 'insert',
  label: 'Ring Mod',
  family: 'Modulation',
  params: [
    { key: 'frequency', label: 'Freq', type: 'float', min: 1, max: 4000, step: 1, unit: 'Hz', default: 200 },
    { key: 'mix', label: 'Mix', type: 'float', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  createNode(ctx: BaseAudioContext, params: ParamValues): RackNode {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const ring = ctx.createGain();
    ring.gain.value = 0; // multiplied entirely by the carrier
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';

    const dw = wetDry(ctx, input, output);
    input.connect(ring).connect(dw.wet);
    carrier.connect(ring.gain);
    carrier.start();

    const apply = (p: ParamValues) => {
      carrier.frequency.value = p.frequency as number;
      dw.setMix(p.mix as number);
    };
    apply(params);

    return {
      input,
      output,
      update: apply,
      dispose: () => {
        try {
          carrier.stop();
        } catch {
          /* noop */
        }
        disposeNodes(input,output,dw.dry,dw.wet,ring,carrier);
      },
    };
  },
};
