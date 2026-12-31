import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
const expect = (actual) => ({
  toBe: (expected) => assert.equal(actual, expected),
  toEqual: (expected) => assert.deepEqual(actual, expected),
  toBeCloseTo: (expected, digits) => assert.ok(Math.abs(actual - expected) < 0.5 * 10 ** -digits, `${actual} != ${expected}`),
  toBeLessThan: (expected) => assert.ok(actual < expected),
});
import { aaTextThreshold, contrastRatio, effectiveTextColors, over, opacity } from './audit-visuel-color.mjs';
const rgb = (r, g, b, a = 1) => ({ r, g, b, a });
const white = rgb(255,255,255), black = rgb(0,0,0);
describe('audit visuel — mesures de texte', () => {
  it('applique les seuils WCAG au grand texte, pas à tout texte de 18px', () => {
    expect(aaTextThreshold(18,400)).toBe(4.5);
    expect(aaTextThreshold(18,700)).toBe(4.5);
    expect(aaTextThreshold(19,700)).toBe(3);
    expect(aaTextThreshold(24,400)).toBe(3);
    expect(aaTextThreshold(23,600)).toBe(4.5);
  });
  it('calcule le ratio sRGB sur des couleurs visibles, avant arrondi', () => {
    expect(contrastRatio(black,white)).toBe(21);
    expect(contrastRatio(rgb(32,35,33),rgb(0,92,170))).toBeCloseTo(2.35,2);
    expect(contrastRatio(rgb(252,250,244),rgb(0,92,170))).toBeCloseTo(6.47,2);
  });
  it('compose l’alpha de texte et les fonds transparents', () => {
    const colors = effectiveTextColors(rgb(0,0,0,.5),[{background:rgb(0,0,0,0),opacity:1},{background:white,opacity:1}]);
    expect(colors.foreground.r).toBe(127.5);
    expect(colors.background).toEqual(white);
    expect(contrastRatio(colors.foreground,colors.background)).toBeLessThan(4.5);
  });
  it('compose un groupe partiellement opaque, contenu et fond ensemble', () => {
    const colors=effectiveTextColors(white,[{background:black,opacity:.5},{background:white,opacity:1}]);
    expect(colors.foreground).toEqual(white);
    expect(colors.background).toEqual(rgb(127.5,127.5,127.5));
    expect(contrastRatio(colors.foreground,colors.background)).toBeLessThan(4.5);
  });
  it('conserve la couleur quand le premier plan est opaque', () => {
    expect(over(black,white)).toEqual(black);
    expect(opacity(black,0).a).toBe(0);
  });
});
