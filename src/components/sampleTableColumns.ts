/**
 * Shared column geometry and badges for the sample table. Kept out of
 * `SampleTable` so the virtualized row component can use them without
 * importing the table back.
 */
import { SampleType } from '../types/sample';

export interface ColumnWidths {
  select: number;
  wave: number;
  name: number;
  type: number;
  key: number;
  genre: number;
  lufs: number;
  tools: number;
}

export const DEFAULT_COLUMN_WIDTHS: ColumnWidths = {
  select: 55,
  wave: 125,
  name: 240,
  type: 130,
  key: 95,
  genre: 110,
  lufs: 90,
  tools: 155,
};

export const MIN_COLUMN_WIDTHS: ColumnWidths = {
  select: 45,
  wave: 70,
  name: 120,
  type: 80,
  key: 60,
  genre: 70,
  lufs: 65,
  tools: 110,
};

/**
 * Height of one row in pixels: 22 px waveform + 6 px padding top and bottom
 * + the 2 px separator. The virtualizer positions rows from this, so a row's
 * content must stay this tall.
 */
export const ROW_HEIGHT = 36;

export const TYPE_BADGES: Record<SampleType, { bg: string; text: string; label: string }> = {
  kick: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Kick' },
  '808': { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: '808' },
  snare: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Snare' },
  hihat: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Hi-Hat' },
  clap: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Clap' },
  cymbal: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Cymbal' },
  percussion: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Perc' },
  bass: { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: 'Bass' },
  lead: { bg: 'bg-(--mel)/10 border-(--mel)/30', text: 'text-(--mel)', label: 'Lead' },
  pad: { bg: 'bg-(--mel)/10 border-(--mel)/30', text: 'text-(--mel)', label: 'Pad' },
  vocal: { bg: 'bg-(--vox)/10 border-(--vox)/30', text: 'text-(--vox)', label: 'Vocal' },
  fx: { bg: 'bg-(--fx)/10 border-(--fx)/30', text: 'text-(--fx)', label: 'FX' },
  loop: { bg: 'bg-(--loop)/10 border-(--loop)/30', text: 'text-(--loop)', label: 'Loop' },
  'multi-sound': { bg: 'bg-(--aut)/10 border-(--aut)/30', text: 'text-(--aut)', label: 'Multi-Stem' },
  other: { bg: 'bg-(--aut)/10 border-(--aut)/30', text: 'text-(--aut)', label: 'Sample' },
};

/** Rows rendered above and below the viewport, to cover fast scrolling. */
export const ROW_OVERSCAN = 6;

/**
 * Half-open range of rows to mount for a given scroll position. Clamped to
 * the list, and never empty while there are rows: a viewport height of 0
 * (first paint, before the container is measured) falls back to a screenful.
 */
export function visibleRowRange(
  scrollTop: number,
  viewportHeight: number,
  rowCount: number
): { first: number; last: number } {
  const height = viewportHeight > 0 ? viewportHeight : 600;
  const first = Math.max(0, Math.floor(Math.max(0, scrollTop) / ROW_HEIGHT) - ROW_OVERSCAN);
  const last = Math.min(
    rowCount,
    first + Math.ceil(height / ROW_HEIGHT) + ROW_OVERSCAN * 2
  );
  return { first: Math.min(first, last), last };
}
