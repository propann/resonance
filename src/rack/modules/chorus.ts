import type { ParamValues, RackModuleDef, RackNode } from '../types';
import { disposeNodes, wetDry } from './_shared';

export const chorusModule: RackModuleDef = {
  type: 'fx.chorus',
  kind: 'insert',
  label: 'Chorus',
  family: 'Modulation',
  params: [
    { key: 'rate', label: 'Rate', type: 'float', min: 0.05, max: 8, step: 0.05, unit: 'Hz', default: 0.8 },
    { key: 'depth', label: 'Depth', type: 'float', min: 0, max: 0.02, step: 0.0005, unit: 's', default: 0.003 },
    { key: 'base', label: 'Delay', type: 'float', min: 0.001, max: 0.05, step: 0.001, unit: 's', default: 0.02 },
    { key: 'mix', label: 'Mix', type: 'float', min: 0, max: 1, step: 0.01, default: 0.4 },
  ],
  createNode(ctx: BaseAudioContext, params: ParamValues): RackNode {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const delay = ctx.createDelay(0.1);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoGain = ctx.createGain();

    const dw = wetDry(ctx, input, output);
    input.connect(delay).connect(dw.wet);
    lfo.connect(lfoGain).connect(delay.delayTime);
    lfo.start();

    const apply = (p: ParamValues) => {
      lfo.frequency.value = p.rate as number;
      lfoGain.gain.value = p.depth as number;
      delay.delayTime.value = p.base as number;
      dw.setMix(p.mix as number);
    };
    apply(params);

    return {
      input,
      output,
      update: apply,
      dispose: () => {
        try {
          lfo.stop();
        } catch {
          /* noop */
        }
        disposeNodes(input,output,dw.dry,dw.wet,delay,lfo,lfoGain);
      },
    };
  },
};
