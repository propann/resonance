import type { ParamValues, RackModuleDef, RackNode } from '../types';
import { disposeNodes, wetDry } from './_shared';

export const delayModule: RackModuleDef = {
  type: 'fx.delay',
  kind: 'insert',
  label: 'Delay',
  family: 'Space',
  params: [
    { key: 'time', label: 'Time', type: 'float', min: 0.001, max: 2, step: 0.001, unit: 's', default: 0.3 },
    { key: 'feedback', label: 'Feedback', type: 'float', min: 0, max: 0.95, step: 0.01, default: 0.35 },
    { key: 'mix', label: 'Mix', type: 'float', min: 0, max: 1, step: 0.01, default: 0.3 },
  ],
  createNode(ctx: BaseAudioContext, params: ParamValues): RackNode {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const delay = ctx.createDelay(2);
    const feedback = ctx.createGain();

    const dw = wetDry(ctx, input, output);
    input.connect(delay);
    delay.connect(dw.wet);
    delay.connect(feedback).connect(delay);

    const apply = (p: ParamValues) => {
      delay.delayTime.value = p.time as number;
      feedback.gain.value = p.feedback as number;
      dw.setMix(p.mix as number);
    };
    apply(params);

    return {
      input,
      output,
      update: apply,
      dispose: () => disposeNodes(input,output,dw.dry,dw.wet,delay,feedback),
    };
  },
};
