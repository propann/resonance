import { describe, expect, it } from 'vitest';
import { tanhDriveCurve } from './curves';

describe('rack — tanhDriveCurve', () => {
  it('produit 2048 points par defaut, bornes a +/-1, impaire et croissante', () => {
    const c = tanhDriveCurve();
    expect(c.length).toBe(2048);
    expect(c[0]).toBeCloseTo(-Math.tanh(2), 6);
    expect(c[c.length - 1]).toBeCloseTo(Math.tanh(2), 6);
    // impaire : c[i] = -c[n-1-i]
    expect(c[10]).toBeCloseTo(-c[c.length - 1 - 10], 6);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThan(c[i - 1]);
    for (const v of c) expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });

  it('respecte la taille demandee et passe par zero au centre', () => {
    const c = tanhDriveCurve(513);
    expect(c.length).toBe(513);
    expect(c[256]).toBeCloseTo(0, 6);
  });
});
