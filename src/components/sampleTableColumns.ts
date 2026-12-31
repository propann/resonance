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
  kick: { bg: 'bg-(--sel)/10 border-(--focus)/30', text: 'text-(--focus)', label: 'Kick' },
  '808': { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: '808' },
  snare: { bg: 'bg-(--error)/10 border-(--error)/30', text: 'text-(--error)', label: 'Snare' },
  hihat: { bg: 'bg-(--hw)/10 border-(--hw)/30', text: 'text-(--hw)', label: 'Hi-Hat' },
  clap: { bg: 'bg-(--hw)/10 border-(--hw)/30', text: 'text-(--hw)', label: 'Clap' },
  cymbal: { bg: 'bg-(--warning)/10 border-(--warning)/30', text: 'text-(--warning)', label: 'Cymbal' },
  percussion: { bg: 'bg-(--focus)/10 border-(--focus)/30', text: 'text-(--focus)', label: 'Perc' },
  bass: { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: 'Bass' },
  lead: { bg: 'bg-(--focus)/10 border-(--focus)/30', text: 'text-(--focus)', label: 'Lead' },
  pad: { bg: 'bg-(--error)/10 border-(--error)/30', text: 'text-(--vox)', label: 'Pad' },
  vocal: { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: 'Vocal' },
  fx: { bg: 'bg-(--bas)/10 border-(--bas)/30', text: 'text-(--bas)', label: 'FX' },
  loop: { bg: 'bg-(--focus)/10 border-(--focus)/30', text: 'text-(--success)', label: 'Loop' },
  'multi-sound': { bg: 'bg-(--sel)/15 border-(--focus)/40', text: 'text-(--focus)', label: 'Multi-Stem' },
  other: { bg: 'bg-(--panel) border-(--line)', text: 'text-(--text-2)', label: 'Sample' },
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
