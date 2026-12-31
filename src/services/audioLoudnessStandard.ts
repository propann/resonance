/*
 * RESONANCE PRO AUDIO — TRUE PEAK METERING ITU-R BS.1770-4 / EBU R128
 *
 * Ce module ne conserve que la mesure True Peak (crêtes inter-échantillons,
 * suréchantillonnage 4x par spline Catmull-Rom), utilisée par le pipeline de
 * tri et de vérification (tools/machine-tri.mts, tools/verifier-tri.mts).
 * L'étalonnage LUFS complet (audit + normalisation BS.1770) vivait dans une
 * fenêtre jamais montée : la normalisation utile passe aujourd'hui par
 * l'auto-gain EBU R128 du moteur audio et le pipeline du curateur.
 */

/**
 * Calcul True Peak 4x oversampled
 */
export function calculateTruePeakDb(buffer: AudioBuffer): number {
  let maxPeak = 0;
  const numChannels = buffer.numberOfChannels;

  for (let c = 0; c < numChannels; c++) {
    const data = buffer.getChannelData(c);
    const len = data.length;

    if (len) maxPeak = Math.max(maxPeak, Math.abs(data[len - 1]));
    // 4x cubic inter-sample interpolation approximation
    for (let i = 0; i < len - 1; i++) {
      const s0 = i > 0 ? data[i - 1] : data[i];
      const s1 = data[i];
      const s2 = data[i + 1];
      const s3 = i < len - 2 ? data[i + 2] : s2;

      // Check original sample
      const abs1 = Math.abs(s1);
      if (abs1 > maxPeak) maxPeak = abs1;

      // 3 intermediate sub-sample points (1/4, 2/4, 3/4)
      for (let step = 1; step <= 3; step++) {
        const t = step * 0.25;
        // Catmull-Rom cubic spline
        const a = -0.5 * s0 + 1.5 * s1 - 1.5 * s2 + 0.5 * s3;
        const b = s0 - 2.5 * s1 + 2 * s2 - 0.5 * s3;
        const c1 = -0.5 * s0 + 0.5 * s2;
        const d = s1;
        const interp = a * t * t * t + b * t * t + c1 * t + d;
        const absInterp = Math.abs(interp);
        if (absInterp > maxPeak) maxPeak = absInterp;
      }
    }
  }

  return maxPeak > 0 ? Math.round(20 * Math.log10(maxPeak) * 10) / 10 : -96.0;
}
