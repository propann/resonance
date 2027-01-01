/**
 * Le dessin de l'onde, hors de React (D01), en deux calques :
 *  - le fond (grille, spectrogramme, onde, tranches), lourd, refait seulement
 *    quand le son ou l'affichage change ;
 *  - le dessus (curseur, zone, enveloppe, lecture), léger, refait à chaque image.
 */
import type { SampleItem, SliceRegion } from '../../types/sample';
import type { MultiBandSampleData, SpectrogramData } from '../../services/spectrogramGenerator';
import { envelopeGainAt, MAX_ENVELOPE_GAIN, type GainPoint } from './gainEnvelope';
import type { getWaveformPalette } from './themes';
import { PLAYHEAD_HANDLE_PX, timeToX as timeToXOf, ZONE_HANDLE_PX } from './waveGeometry';
import { computeWaveColumns, computeWaveViewport } from './waveEnvelope';

interface WaveLayer {
  sample: SampleItem;
  zoomLevel: number;
  scrollOffset: number;
  draggingSliceIndex: number | null;
}

export interface WaveBackground extends WaveLayer {
  showChannels: 'both' | 'mono';
  showWaveform: boolean;
  showSpectrogram: boolean;
  showMultiBand: boolean;
  showPitchContour: boolean;
  showRmsEnvelope: boolean;
  showSliceMarkers: boolean;
  spectrogramOpacity: number;
  spectroData: SpectrogramData | null;
  multiBandData: MultiBandSampleData | null;
  themeColors: ReturnType<typeof getWaveformPalette>;
  activeSliceHover: SliceRegion | null;
  selectedSlice: SliceRegion | null;
}

export interface WaveOverlay extends WaveLayer {
  hoverTime: number | null;
  isCurrentSample: boolean;
  currentTime: number;
  zone: { startSec: number; endSec: number } | null;
  zoneDrag: 'start' | 'end' | 'band' | null;
  cursorSec: number | null;
  scrubSec: number | null;
  gainPoints: GainPoint[];
  isVolumeEditing: boolean;
  selectedPointId: string | null;
}

export function drawWaveBackground(ctx: CanvasRenderingContext2D, width: number, height: number, scene: WaveBackground): void {
  const { sample, zoomLevel, scrollOffset, showChannels, showWaveform, showSpectrogram, showMultiBand, showPitchContour, showRmsEnvelope, showSliceMarkers, spectrogramOpacity, spectroData, multiBandData, themeColors, activeSliceHover, selectedSlice, draggingSliceIndex } = scene;
  const buffer = sample.audioBuffer!;
  const numChannels = buffer.numberOfChannels;
  const duration = buffer.duration;
  const channelHeight = showChannels === 'both' && numChannels > 1 ? height / 2 : height;

  // 1. Deep Studio Background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, '#1C2326');
  bgGrad.addColorStop(1, '#161B1D');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. LAYER: SPECTROGRAM FFT WATERFALL HEATMAP (If enabled)
  if (showSpectrogram && spectroData) {
    ctx.save();
    ctx.globalAlpha = spectrogramOpacity;

    const { timeSlices, freqBins, magnitudes, maxMagnitude } = spectroData;
    const colWidth = (width * zoomLevel) / timeSlices;
    const binHeight = height / freqBins;

    for (let col = 0; col < timeSlices; col++) {
      const x = (col * colWidth) - scrollOffset;
      if (x + colWidth < 0 || x > width) continue;

      for (let b = 0; b < freqBins; b++) {
        const y = height - (b + 1) * binHeight;
        const mag = magnitudes[col * freqBins + b];
        const norm = Math.min(1, Math.pow(mag / maxMagnitude, 0.4)); // Gamma curve for acoustic perception

        if (norm > 0.03) {
          // Turbo / Magma spectral color map
          let r = 0, g = 0, bCol = 0;
          if (norm < 0.25) {
            // Deep blue to cyan
            const t = norm / 0.25;
            r = Math.floor(15 * (1 - t) + 0 * t);
            g = Math.floor(30 * (1 - t) + 180 * t);
            bCol = Math.floor(120 * (1 - t) + 255 * t);
          } else if (norm < 0.55) {
            // Cyan to Neon Green
            const t = (norm - 0.25) / 0.3;
            r = Math.floor(0 * (1 - t) + 16 * t);
            g = Math.floor(180 * (1 - t) + 240 * t);
            bCol = Math.floor(255 * (1 - t) + 100 * t);
          } else if (norm < 0.8) {
            // Green to Bright Amber/Yellow
            const t = (norm - 0.55) / 0.25;
            r = Math.floor(16 * (1 - t) + 255 * t);
            g = Math.floor(240 * (1 - t) + 220 * t);
            bCol = Math.floor(100 * (1 - t) + 0 * t);
          } else {
            // Yellow to Hot Red / White Peak
            const t = (norm - 0.8) / 0.2;
            r = 255;
            g = Math.floor(220 * (1 - t) + 80 * t);
            bCol = Math.floor(0 * (1 - t) + 180 * t);
          }

          ctx.fillStyle = `rgb(${r}, ${g}, ${bCol})`;
          ctx.fillRect(x, y, Math.ceil(colWidth) + 0.5, Math.ceil(binHeight) + 0.5);
        }
      }
    }
    ctx.restore();
  }

  // 3. Grid & Time Ruler (Subtle, sleek lines)
  ctx.strokeStyle = 'rgba(57, 69, 66, 0.3)';
  ctx.lineWidth = 1;
  const timeStep = duration > 10 ? 2.0 : duration > 3 ? 1.0 : duration > 1 ? 0.5 : 0.1;
  for (let t = 0; t <= duration; t += timeStep) {
    const x = ((t / duration) * width * zoomLevel) - scrollOffset;
    if (x >= 0 && x <= width) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();

      ctx.fillStyle = 'rgba(178, 195, 192, 0.7)';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillText(`${t.toFixed(1)}s`, x + 4, 12);
    }
  }

  // Center Zero-Crossing Horizontal Axes
  ctx.strokeStyle = 'rgba(57, 69, 66, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, channelHeight / 2);
  ctx.lineTo(width, channelHeight / 2);
  if (showChannels === 'both' && numChannels > 1) {
    ctx.moveTo(0, channelHeight + channelHeight / 2);
    ctx.lineTo(width, channelHeight + channelHeight / 2);
  }
  ctx.stroke();

  // 4. LAYER: SLICES & TRANSIENT REGIONS (If enabled)
  if (showSliceMarkers && sample.slices && sample.slices.length > 0) {
    sample.slices.forEach((slice, idx) => {
      const xStart = ((slice.startSec / duration) * width * zoomLevel) - scrollOffset;
      const xEnd = ((slice.endSec / duration) * width * zoomLevel) - scrollOffset;
      const sliceWidth = Math.max(2, xEnd - xStart);

      const isHovered = activeSliceHover?.id === slice.id;
      const isSelected = selectedSlice?.id === slice.id;
      const isBeingDragged = draggingSliceIndex === idx;

      // Slice Background Zone Tint
      ctx.fillStyle = isBeingDragged
        ? 'rgba(147, 201, 255, 0.22)'
        : isSelected
        ? 'rgba(147, 201, 255, 0.14)'
        : isHovered
        ? 'rgba(195, 172, 234, 0.12)'
        : idx % 2 === 0
        ? 'rgba(57, 69, 66, 0.15)'
        : 'rgba(0, 0, 0, 0.1)';
      ctx.fillRect(xStart, 0, sliceWidth, height);

      // Slice boundary vertical line
      ctx.strokeStyle = isBeingDragged ? '#FF9A4D' : isSelected ? '#93C9FF' : slice.color || '#93C9FF';
      ctx.lineWidth = isBeingDragged || isSelected ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(xStart, 0);
      ctx.lineTo(xStart, height);
      ctx.stroke();

      // Sleek Draggable Marker Pill (P1, P2...)
      if (xStart >= -40 && xStart <= width) {
        const pillWidth = 28;
        const pillHeight = 16;
        ctx.fillStyle = isBeingDragged ? '#FF9A4D' : isSelected ? '#93C9FF' : slice.color || '#93C9FF';
        
        // Draw rounded badge tag
        ctx.beginPath();
        ctx.roundRect(xStart, 0, pillWidth, pillHeight, [0, 0, 4, 0]);
        ctx.fill();

        ctx.fillStyle = '#191F21';
        ctx.font = 'bold 9px "JetBrains Mono", sans-serif';
        ctx.fillText(`P${slice.index}`, xStart + 4, 11);
      }
    });
  }

  // 5. LAYER: MULTI-BAND SPECTRAL COLORATION (If enabled)
  if (showMultiBand && multiBandData) {
    const { lowBand, midBand, highBand, pointsCount } = multiBandData;
    const stepX = (width * zoomLevel) / pointsCount;
    const center = height / 2;
    const ampScale = height * 0.45;

    for (let p = 0; p < pointsCount; p++) {
      const x = (p * stepX) - scrollOffset;
      if (x < -2 || x > width + 2) continue;

      const lowVal = lowBand[p] * ampScale;
      const midVal = midBand[p] * ampScale;
      const highVal = highBand[p] * ampScale;

      // 1. Bass / Sub (Red / Magenta)
      if (lowVal > 1) {
        ctx.fillStyle = 'rgba(255, 159, 159, 0.85)';
        ctx.fillRect(x, center - lowVal, Math.ceil(stepX) + 0.5, lowVal * 2);
      }
      // 2. Mids (Cyan / Green)
      if (midVal > 1) {
        ctx.fillStyle = 'rgba(147, 201, 255, 0.75)';
        ctx.fillRect(x, center - midVal, Math.ceil(stepX) + 0.5, midVal * 2);
      }
      // 3. Highs / Air (Yellow / Bright White)
      if (highVal > 1) {
        ctx.fillStyle = 'rgba(255, 154, 77, 0.9)';
        ctx.fillRect(x, center - highVal, Math.ceil(stepX) + 0.5, highVal * 2);
      }
    }
  }

  // 6. LAYER: ULTRA HD SMOOTH VECTOR WAVEFORM (If enabled)
  if (showWaveform) {
    const channelsToDraw = showChannels === 'both' && numChannels > 1 ? 2 : 1;

    for (let c = 0; c < channelsToDraw; c++) {
      const channelData = buffer.getChannelData(c);
      const chOffset = c * channelHeight;
      const chCenter = chOffset + channelHeight / 2;
      const maxAmp = channelHeight * 0.46;

      const { startSample, samplesPerPixel } = computeWaveViewport(
        channelData.length,
        zoomLevel,
        scrollOffset,
        width
      );

      // Sub-sample peaks for smooth path construction
      const numPoints = Math.ceil(width);
      const topPoints: Array<{ x: number; y: number }> = [];
      const bottomPoints: Array<{ x: number; y: number }> = [];
      const rmsPoints: Array<{ x: number; yTop: number; yBottom: number }> = [];

      for (const col of computeWaveColumns(channelData, startSample, samplesPerPixel, numPoints)) {
        const yMax = chCenter - col.max * maxAmp;
        const yMin = chCenter - col.min * maxAmp;
        const yRmsTop = chCenter - col.rms * maxAmp * 0.85;
        const yRmsBottom = chCenter + col.rms * maxAmp * 0.85;

        topPoints.push({ x: col.x, y: yMax });
        bottomPoints.push({ x: col.x, y: yMin });
        rmsPoints.push({ x: col.x, yTop: yRmsTop, yBottom: yRmsBottom });
      }

      if (topPoints.length > 1) {
        // A. Fill Outer Peak Gradient
        const waveGrad = ctx.createLinearGradient(0, chOffset, 0, chOffset + channelHeight);
        if (c === 0) {
          waveGrad.addColorStop(0, themeColors.gradientTop);
          waveGrad.addColorStop(0.5, themeColors.gradientBottom);
          waveGrad.addColorStop(1, themeColors.gradientTop);
        } else {
          waveGrad.addColorStop(0, 'rgba(195, 172, 234, 0.75)');
          waveGrad.addColorStop(0.5, 'rgba(195, 172, 234, 0.05)');
          waveGrad.addColorStop(1, 'rgba(195, 172, 234, 0.75)');
        }

        ctx.beginPath();
        ctx.moveTo(topPoints[0].x, topPoints[0].y);
        for (let i = 1; i < topPoints.length; i++) {
          ctx.lineTo(topPoints[i].x, topPoints[i].y);
        }
        for (let i = bottomPoints.length - 1; i >= 0; i--) {
          ctx.lineTo(bottomPoints[i].x, bottomPoints[i].y);
        }
        ctx.closePath();
        ctx.fillStyle = waveGrad;
        ctx.fill();

        // B. Inner RMS Energy Core (Solid Punch Body)
        if (showRmsEnvelope) {
          ctx.beginPath();
          ctx.moveTo(rmsPoints[0].x, rmsPoints[0].yTop);
          for (let i = 1; i < rmsPoints.length; i++) {
            ctx.lineTo(rmsPoints[i].x, rmsPoints[i].yTop);
          }
          for (let i = rmsPoints.length - 1; i >= 0; i--) {
            ctx.lineTo(rmsPoints[i].x, rmsPoints[i].yBottom);
          }
          ctx.closePath();
          ctx.fillStyle = c === 0 ? 'rgba(147, 201, 255, 0.28)' : 'rgba(195, 172, 234, 0.25)';
          ctx.fill();
        }

        // C. Crisp Vector Contour Stroke with Glow
        ctx.save();
        ctx.shadowColor = c === 0 ? themeColors.glow : 'rgba(195, 172, 234, 0.4)';
        ctx.shadowBlur = 0;
        ctx.strokeStyle = c === 0 ? themeColors.primary : themeColors.secondary;
        ctx.lineWidth = 1.2;

        // Draw Top Outline
        ctx.beginPath();
        ctx.moveTo(topPoints[0].x, topPoints[0].y);
        for (let i = 1; i < topPoints.length; i++) {
          ctx.lineTo(topPoints[i].x, topPoints[i].y);
        }
        ctx.stroke();

        // Draw Bottom Outline
        ctx.beginPath();
        ctx.moveTo(bottomPoints[0].x, bottomPoints[0].y);
        for (let i = 1; i < bottomPoints.length; i++) {
          ctx.lineTo(bottomPoints[i].x, bottomPoints[i].y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  // 7. LAYER: PITCH TRACKER F0 CONTOUR (If enabled)
  if (showPitchContour && multiBandData) {
    const { pitchContour, pointsCount } = multiBandData;
    const stepX = (width * zoomLevel) / pointsCount;

    ctx.save();
    ctx.strokeStyle = '#FF9A4D';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#FF9A4D';
    ctx.shadowBlur = 0;
    ctx.beginPath();

    let isDrawing = false;
    for (let p = 0; p < pointsCount; p++) {
      const hz = pitchContour[p];
      const x = (p * stepX) - scrollOffset;

      if (hz > 40 && hz < 1200) {
        // Map Hz (40Hz to 1000Hz) to Y position (log scale)
        const normPitch = Math.log2(hz / 40) / Math.log2(1000 / 40);
        const y = height - (normPitch * height * 0.8 + height * 0.1);

        if (!isDrawing) {
          ctx.moveTo(x, y);
          isDrawing = true;
        } else {
          ctx.lineTo(x, y);
        }
      } else {
        isDrawing = false;
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function drawWaveOverlay(ctx: CanvasRenderingContext2D, width: number, height: number, scene: WaveOverlay): void {
  const { sample, zoomLevel, scrollOffset, draggingSliceIndex, hoverTime, isCurrentSample, currentTime, zone, zoneDrag, cursorSec, scrubSec, gainPoints, isVolumeEditing, selectedPointId } = scene;
  const duration = sample.audioBuffer!.duration;

  // 8. Hover Scrub Guideline & Tooltip
  if (hoverTime !== null) {
    const hoverX = ((hoverTime / duration) * width * zoomLevel) - scrollOffset;
    if (hoverX >= 0 && hoverX <= width) {
      ctx.strokeStyle = draggingSliceIndex !== null ? '#FF9A4D' : 'rgba(104, 120, 115, 0.9)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverX, 0);
      ctx.lineTo(hoverX, height);
      ctx.stroke();
      ctx.setLineDash([]);

      // Time Pill Tooltip
      ctx.fillStyle = '#191F21';
      ctx.beginPath();
      ctx.roundRect(hoverX + 6, height - 26, 75, 20, 4);
      ctx.fill();
      ctx.strokeStyle = draggingSliceIndex !== null ? '#FF9A4D' : '#93C9FF';
      ctx.stroke();

      ctx.fillStyle = draggingSliceIndex !== null ? '#FF9A4D' : '#93C9FF';
      ctx.font = 'bold 9px "JetBrains Mono", monospace';
      ctx.fillText(`${(hoverTime * 1000).toFixed(0)} ms`, hoverX + 12, height - 12);
    }
  }

  // 8b. LAYER: FREE ZONE (alt-drag selection)
  if (zone) {
    const zoneX = ((zone.startSec / duration) * width * zoomLevel) - scrollOffset;
    const zoneEndX = ((zone.endSec / duration) * width * zoomLevel) - scrollOffset;
    const zoneWidth = Math.max(1, zoneEndX - zoneX);

    ctx.save();
    ctx.fillStyle = 'rgba(255, 154, 77, 0.14)';
    ctx.fillRect(zoneX, 0, zoneWidth, height);
    ctx.strokeStyle = '#FF9A4D';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(zoneX, 0);
    ctx.lineTo(zoneX, height);
    ctx.moveTo(zoneEndX, 0);
    ctx.lineTo(zoneEndX, height);
    ctx.stroke();

    // Square grab handles at the top of each edge, plus the band between
    // them: drag an edge to resize, drag the band to slide the whole zone.
    ctx.fillStyle = zoneDrag ? '#DAE5DF' : '#FF9A4D';
    ctx.fillRect(zoneX - ZONE_HANDLE_PX / 2, 0, ZONE_HANDLE_PX, ZONE_HANDLE_PX);
    ctx.fillRect(zoneEndX - ZONE_HANDLE_PX / 2, 0, ZONE_HANDLE_PX, ZONE_HANDLE_PX);
    ctx.fillStyle = 'rgba(255, 154, 77, 0.45)';
    ctx.fillRect(zoneX + ZONE_HANDLE_PX / 2, 2, Math.max(0, zoneWidth - ZONE_HANDLE_PX), 4);

    // Duration pill, kept inside the canvas at the zone's left edge.
    const label = `${(zone.endSec - zone.startSec).toFixed(3)} s`;
    ctx.font = 'bold 9px "JetBrains Mono", monospace';
    const pillWidth = ctx.measureText(label).width + 14;
    const pillX = Math.max(2, Math.min(width - pillWidth - 2, zoneX + 4));
    ctx.fillStyle = '#191F21';
    ctx.beginPath();
    ctx.roundRect(pillX, 22, pillWidth, 18, 4);
    ctx.fill();
    ctx.strokeStyle = '#FF9A4D';
    ctx.stroke();
    ctx.fillStyle = '#FF9A4D';
    ctx.fillText(label, pillX + 7, 35);
    ctx.restore();
  }

  // 8c. LAYER: VOLUME ENVELOPE (shown once it has points, editable on demand)
  if (isVolumeEditing || gainPoints.length > 0) {
    const gainToY = (gain: number) => height * (1 - gain / MAX_ENVELOPE_GAIN);
    const timeToX = (t: number) =>
      timeToXOf(t, { durationSec: duration, width, zoom: zoomLevel, scrollOffset });
    ctx.save();

    // Unity reference (0 dB)
    ctx.strokeStyle = isVolumeEditing ? 'rgba(147, 201, 255, 0.35)' : 'rgba(147, 201, 255, 0.15)';
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(0, gainToY(1));
    ctx.lineTo(width, gainToY(1));
    ctx.stroke();
    ctx.setLineDash([]);

    // The envelope itself, held flat before the first and after the last point
    ctx.strokeStyle = isVolumeEditing ? '#93C9FF' : 'rgba(147, 201, 255, 0.5)';
    ctx.lineWidth = isVolumeEditing ? 2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(0, gainToY(envelopeGainAt(gainPoints, 0)));
    gainPoints.forEach((point) => ctx.lineTo(timeToX(point.timeSec), gainToY(point.gain)));
    ctx.lineTo(width, gainToY(envelopeGainAt(gainPoints, duration)));
    ctx.stroke();

    gainPoints.forEach((point) => {
      const px = timeToX(point.timeSec);
      const py = gainToY(point.gain);
      const isPointSelected = selectedPointId === point.id;
      ctx.beginPath();
      ctx.arc(px, py, isPointSelected ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isPointSelected ? '#DAE5DF' : '#93C9FF';
      ctx.fill();
      ctx.strokeStyle = '#93C9FF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (isPointSelected) {
        const db = point.gain > 0 ? 20 * Math.log10(point.gain) : -Infinity;
        const dbLabel = db === -Infinity ? '-∞ dB' : `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.fillStyle = '#93C9FF';
        ctx.fillText(dbLabel, Math.min(width - 52, px + 8), Math.max(12, py - 8));
      }
    });
    ctx.restore();
  }

  // 9. Active Playhead Neon Cursor — while scrubbing it follows the hand,
  // otherwise the engine's clock, and when nothing plays it stays parked
  // where the user last dropped it.
  const headSec = scrubSec ?? (isCurrentSample ? currentTime : cursorSec);
  if (headSec !== null) {
    const playheadX = ((headSec / duration) * width * zoomLevel) - scrollOffset;
    if (playheadX >= 0 && playheadX <= width) {
      ctx.save();
      ctx.shadowColor = '#93C9FF';
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#DAE5DF';
      ctx.fillRect(playheadX - 1, 0, 2, height);

      // Square grab handle on top, glowing diamond at the bottom
      ctx.fillStyle = scrubSec !== null ? '#DAE5DF' : '#93C9FF';
      ctx.fillRect(playheadX - PLAYHEAD_HANDLE_PX / 2, 0, PLAYHEAD_HANDLE_PX, PLAYHEAD_HANDLE_PX);
      ctx.fillStyle = '#93C9FF';
      ctx.beginPath();
      ctx.moveTo(playheadX, height - 8);
      ctx.lineTo(playheadX - 5, height);
      ctx.lineTo(playheadX + 5, height);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }
}
