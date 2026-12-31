/** Calculs sRGB utilisés par la recette CDP. Canal RGB 0..255, alpha 0..1. */
export function transparent() { return { r: 0, g: 0, b: 0, a: 0 }; }

export function over(top, bottom) {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return transparent();
  const blend = (k) => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a;
  return { r: blend('r'), g: blend('g'), b: blend('b'), a };
}

export function opacity(color, amount) {
  return { ...color, a: color.a * Math.max(0, Math.min(1, amount)) };
}

export function luminance({ r, g, b }) {
  const linear = (v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(foreground, background) {
  const f = luminance(foreground);
  const b = luminance(background);
  return (Math.max(f, b) + 0.05) / (Math.min(f, b) + 0.05);
}

/** WCAG AA grand texte : 18 points régulier (24 px), 14 points gras (~18,667 px). */
export function aaTextThreshold(fontSize, fontWeight) {
  return fontSize >= 24 || (fontSize >= 14 * 96 / 72 && fontWeight >= 700) ? 3 : 4.5;
}

/** Les couches sont ordonnées de l'élément du texte vers la racine. Applique
 * l'opacité d'un groupe à son contenu ET à son propre fond avant de le poser
 * sur son parent. Comparer les résultats visibles, pas le RGB non composé. */
export function effectiveTextColors(ink, layers, pageBackground = { r: 255, g: 255, b: 255, a: 1 }) {
  let background = transparent();
  let foreground = ink;
  for (const layer of layers) {
    foreground = opacity(over(foreground, layer.background), layer.opacity);
    background = opacity(over(background, layer.background), layer.opacity);
  }
  return { foreground: over(foreground, pageBackground), background: over(background, pageBackground) };
}
