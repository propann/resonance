import React, { useRef, useEffect, memo } from 'react';
import { SampleType, SliceRegion } from '../types/sample';

interface MiniWaveformProps {
  audioBuffer?: AudioBuffer;
  sampleId?: string;
  type?: SampleType;
  isPlaying?: boolean;
  progress?: number; // 0 to 1
  width?: number;
  height?: number;
  slices?: SliceRegion[];
  color?: string;
  onClick?: (e: React.MouseEvent) => void;
}

// Peak cache to prevent recalculating on every render. Bounded: on a
// 200 000-sound library an unbounded Map would keep growing forever.
const PEAKS_CACHE_LIMIT = 512;
const PEAKS_CACHE = new Map<string, Float32Array>();

function getPeaks(buffer: AudioBuffer, numBars: number, cacheKey?: string): Float32Array {
  const key = cacheKey ? `${cacheKey}-${numBars}` : null;
  if (key && PEAKS_CACHE.has(key)) {
    // Refresh recency: the Map keeps insertion order, so re-inserting makes
    // this entry the last candidate for eviction.
    const cached = PEAKS_CACHE.get(key)!;
    PEAKS_CACHE.delete(key);
    PEAKS_CACHE.set(key, cached);
    return cached;
  }

  const channelData = buffer.getChannelData(0);
  const bufferLength = channelData.length;
  const step = Math.floor(bufferLength / numBars);
  const peaks = new Float32Array(numBars);

  for (let i = 0; i < numBars; i++) {
    const start = i * step;
    let max = 0;
    for (let j = 0; j < step && start + j < bufferLength; j += 2) {
      const abs = Math.abs(channelData[start + j]);
      if (abs > max) max = abs;
    }
    peaks[i] = max;
  }

  if (key) {
    if (PEAKS_CACHE.size >= PEAKS_CACHE_LIMIT) {
      const oldest = PEAKS_CACHE.keys().next().value;
      if (oldest !== undefined) PEAKS_CACHE.delete(oldest);
    }
    PEAKS_CACHE.set(key, peaks);
  }

  return peaks;
}

// Familles de donnees DS 2.3 (couleurs claires) : la forme et l'etiquette
// portent le sens, la couleur famille reste secondaire.
const TYPE_COLORS: Record<string, { primary: string; secondary: string }> = {
  kick: { primary: '#155A96', secondary: '#0E4473' },
  '808': { primary: '#694B8B', secondary: '#52336E' },
  snare: { primary: '#155A96', secondary: '#0E4473' },
  hihat: { primary: '#155A96', secondary: '#0E4473' },
  clap: { primary: '#155A96', secondary: '#0E4473' },
  cymbal: { primary: '#155A96', secondary: '#0E4473' },
  percussion: { primary: '#155A96', secondary: '#0E4473' },
  bass: { primary: '#694B8B', secondary: '#52336E' },
  lead: { primary: '#3D6D45', secondary: '#2C5133' },
  pad: { primary: '#3D6D45', secondary: '#2C5133' },
  vocal: { primary: '#A14F51', secondary: '#833D3F' },
  fx: { primary: '#8A611E', secondary: '#6C4B17' },
  loop: { primary: '#496777', secondary: '#374F5C' },
  'multi-sound': { primary: '#5D625C', secondary: '#464B45' },
  other: { primary: '#5D625C', secondary: '#464B45' },
};

export const MiniWaveform: React.FC<MiniWaveformProps> = memo(({
  audioBuffer,
  sampleId,
  type = 'other',
  isPlaying = false,
  progress = 0,
  width = 110,
  height = 26,
  slices = [],
  color,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioBuffer) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.clearRect(0, 0, width, height);

    const numBars = Math.max(20, Math.floor(width / 2.5));
    const peaks = getPeaks(audioBuffer, numBars, sampleId);
    const colors = color
      ? { primary: color, secondary: color }
      : TYPE_COLORS[type] || TYPE_COLORS.other;

    const barWidth = Math.max(1.5, (width - numBars * 0.8) / numBars);
    const midY = height / 2;

    // Draw Slices indicator background if present
    if (slices && slices.length > 1 && audioBuffer.duration > 0) {
      slices.forEach((s) => {
        const xStart = (s.startSec / audioBuffer.duration) * width;
        ctx.fillStyle = s.color || 'rgba(0, 92, 170, 0.4)';
        ctx.fillRect(xStart, 0, 1, height);
      });
    }

    // Draw Waveform Bars
    for (let i = 0; i < numBars; i++) {
      const x = i * (barWidth + 0.8);
      const amp = Math.max(0.08, peaks[i]);
      const barHeight = Math.max(2, amp * (height * 0.85));

      const isPlayed = isPlaying && (x / width) <= progress;

      if (isPlayed) {
        ctx.fillStyle = colors.secondary;
      } else if (isPlaying) {
        ctx.fillStyle = colors.primary;
      } else {
        ctx.fillStyle = colors.primary;
        ctx.globalAlpha = 0.55;
      }

      // Rounded pill bar
      const topY = midY - barHeight / 2;
      ctx.beginPath();
      ctx.roundRect(x, topY, barWidth, barHeight, 1);
      ctx.fill();
    }

    ctx.globalAlpha = 1.0;

    // Playhead line
    if (isPlaying && progress > 0) {
      const playheadX = Math.min(width - 1, progress * width);
      ctx.fillStyle = '#B84608';
      ctx.shadowColor = colors.primary;
      ctx.shadowBlur = 0;
      ctx.fillRect(playheadX, 0, 1.5, height);
      ctx.shadowBlur = 0;
    }
  }, [audioBuffer, sampleId, type, isPlaying, progress, width, height, slices, color]);

  if (!audioBuffer) {
    return (
      <div
        style={{ width, height }}
        className="bg-(--rail) rounded border border-(--line) flex items-center justify-center"
      >
        <div className="w-8 h-[2px] bg-(--control) rounded" />
      </div>
    );
  }

  return (
    <div
      style={{ width, height }}
      onClick={onClick}
      className="relative rounded overflow-hidden bg-(--paper) border border-(--line) hover:border-(--control) transition-colors cursor-pointer shrink-0"
      title="Aperçu forme d'onde acoustique"
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${width}px`, height: `${height}px` }}
        className="block"
      />
    </div>
  );
});
