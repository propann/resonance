import { useCallback, useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';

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

/**
 * Owns the draggable workspace splitters (sidebar width, waveform height and
 * the workshop column's width), their live-drag flags and their localStorage
 * persistence.
 */
export function useResizablePanels() {
  const [preferredSidebar, setSidebarWidth] = useState<number>(() => readStored(SIDEBAR_KEY, SIDEBAR_DEFAULT, SIDEBAR_MIN, SIDEBAR_MAX));
  const [waveformHeight, setWaveformHeight] = useState<number>(() => readStored(WAVEFORM_KEY, WAVEFORM_DEFAULT, WAVEFORM_MIN, WAVEFORM_MAX));
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isResizingWaveform, setIsResizingWaveform] = useState(false);
  const [preferredAtelier, setAtelierWidth] = useState<number>(() => readStored(ATELIER_KEY, ATELIER_DEFAULT, ATELIER_MIN, ATELIER_MAX));
  const [isResizingAtelier, setIsResizingAtelier] = useState(false);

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

  const startSidebarResize = useCallback((e: ReactMouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const next = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, startWidth + moveEvent.clientX - startX));
      setSidebarWidth(next);
      writeStored(SIDEBAR_KEY, next);
    };
    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [sidebarWidth]);

  const startWaveformResize = useCallback((e: ReactMouseEvent) => {
    e.preventDefault();
    setIsResizingWaveform(true);
    const startY = e.clientY;
    const startHeight = waveformHeight;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const next = Math.max(WAVEFORM_MIN, Math.min(WAVEFORM_MAX, startHeight + moveEvent.clientY - startY));
      setWaveformHeight(next);
      writeStored(WAVEFORM_KEY, next);
    };
    const handleMouseUp = () => {
      setIsResizingWaveform(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [waveformHeight]);

  // The workshop column sits on the right, so dragging its splitter left has
  // to widen it: the delta is inverted compared with the sidebar's.
  const startAtelierResize = useCallback((e: ReactMouseEvent) => {
    e.preventDefault();
    setIsResizingAtelier(true);
    const startX = e.clientX;
    const startWidth = atelierWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const next = Math.max(ATELIER_MIN, Math.min(ATELIER_MAX, startWidth - (moveEvent.clientX - startX)));
      setAtelierWidth(next);
      writeStored(ATELIER_KEY, next);
    };
    const handleMouseUp = () => {
      setIsResizingAtelier(false);
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }, [atelierWidth]);

  return {
    sidebarWidth,
    waveformHeight,
    atelierWidth,
    isResizingSidebar,
    isResizingWaveform,
    isResizingAtelier,
    startSidebarResize,
    startWaveformResize,
    startAtelierResize,
  };
}
