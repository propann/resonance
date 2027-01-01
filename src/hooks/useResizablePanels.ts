import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { startDrag } from './dragResize';

const SIDEBAR_KEY = 'resonance_sidebar_width_v2';
const WAVEFORM_KEY = 'resonance_waveform_height_v2';
const ATELIER_KEY = 'resonance_atelier_width_v1';

const SIDEBAR_DEFAULT = 280;
const SIDEBAR_MIN = 190;
const SIDEBAR_MAX = 520;

const ATELIER_DEFAULT = 300;
const ATELIER_MIN = 220;
const ATELIER_MAX = 560;

const WAVEFORM_DEFAULT = 175;
const WAVEFORM_MIN = 100;
const WAVEFORM_MAX = 420;

function readStored(key: string, fallback: number, min: number, max: number): number {
  try {
    const saved = localStorage.getItem(key);
    const value = Number(saved);
    if (saved && Number.isFinite(value)) return Math.max(min, Math.min(max, value));
  } catch {
    // localStorage unavailable (private mode, disabled) — use the default.
  }
  return fallback;
}

function writeStored(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Best effort only.
  }
}

export interface ResizablePanel {
  size: number;
  min: number;
  max: number;
  isResizing: boolean;
  start: (e: ReactMouseEvent) => void;
  /** Déplace la bordure de quelques pixels (flèches du clavier). */
  move: (delta: number) => void;
}

/**
 * Owns the draggable workspace splitters (sidebar width, waveform height and
 * the workshop column's width), their live-drag flags and their localStorage
 * persistence.
 */
export function useResizablePanels() {
  const [preferredSidebar, setSidebarWidth] = useState<number>(() => readStored(SIDEBAR_KEY, SIDEBAR_DEFAULT, SIDEBAR_MIN, SIDEBAR_MAX));
  const [waveformHeight, setWaveformHeight] = useState<number>(() => readStored(WAVEFORM_KEY, WAVEFORM_DEFAULT, WAVEFORM_MIN, WAVEFORM_MAX));
  const [preferredAtelier, setAtelierWidth] = useState<number>(() => readStored(ATELIER_KEY, ATELIER_DEFAULT, ATELIER_MIN, ATELIER_MAX));

  const [dragging, setDragging] = useState<string | null>(null);

  const [viewport, setViewport] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  // Preferences survive a temporary smaller viewport; the two side panels
  // share a budget so neither can crowd the sample table out of view.
  const sideBudget = Math.max(SIDEBAR_MIN + ATELIER_MIN, viewport - 660);
  const extraWanted = preferredSidebar + preferredAtelier - SIDEBAR_MIN - ATELIER_MIN;
  const fraction = extraWanted ? Math.min(1, (sideBudget - SIDEBAR_MIN - ATELIER_MIN) / extraWanted) : 1;
  const sidebarWidth = Math.round(SIDEBAR_MIN + (preferredSidebar - SIDEBAR_MIN) * fraction);
  const atelierWidth = Math.round(ATELIER_MIN + (preferredAtelier - ATELIER_MIN) * fraction);

  const panel = (key: string, size: number, min: number, max: number, set: (size: number) => void, axis: 'x' | 'y', direction = 1): ResizablePanel => {
    const move = (delta: number) => {
      const next = Math.max(min, Math.min(max, size + delta * direction));
      set(next);
      writeStored(key, next);
    };
    return {
      size, min, max, move,
      isResizing: dragging === key,
      start: (e) => {
        e.preventDefault();
        setDragging(key);
        startDrag(axis, e, move, () => setDragging(null));
      },
    };
  };

  return {
    sidebar: panel(SIDEBAR_KEY, sidebarWidth, SIDEBAR_MIN, SIDEBAR_MAX, setSidebarWidth, 'x'),
    waveform: panel(WAVEFORM_KEY, waveformHeight, WAVEFORM_MIN, WAVEFORM_MAX, setWaveformHeight, 'y'),
    // The workshop column sits on the right: dragging its border left widens it.
    atelier: panel(ATELIER_KEY, atelierWidth, ATELIER_MIN, ATELIER_MAX, setAtelierWidth, 'x', -1),
  };
}
