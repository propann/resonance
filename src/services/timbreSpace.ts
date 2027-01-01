import type { SampleItem } from '../types/sample';

export const POINT_BUDGET = 5000;
export type Vec3 = readonly [number, number, number];
export interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  x: number;
  y: number;
}
export const HOME: Camera = { yaw: -0.65, pitch: 0.35, zoom: 1, x: 0, y: 0 };
export function measured(s: SampleItem) {
  return (
    s.measurementsAvailable !== false &&
    (s.measurementsAvailable === true ||
      (Number.isFinite(s.spectralCentroid) && s.spectralCentroid > 0)) &&
    Number.isFinite(s.zeroCrossingRate) &&
    s.zeroCrossingRate >= 0 &&
    s.zeroCrossingRate <= 1 &&
    Number.isFinite(s.dynamicRangeDb) &&
    s.dynamicRangeDb >= 0 &&
    Number.isFinite(s.duration) &&
    s.duration > 0
  );
}
const scale = (value: number, max: number) => (2 * value) / max - 1;
export function coordinates(s: SampleItem): Vec3 {
  // Monotonic compressions retain all finite positive values; no clipping or learned embedding.
  return [
    scale(s.zeroCrossingRate, 1),
    scale(s.dynamicRangeDb / (s.dynamicRangeDb + 12), 1),
    scale(s.duration / (s.duration + 1), 1),
  ];
}
export function lod<T extends { id: string }>(
  items: T[],
  selected: string | null,
  budget = POINT_BUDGET
): T[] {
  if (items.length <= budget) return items;
  const result = Array.from(
    { length: budget },
    (_, i) => items[Math.floor((i * items.length) / budget)]
  );
  const active = selected ? items.find((s) => s.id === selected) : undefined;
  if (active && !result.some((s) => s.id === active.id)) result[result.length - 1] = active;
  return result;
}
export function project(v: Vec3, camera: Camera, width: number, height: number) {
  const [x, y, z] = v;
  const a = Math.cos(camera.yaw),
    b = Math.sin(camera.yaw);
  const c = Math.cos(camera.pitch),
    d = Math.sin(camera.pitch);
  const xx = x * a + z * b,
    zz = -x * b + z * a;
  const yy = y * c - zz * d,
    depth = y * d + zz * c;
  const perspective = 4 / (4 - depth);
  const size = Math.min(width, height) * 0.22 * camera.zoom;
  return {
    x: width / 2 + camera.x + xx * size * perspective,
    y: height / 2 + camera.y - yy * size * perspective,
    depth,
  };
}
