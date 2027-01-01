import { describe, expect, it } from 'vitest';
import { ROW_HEIGHT, ROW_OVERSCAN, visibleRowRange } from './sampleTableColumns';
import { DEFAULT_COLUMN_WIDTHS, MIN_COLUMN_WIDTHS, fitColumns } from './sampleTableColumns';

describe('visibleRowRange', () => {
  it('mounts a screenful plus overscan at the top of the list', () => {
    const { first, last } = visibleRowRange(0, 720, 442);
    expect(first).toBe(0);
    expect(last).toBe(Math.ceil(720 / ROW_HEIGHT) + ROW_OVERSCAN * 2);
    expect(last).toBeLessThan(442);
  });

  it('follows the scroll position', () => {
    const { first, last } = visibleRowRange(200 * ROW_HEIGHT, 720, 442);
    expect(first).toBe(200 - ROW_OVERSCAN);
    expect(last).toBeGreaterThan(200);
    expect(last).toBeLessThanOrEqual(442);
  });

  it('clamps to the end of the list', () => {
    const { first, last } = visibleRowRange(441 * ROW_HEIGHT, 720, 442);
    expect(last).toBe(442);
    expect(first).toBeLessThan(442);
  });

  it('renders a fallback screenful before the container is measured', () => {
    expect(visibleRowRange(0, 0, 442).last).toBeGreaterThan(0);
  });

  it('handles an empty list and a negative scrollTop', () => {
    expect(visibleRowRange(0, 720, 0)).toEqual({ first: 0, last: 0 });
    expect(visibleRowRange(-50, 720, 10)).toEqual({ first: 0, last: 10 });
  });
});

const total = (w: object) => Object.values(w).reduce((a: number, b: number) => a + b, 0);

describe('largeur de la liste', () => {
  it('donne au nom toute la place restante', () => {
    const fitted = fitColumns(DEFAULT_COLUMN_WIDTHS, 1200);
    expect(total(fitted)).toBe(1200);
    expect(fitted.genre).toBe(DEFAULT_COLUMN_WIDTHS.genre);
  });
  it('efface les colonnes secondaires plutôt que de cacher les actions', () => {
    const fitted = fitColumns(DEFAULT_COLUMN_WIDTHS, 680);
    expect(total(fitted)).toBe(680);
    expect(fitted.genre).toBe(0);
    expect(fitted.tools).toBe(DEFAULT_COLUMN_WIDTHS.tools);
  });
  it('ne descend jamais sous un nom lisible', () => {
    expect(fitColumns(DEFAULT_COLUMN_WIDTHS, 200).name).toBe(MIN_COLUMN_WIDTHS.name);
    expect(fitColumns(DEFAULT_COLUMN_WIDTHS, 0)).toEqual(DEFAULT_COLUMN_WIDTHS);
  });
});
