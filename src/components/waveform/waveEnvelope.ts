/**
 * Le calcul derrière le dessin de la forme d'onde : quelle portion du sample on
 * regarde, et quelles valeurs on en tire pour chaque colonne de pixel.
 *
 * Extrait de `WaveformCanvas.tsx`, où ces boucles vivaient à l'intérieur du
 * `useCallback` de dessin : impossible à tester sans un canvas, alors que c'est
 * exactement là que se cachent les erreurs (zoom, défilement, fins de sample).
 * Les formules sont recopiées à l'identique — le rendu ne change pas.
 */

/** Une colonne de pixels : le minimum, le maximum et l'énergie du morceau qu'elle couvre. */
export interface WaveColumn {
  /** Position horizontale, de 0 à `numPoints`. */
  x: number;
  /** Valeur la plus basse, **bornée par 0** (la forme part toujours du silence). */
  min: number;
  /** Valeur la plus haute, **bornée par 0**. */
  max: number;
  /** Valeur efficace (RMS) de la fenêtre, utilisée pour le corps de la forme. */
  rms: number;
}

/** La fenêtre visible : où elle commence et combien d'échantillons tient un pixel. */
export interface WaveViewport {
  /** Premier échantillon affiché. */
  startSample: number;
  /** Échantillons par pixel (au moins 1). */
  samplesPerPixel: number;
  /** Nombre d'échantillons visibles à ce niveau de zoom. */
  visibleSamples: number;
}

/**
 * Traduit le zoom et le défilement en une fenêtre sur l'échantillon.
 *
 * @param length      nombre d'échantillons du canal
 * @param zoomLevel   1 = tout le sample, 2 = la moitié, etc.
 * @param scrollOffset position dans la vue, de 0 (début) à 1 (fin)
 * @param width       largeur du canvas en pixels
 */
export function computeWaveViewport(
  length: number,
  zoomLevel: number,
  scrollOffset: number,
  width: number
): WaveViewport {
  const visibleSamples = Math.floor(length / zoomLevel);
  const startSample = Math.floor((scrollOffset / (width * zoomLevel)) * length);
  const samplesPerPixel = Math.max(1, Math.floor(visibleSamples / width));
  return { startSample, samplesPerPixel, visibleSamples };
}

/**
 * Réduit `samples` en une colonne par pixel.
 *
 * Comportement identique au dessin d'origine :
 * - chaque colonne regarde une fenêtre de `samplesPerPixel * 2` échantillons,
 *   donc deux colonnes voisines se recouvrent volontairement de moitié ;
 * - les échantillons absents (fin de sample) comptent pour 0, ce qui fait
 *   baisser le RMS en bord de fichier ;
 * - `min`/`max` ne descendent jamais sous 0 : la forme est ancrée au silence ;
 * - un échantillon NaN compte pour 0.
 */
export function computeWaveColumns(
  samples: Float32Array,
  startSample: number,
  samplesPerPixel: number,
  numPoints: number
): WaveColumn[] {
  if (!Number.isFinite(startSample)) return [];

  const columns: WaveColumn[] = [];
  const windowSize = Math.max(1, samplesPerPixel * 2);

  for (let x = 0; x <= numPoints; x++) {
    const sampleIndex = startSample + x * samplesPerPixel;
    if (sampleIndex >= samples.length) break;

    let min = 0;
    let max = 0;
    let sumSq = 0;

    for (let s = 0; s < windowSize; s++) {
      const val = samples[sampleIndex + s] || 0;
      if (val < min) min = val;
      if (val > max) max = val;
      sumSq += val * val;
    }

    columns.push({ x, min, max, rms: Math.sqrt(sumSq / windowSize) || 0 });
  }

  return columns;
}
