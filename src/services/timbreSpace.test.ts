import { describe, expect, it } from 'vitest';
import type { SampleItem } from '../types/sample';
import { coordinates, HOME, lod, measured, POINT_BUDGET, project } from './timbreSpace';
const fixture = {
  id: 'a',
  zeroCrossingRate: 0.2,
  dynamicRangeDb: 12,
  duration: 1,
  spectralCentroid: 2000,
} as SampleItem;
describe('espace timbral 3D', () => {
  it('refuse données manifestes, valeurs fictives historiques et mesures invalides', () => {
    expect(measured(fixture)).toBe(true);
    expect(measured({ ...fixture, measurementsAvailable: false })).toBe(false);
    expect(measured({ ...fixture, spectralCentroid: 0 })).toBe(false);
    expect(measured({ ...fixture, zeroCrossingRate: NaN })).toBe(false);
    expect(measured({ ...fixture, zeroCrossingRate: 1.1 })).toBe(false);
    expect(measured({ ...fixture, duration: 0 })).toBe(false);
  });
  it('trois dimensions indépendantes et monotones', () => {
    for (const [key, index] of [
      ['zeroCrossingRate', 0],
      ['dynamicRangeDb', 1],
      ['duration', 2],
    ] as const) {
      const coords = coordinates(fixture),
        different = coordinates({ ...fixture, [key]: fixture[key] * 2 });
      expect(different[index]).toBeGreaterThan(coords[index]);
      coords.forEach((v, i) => {
        if (i !== index) expect(different[i]).toBe(v);
      });
    }
  });
  it('perspective réelle et orbite, zoom/pan', () => {
    const v = coordinates(fixture),
      p = project(v, HOME, 800, 600);
    expect(project(v, { ...HOME, yaw: HOME.yaw + 0.4 }, 800, 600)).not.toEqual(p);
    expect(project(v, { ...HOME, pitch: HOME.pitch + 0.4 }, 800, 600)).not.toEqual(p);
    expect(project(v, { ...HOME, x: 25, y: -10 }, 800, 600).x).toBeCloseTo(p.x + 25);
    expect(project([0, 0, 1], { ...HOME, yaw: 0, pitch: 0 }, 800, 600).depth).not.toEqual(
      project([0, 0, -1], { ...HOME, yaw: 0, pitch: 0 }, 800, 600).depth
    );
    expect(project(v, { ...HOME, zoom: 2 }, 800, 600).x - 400).toBeCloseTo(2 * (p.x - 400));
  });
  it('106k points, budget déterministe et sélection incluse', () => {
    const items = Array.from({ length: 106001 }, (_, i) => ({ id: String(i) }));
    const result = lod(items, '106000');
    expect(result.length).toBe(POINT_BUDGET);
    expect(result.at(-1)?.id).toBe('106000');
    expect(new Set(result.map((x) => x.id)).size).toBe(result.length);
    expect(lod(items, '106000')).toEqual(result);
  });
  it.each([50, 10_000, 100_000])('%i sons : tous comptés, affichage borné, vue refaite en moins de 100 ms', (count) => {
    const items = Array.from({ length: count }, (_, i) => ({ ...fixture, id: String(i), duration: 0.01 + (i % 997) / 100 }));
    const shown = lod(items.filter(measured), '7');
    expect(shown).toHaveLength(Math.min(count, POINT_BUDGET));
    const start = performance.now();
    for (let turn = 0; turn < 5; turn++) for (const s of shown) project(coordinates(s), { ...HOME, yaw: turn }, 800, 600);
    expect((performance.now() - start) / 5).toBeLessThan(100);
  });
});
