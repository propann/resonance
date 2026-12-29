/**
 * Shaping curves shared by several rack modules.
 *
 * The tanh drive was copied verbatim into the acid and exciter modules under
 * two different names; one definition, one behaviour.
 */
export function tanhDriveCurve(samples = 2048): Float32Array {
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 2);
  }
  return curve;
}
