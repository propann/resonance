import { OP1_VOLUME_UNITY } from '../services/hardware/op1og';
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  Square,
  Repeat,
  RotateCcw,
  Volume2,
  Scissors,
  ChevronLeft,
  ChevronRight,
  Activity,
  Magnet,
  Layers,
  Check,
  Info,
  Sliders,
  Copy,
  X,
} from 'lucide-react';
import { SampleItem, SliceRegion, SampleType } from '../types/sample';
import { audioEngine, PlaybackState } from '../services/audioEngine';
import { extractSlicesToWavBlobs, encodeOp1AiffPatch } from '../services/op1PatchEncoder';
import { classifySample } from '../services/audioAnalyzer';
import {
  generateSpectrogram,
  generateMultiBandData,
  SpectrogramData,
  MultiBandSampleData,
} from '../services/spectrogramGenerator';
import { AudioVisualizationGuideModal } from './AudioVisualizationGuideModal';
import { useAudition } from '../stores/transportStore';
import { getWaveformPalette, type WaveformColorTheme } from './waveform/themes';import {
  MAX_ENVELOPE_GAIN,
  envelopeGainAt,
  renderRegionChannels,
  sortGainPoints,
  type GainPoint,
} from './waveform/gainEnvelope';
import {
  hitTest,
  panBy,
  ZOOM_WHEEL_STEP,
  zoomAtPoint,
  normaliseZone,
  timeToX as timeToXOf,
  xToTime,
  MIN_ZONE_SEC,
  PLAYHEAD_HANDLE_PX,
  ZONE_HANDLE_PX,
  type WaveView,
} from './waveform/waveGeometry';
import { audioBufferToWavBlob } from '../services/audioConverter';
import { computeWaveColumns, computeWaveViewport } from './waveform/waveEnvelope';


interface WaveformCanvasProps {
  height?: number;
  sample: SampleItem;
  onNextSample?: () => void;
  onPrevSample?: () => void;
  onUpdateSlices?: (sampleId: string, slices: SliceRegion[]) => void;
  onAddExtractedSamples?: (
    newSamples: Array<{ fileName: string; blob: Blob; audioBuffer: AudioBuffer; duration: number }>
  ) => void;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  height,
  sample,
  onNextSample,
  onPrevSample,
  onUpdateSlices,
  onAddExtractedSamples,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Playback & Zoom
  const [playbackState, setPlaybackState] = useState<PlaybackState>(audioEngine.getState());
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [scrollOffset, setScrollOffset] = useState<number>(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [activeSliceHover, setActiveSliceHover] = useState<SliceRegion | null>(null);
  const [selectedSlice, setSelectedSlice] = useState<SliceRegion | null>(null);
  const [showChannels] = useState<'both' | 'mono'>('both');
  const [snapToZeroCrossing, setSnapToZeroCrossing] = useState<boolean>(true);
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [extractSuccessMsg, setExtractSuccessMsg] = useState<string | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(false);

  // Free zone (alt-drag): an arbitrary sub-region of the sample, independent
  // of the pad slices, that can be auditioned or copied out as a new sample.
  const [zone, setZone] = useState<{ startSec: number; endSec: number } | null>(null);
  const zoneAnchorRef = useRef<number | null>(null);
  const [isCopyingZone, setIsCopyingZone] = useState<boolean>(false);
  /** Which zone edge (or the whole band) the top handles are dragging. */
  const [zoneDrag, setZoneDrag] = useState<'start' | 'end' | 'band' | null>(null);
  const bandDragRef = useRef<{ grabSec: number; startSec: number; endSec: number } | null>(null);

  // Playhead: its own square handle at the top, and the position the user
  // parked it at (playback and the space bar start from there).
  const [cursorSec, setCursorSec] = useState<number | null>(null);
  const [scrubSec, setScrubSec] = useState<number | null>(null);

  // Automatic fades applied at the edges of a copied / auditioned zone.
  const [fadeInMs, setFadeInMs] = useState<number>(5);
  const [fadeOutMs, setFadeOutMs] = useState<number>(5);

  // Volume envelope drawn over the wave: click the line to add a point, drag a
  // point to set its level, Suppr to delete the selected one.
  const [gainPoints, setGainPoints] = useState<GainPoint[]>([]);
  const [isVolumeEditing, setIsVolumeEditing] = useState<boolean>(false);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [draggingPointId, setDraggingPointId] = useState<string | null>(null);

  // Visual Display Modes & Layers
  const [showWaveform, setShowWaveform] = useState<boolean>(true);
  const [showSpectrogram, setShowSpectrogram] = useState<boolean>(false);
  const [showMultiBand, setShowMultiBand] = useState<boolean>(false);
  const [showPitchContour, setShowPitchContour] = useState<boolean>(false);
  const [showRmsEnvelope, setShowRmsEnvelope] = useState<boolean>(true);
  const [showStereoVu, setShowStereoVu] = useState<boolean>(true);
  const [showSliceMarkers] = useState<boolean>(true);
  const [spectrogramOpacity, setSpectrogramOpacity] = useState<number>(0.65);
  const [colorTheme, setColorTheme] = useState<WaveformColorTheme>('signal-lab');
  // Modes, couches et palette se replient derrière un seul bouton : la vue
  // de lecture reste épurée, la configuration d'affichage est à la demande.
  const [displayCfgOpen, setDisplayCfgOpen] = useState<boolean>(false);

  // Dragging Marker State
  const [draggingSliceIndex, setDraggingSliceIndex] = useState<number | null>(null);
  const [isHoveringMarker, setIsHoveringMarker] = useState<boolean>(false);

  // Live Meter Levels (Peak & RMS in dB)
  const [liveMeterL, setLiveMeterL] = useState<{ peakDb: number; rmsDb: number }>({ peakDb: -60, rmsDb: -60 });

  // Subscribe to audio engine updates
  useEffect(() => {
    const unsubPlayback = audioEngine.subscribe((st) => {
      setPlaybackState(st);
    });

    const unsubAnalyser = audioEngine.subscribeAnalyser((timeData) => {
      // Calculate live peak and RMS for VU-meters
      let sumSq = 0;
      let peak = 0;
      for (let i = 0; i < timeData.length; i++) {
        const val = (timeData[i] - 128) / 128;
        const absVal = Math.abs(val);
        if (absVal > peak) peak = absVal;
        sumSq += val * val;
      }
      const rms = Math.sqrt(sumSq / timeData.length) || 1e-6;
      const peakDb = 20 * Math.log10(Math.max(1e-4, peak));
      const rmsDb = 20 * Math.log10(Math.max(1e-4, rms));

      setLiveMeterL({ peakDb, rmsDb });
    });

    return () => {
      unsubPlayback();
      unsubAnalyser();
    };
  }, []);

  const isCurrentSample = playbackState.sampleId === sample.id;
  // When a zone is auditioned we play a rendered cut, so the engine's clock
  // starts at 0: shift it back onto the source timeline for the playhead.
  const [playbackOffsetSec, setPlaybackOffsetSec] = useState<number>(0);
  const currentTime = isCurrentSample ? playbackState.currentTime + playbackOffsetSec : 0;
  const isPlaying = isCurrentSample && playbackState.isPlaying;

  // « 0,50 s » pour un son court, « 1:05 » au-delà d'une minute.
  const formatTimeStr = (sec: number) =>
    sec < 60
      ? `${sec.toFixed(2).replace('.', ',')} s`
      : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  // Find nearest zero crossing point in samples to prevent clicks
  const findZeroCrossing = useCallback(
    (targetSec: number): number => {
      if (!sample.audioBuffer || !snapToZeroCrossing) return targetSec;
      const data = sample.audioBuffer.getChannelData(0);
      const sr = sample.audioBuffer.sampleRate;
      const targetSample = Math.floor(targetSec * sr);
      const searchRadius = Math.floor(sr * 0.003); // ±3ms search window

      let bestSample = targetSample;
      let minDiff = Infinity;

      for (let s = Math.max(0, targetSample - searchRadius); s < Math.min(data.length - 1, targetSample + searchRadius); s++) {
        if ((data[s] >= 0 && data[s + 1] < 0) || (data[s] < 0 && data[s + 1] >= 0)) {
          const dist = Math.abs(s - targetSample);
          if (dist < minDiff) {
            minDiff = dist;
            bestSample = s;
          }
        }
      }

      return bestSample / sr;
    },
    [sample.audioBuffer, snapToZeroCrossing]
  );

  // Acoustic Recognition Analysis Summary
  const acousticAnalysis = useMemo(() => {
    if (!sample.audioBuffer) return null;
    return classifySample(
      sample.audioBuffer,
      sample.name,
      {
        peakDb: sample.peakDb,
        rmsDb: sample.rmsDb,
        spectralCentroid: sample.spectralCentroid,
        zeroCrossingRate: sample.zeroCrossingRate,
        dynamicRangeDb: sample.dynamicRangeDb,
        sustainFactor: 0.5,
      },
      sample.slices?.length || 0
    );
  }, [sample]);

  // Compute or get cached Spectrogram & Multi-Band Data
  const spectroData = useMemo<SpectrogramData | null>(() => {
    if (!sample.audioBuffer || !showSpectrogram) return null;
    return generateSpectrogram(sample.audioBuffer, 500, 70);
  }, [sample.audioBuffer, showSpectrogram]);

  const multiBandData = useMemo<MultiBandSampleData | null>(() => {
    if (!sample.audioBuffer || (!showMultiBand && !showPitchContour && !showRmsEnvelope)) return null;
    return generateMultiBandData(sample.audioBuffer, 900);
  }, [sample.audioBuffer, showMultiBand, showPitchContour, showRmsEnvelope]);

  // Theme color palette definitions
  const themeColors = useMemo(() => getWaveformPalette(colorTheme), [colorTheme]);

  // ========================================================
  // MAIN HIGH-DEFINITION VECTOR WAVEFORM & SPECTRAL RENDERER
  // ========================================================
  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sample.audioBuffer) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const buffer = sample.audioBuffer;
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
  }, [
    sample,
    zoomLevel,
    scrollOffset,
    showChannels,
    showWaveform,
    showSpectrogram,
    showMultiBand,
    showPitchContour,
    showRmsEnvelope,
    showSliceMarkers,
    spectrogramOpacity,
    spectroData,
    multiBandData,
    themeColors,
    activeSliceHover,
    selectedSlice,
    draggingSliceIndex,
    hoverTime,
    isCurrentSample,
    currentTime,
    zone,
    zoneDrag,
    cursorSec,
    scrubSec,
    gainPoints,
    isVolumeEditing,
    selectedPointId,
  ]);

  useEffect(() => {
    drawWaveform();
  }, [drawWaveform]);

  // A zone and its envelope belong to one sample's timeline.
  useEffect(() => {
    zoneAnchorRef.current = null;
    setZone(null);
    setZoneDrag(null);
    setGainPoints([]);
    setSelectedPointId(null);
    setPlaybackOffsetSec(0);
    setCursorSec(null);
    setScrubSec(null);
    // Un autre sample se lit depuis son début, pas au zoom où l'on était.
    setZoomLevel(1);
    setScrollOffset(0);
  }, [sample.id]);

  // Molette : Ctrl/⌘ zoome autour du curseur, Maj fait défiler latéralement.
  // Écouteur natif (pas `onWheel`) parce que React attache la molette en
  // passif : `preventDefault` y serait ignoré et la page défilerait aussi.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      const width = canvas.clientWidth;
      if (width <= 0) return;
      const view = {
        durationSec: sample.duration || 0,
        width,
        zoom: zoomLevel,
        scrollOffset,
      };
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const cursorX = event.clientX - canvas.getBoundingClientRect().left;
        const next = zoomAtPoint(
          view,
          cursorX,
          event.deltaY < 0 ? ZOOM_WHEEL_STEP : 1 / ZOOM_WHEEL_STEP
        );
        setZoomLevel(next.zoom);
        setScrollOffset(next.scrollOffset);
      } else if (event.shiftKey) {
        event.preventDefault();
        setScrollOffset(panBy(view, event.deltaY));
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [sample.duration, zoomLevel, scrollOffset]);

  // Suppr / Retour arrière removes the selected envelope point.
  useEffect(() => {
    if (!selectedPointId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.code !== 'Delete' && e.code !== 'Backspace') return;
      e.preventDefault();
      setGainPoints((current) => current.filter((point) => point.id !== selectedPointId));
      setSelectedPointId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPointId]);

  /** The view as the geometry helpers describe it. */
  const viewOf = (rect: DOMRect): WaveView => ({
    durationSec: sample.audioBuffer?.duration ?? 0,
    width: rect.width,
    zoom: zoomLevel,
    scrollOffset,
  });

  // Convert client X to buffer time in seconds
  const getCanvasTimeFromEvent = (e: React.MouseEvent<HTMLCanvasElement>): number => {
    const canvas = canvasRef.current;
    if (!canvas || !sample.audioBuffer) return 0;
    const rect = canvas.getBoundingClientRect();
    return xToTime(e.clientX - rect.left, viewOf(rect));
  };

  // Mouse Interaction: Click & Drag Slice Boundaries
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !sample.audioBuffer) return;

    const rawTime = getCanvasTimeFromEvent(e);
    const duration = sample.audioBuffer.duration;
    const rect = canvas.getBoundingClientRect();

    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    // Alt-drag draws a free zone; it must win over every other gesture.
    if (e.altKey) {
      zoneAnchorRef.current = rawTime;
      setZone({ startSec: rawTime, endSec: rawTime });
      return;
    }

    // Which gesture this press belongs to is decided by `hitTest`, where the
    // order between overlapping targets is written down and tested. Acting on
    // the answer is all that is left here.
    const grab = hitTest(localX, localY, {
      view: viewOf(rect),
      height: rect.height,
      zone,
      playheadSec: isCurrentSample ? currentTime : cursorSec,
      isVolumeEditing,
      envelopePoints: gainPoints,
      gainAt: (t) => envelopeGainAt(gainPoints, t),
      maxEnvelopeGain: MAX_ENVELOPE_GAIN,
      slices: sample.slices ?? [],
    });

    switch (grab.kind) {
      case 'zone-start':
        setZoneDrag('start');
        return;
      case 'zone-end':
        setZoneDrag('end');
        return;
      case 'zone-band':
        bandDragRef.current = { grabSec: rawTime, startSec: zone!.startSec, endSec: zone!.endSec };
        setZoneDrag('band');
        return;
      case 'playhead':
        setScrubSec(rawTime);
        return;
      case 'envelope-point':
        setSelectedPointId(grab.id);
        setDraggingPointId(grab.id);
        return;
      case 'envelope-line': {
        const point: GainPoint = {
          id: `gp-${Date.now().toString(36)}-${Math.round(rawTime * 1000)}`,
          timeSec: rawTime,
          gain: envelopeGainAt(gainPoints, rawTime),
        };
        setGainPoints((current) => sortGainPoints([...current, point]));
        setSelectedPointId(point.id);
        setDraggingPointId(point.id);
        return;
      }
      case 'slice-marker':
        setDraggingSliceIndex(grab.index);
        setSelectedSlice(sample.slices![grab.index]);
        return;
      case 'none':
        // While editing the volume line the wave is a canvas, not a transport:
        // a press that grabbed nothing clears the selection and stops there.
        if (isVolumeEditing) {
          setSelectedPointId(null);
          return;
        }
        break;
    }

    // Normal click: select slice or play from clicked point
    const clickedSlice = sample.slices?.find(
      (s) => rawTime >= s.startSec && rawTime <= s.endSec
    );

    if (clickedSlice) {
      setSelectedSlice(clickedSlice);
    }

    if (e.shiftKey) {
      handleAddNewMarkerAt(rawTime);
      return;
    }

    if (sample.audioBuffer) {
      setCursorSec(rawTime);
      setPlaybackOffsetSec(0);
      audioEngine.play(sample.audioBuffer, sample.id, {
        startSec: rawTime,
        endSec: clickedSlice ? clickedSlice.endSec : duration,
      });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !sample.audioBuffer) return;

    const rawTime = getCanvasTimeFromEvent(e);
    const rect = canvas.getBoundingClientRect();
    const duration = sample.audioBuffer.duration;

    setHoverTime(rawTime);

    if (zoneAnchorRef.current !== null) {
      const zoneAnchor = zoneAnchorRef.current;
      setZone({
        startSec: Math.min(zoneAnchor, rawTime),
        endSec: Math.max(zoneAnchor, rawTime),
      });
      return;
    }

    if (scrubSec !== null) {
      setScrubSec(rawTime);
      return;
    }

    if (zoneDrag) {
      setZone((current) => {
        if (!current) return current;
        if (zoneDrag === 'start') {
          return { ...current, startSec: Math.min(rawTime, current.endSec - MIN_ZONE_SEC) };
        }
        if (zoneDrag === 'end') {
          return { ...current, endSec: Math.max(rawTime, current.startSec + MIN_ZONE_SEC) };
        }
        const grab = bandDragRef.current;
        if (!grab) return current;
        const span = grab.endSec - grab.startSec;
        const shifted = Math.max(0, Math.min(duration - span, grab.startSec + (rawTime - grab.grabSec)));
        return { startSec: shifted, endSec: shifted + span };
      });
      return;
    }

    if (draggingPointId) {
      const localY = e.clientY - rect.top;
      const gain = Math.max(0, Math.min(MAX_ENVELOPE_GAIN, MAX_ENVELOPE_GAIN * (1 - localY / rect.height)));
      setGainPoints((current) =>
        sortGainPoints(
          current.map((point) =>
            point.id === draggingPointId ? { ...point, timeSec: rawTime, gain } : point
          )
        )
      );
      return;
    }

    // If currently dragging a slice marker:
    if (draggingSliceIndex !== null && sample.slices) {
      const snappedTime = findZeroCrossing(rawTime);
      const updatedSlices = [...sample.slices];
      const current = updatedSlices[draggingSliceIndex];

      const prevSlice = draggingSliceIndex > 0 ? updatedSlices[draggingSliceIndex - 1] : null;
      const minTime = prevSlice ? prevSlice.startSec + 0.02 : 0;
      const maxTime = current.endSec - 0.02;

      const clampedStart = Math.max(minTime, Math.min(maxTime, snappedTime));
      current.startSec = Math.round(clampedStart * 1000) / 1000;

      if (prevSlice) {
        prevSlice.endSec = current.startSec;
      }

      if (onUpdateSlices) {
        onUpdateSlices(sample.id, updatedSlices);
      }
      return;
    }

    // Check hover near markers
    let nearMarker = false;
    if (sample.slices) {
      for (let i = 0; i < sample.slices.length; i++) {
        const markerX = ((sample.slices[i].startSec / duration) * rect.width * zoomLevel) - scrollOffset;
        const clickX = e.clientX - rect.left;
        if (Math.abs(clickX - markerX) <= 8 || (clickX >= markerX && clickX <= markerX + 28 && e.clientY - rect.top <= 18)) {
          nearMarker = true;
          break;
        }
      }
    }
    setIsHoveringMarker(nearMarker);

    const hovered = sample.slices?.find(
      (s) => rawTime >= s.startSec && rawTime <= s.endSec
    );
    setActiveSliceHover(hovered || null);
  };

  /** Settle a zone drag: snap its edges, and drop an accidental alt-click. */
  const finishZoneDrag = () => {
    if (zoneAnchorRef.current === null) return;
    zoneAnchorRef.current = null;
    setZone((current) => {
      if (!current) return null;
      const settled = normaliseZone(current, sample.audioBuffer?.duration ?? 0);
      if (!settled) return null;
      return {
        startSec: findZeroCrossing(settled.startSec),
        endSec: findZeroCrossing(settled.endSec),
      };
    });
  };

  /** Settle a handle drag: snap the moved edges the same way a fresh zone is. */
  const finishHandleDrag = () => {
    if (!zoneDrag) return;
    const edge = zoneDrag;
    setZoneDrag(null);
    bandDragRef.current = null;
    setZone((current) =>
      current
        ? {
            startSec: edge === 'end' ? current.startSec : findZeroCrossing(current.startSec),
            endSec: edge === 'start' ? current.endSec : findZeroCrossing(current.endSec),
          }
        : current
    );
  };

  /** Drop the playhead where it was dragged; playback follows it live. */
  const finishScrub = () => {
    if (scrubSec === null) return;
    const target = scrubSec;
    setScrubSec(null);
    setCursorSec(target);
    // Une zone jouée est un son à part : son temps commence au début de la zone (N25).
    if (isCurrentSample) audioEngine.seek(Math.max(0, target - playbackOffsetSec));
  };

  const handleMouseUp = () => {
    finishZoneDrag();
    finishHandleDrag();
    finishScrub();
    if (draggingPointId) setDraggingPointId(null);
    if (draggingSliceIndex !== null) {
      setDraggingSliceIndex(null);
    }
  };

  const handleMouseLeave = () => {
    setHoverTime(null);
    setActiveSliceHover(null);
    finishZoneDrag();
    finishHandleDrag();
    finishScrub();
    if (draggingPointId) setDraggingPointId(null);
    if (draggingSliceIndex !== null) {
      setDraggingSliceIndex(null);
    }
  };

  // Add new slice marker at specific timestamp
  const handleAddNewMarkerAt = (timeSec: number) => {
    if (!sample.audioBuffer) return;
    const snappedTime = findZeroCrossing(timeSec);
    const existing = sample.slices ? [...sample.slices] : [];

    const targetIdx = existing.findIndex((s) => snappedTime > s.startSec && snappedTime < s.endSec);
    if (targetIdx >= 0) {
      const target = existing[targetIdx];
      const oldEnd = target.endSec;
      target.endSec = Math.round(snappedTime * 1000) / 1000;

      const newSlice: SliceRegion = {
        id: `slice-${existing.length + 1}-${Date.now().toString(36)}`,
        index: existing.length + 1,
        startSec: target.endSec,
        endSec: oldEnd,
        label: `Pad ${existing.length + 1}`,
        color: '#93C9FF',
      };

      existing.splice(targetIdx + 1, 0, newSlice);
      existing.forEach((s, i) => {
        s.index = i + 1;
        s.label = `Pad ${i + 1}`;
      });

      if (onUpdateSlices) onUpdateSlices(sample.id, existing);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rawTime = getCanvasTimeFromEvent(e);
    handleAddNewMarkerAt(rawTime);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!sample.slices || sample.slices.length <= 1) return;
    const rawTime = getCanvasTimeFromEvent(e);

    const hitIdx = sample.slices.findIndex((s) => Math.abs(s.startSec - rawTime) < 0.1);
    if (hitIdx > 0) {
      const updated = [...sample.slices];
      const prev = updated[hitIdx - 1];
      prev.endSec = updated[hitIdx].endSec;
      updated.splice(hitIdx, 1);
      updated.forEach((s, i) => {
        s.index = i + 1;
        s.label = `Pad ${i + 1}`;
      });
      if (onUpdateSlices) onUpdateSlices(sample.id, updated);
    }
  };

  // Action: Export Slices to WAV
  const handleExtractSlices = async () => {
    if (!sample.audioBuffer || !sample.slices || sample.slices.length === 0) return;
    setIsExtracting(true);
    try {
      const extracted = await extractSlicesToWavBlobs(sample.audioBuffer, sample.slices, sample.name.replace(/\.[^/.]+$/, ''));
      if (onAddExtractedSamples) {
        onAddExtractedSamples(extracted);
      }
      setExtractSuccessMsg(`${extracted.length} samples WAV découpés avec succès !`);
      setTimeout(() => setExtractSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Error extracting slices:', err);
    } finally {
      setIsExtracting(false);
    }
  };

  /**
   * The region as it is heard and exported: envelope baked in, edges faded.
   * Returns null when nothing has to be processed, so plain playback of the
   * whole sample keeps using the source buffer.
   */
  const renderProcessedRegion = useCallback(
    (startSec: number, endSec: number): AudioBuffer | null => {
      const buffer = sample.audioBuffer;
      if (!buffer) return null;
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
        buffer.getChannelData(c)
      );
      const rendered = renderRegionChannels(channels, buffer.sampleRate, {
        startSec,
        endSec,
        points: gainPoints,
        fadeInMs,
        fadeOutMs,
      });
      const out = audioEngine
        .getAudioContext()
        .createBuffer(buffer.numberOfChannels, rendered[0].length, buffer.sampleRate);
      rendered.forEach((data, channel) => out.copyToChannel(data, channel));
      return out;
    },
    [sample.audioBuffer, gainPoints, fadeInMs, fadeOutMs]
  );

  const handlePlayZone = () => {
    if (!sample.audioBuffer || !zone) return;
    const processed = renderProcessedRegion(zone.startSec, zone.endSec);
    if (!processed) return;
    setPlaybackOffsetSec(zone.startSec);
    audioEngine.play(processed, sample.id);
  };

  /** Copy the zone out as a brand-new library sample, leaving the source untouched. */
  const handleCopyZoneToNewSample = async () => {
    if (!sample.audioBuffer || !zone || !onAddExtractedSamples) return;
    setIsCopyingZone(true);
    try {
      const base = sample.name.replace(/\.[^/.]+$/, '');
      const processed = renderProcessedRegion(zone.startSec, zone.endSec);
      if (!processed) return;
      const blob = audioBufferToWavBlob(processed);
      const startMs = Math.round(zone.startSec * 1000);
      const endMs = Math.round(zone.endSec * 1000);
      onAddExtractedSamples([
        {
          fileName: `${base}_ZONE_${startMs}-${endMs}ms.wav`,
          blob,
          audioBuffer: processed,
          duration: processed.duration,
        },
      ]);
      setExtractSuccessMsg(`Zone de ${(zone.endSec - zone.startSec).toFixed(2)} s copiée dans un nouveau sample.`);
      setTimeout(() => setExtractSuccessMsg(null), 3500);
    } catch (err) {
      console.error('Erreur copie de la zone', err);
      setExtractSuccessMsg('Impossible de copier cette zone.');
      setTimeout(() => setExtractSuccessMsg(null), 3500);
    } finally {
      setIsCopyingZone(false);
    }
  };

  // Action: Export as OP-1 AIFF Patch
  const handleExportOp1Aiff = () => {
    if (!sample.audioBuffer || !sample.slices) return;
    const blob = encodeOp1AiffPatch(
      sample.audioBuffer,
      sample.slices.map((s) => ({
        id: s.id,
        name: s.label,
        type: (s.detectedType || sample.type) as SampleType,
        startSec: s.startSec,
        endSec: s.endSec,
        pitch: 0,
        reverse: false,
        playmode: 0,
        volume: OP1_VOLUME_UNITY,
      })),
      sample.name.replace(/\.[^/.]+$/, '')
    );

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sample.name.replace(/\.[^/.]+$/, '')}_OP1.aif`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * Play/stop the sample. A drawn zone wins over a selected slice: what you see
   * highlighted is what you hear, from the button and from the space bar alike.
   */
  const handlePlayToggle = () => {
    if (!sample.audioBuffer) return;
    if (isPlaying) {
      audioEngine.pause();
      return;
    }
    if (zone) {
      handlePlayZone();
      return;
    }
    // Envelope set but no zone: audition the whole sample through it.
    if (gainPoints.length > 0) {
      const processed = renderProcessedRegion(0, sample.audioBuffer.duration);
      if (processed) {
        setPlaybackOffsetSec(0);
        audioEngine.play(processed, sample.id);
        return;
      }
    }
    setPlaybackOffsetSec(0);
    audioEngine.play(sample.audioBuffer, sample.id, {
      startSec: selectedSlice ? selectedSlice.startSec : cursorSec ?? 0,
      endSec: selectedSlice ? selectedSlice.endSec : sample.audioBuffer.duration,
    });
  };

  // The space bar drives this view's transport while the library is on screen.
  useAudition(zone ? 'Zone sélectionnée' : 'Sample', handlePlayToggle);

  // Preset Layer Combinations
  const applyPreset = (preset: 'hd-glow' | 'spectro-combo' | 'multiband-dj' | 'full-lab') => {
    if (preset === 'hd-glow') {
      setShowWaveform(true);
      setShowSpectrogram(false);
      setShowMultiBand(false);
      setShowPitchContour(false);
      setShowRmsEnvelope(true);
      setShowStereoVu(true);
    } else if (preset === 'spectro-combo') {
      setShowWaveform(true);
      setShowSpectrogram(true);
      setShowMultiBand(false);
      setShowPitchContour(false);
      setShowRmsEnvelope(false);
      setShowStereoVu(true);
      setSpectrogramOpacity(0.6);
    } else if (preset === 'multiband-dj') {
      setShowWaveform(true);
      setShowSpectrogram(false);
      setShowMultiBand(true);
      setShowPitchContour(false);
      setShowRmsEnvelope(true);
      setShowStereoVu(true);
    } else if (preset === 'full-lab') {
      setShowWaveform(true);
      setShowSpectrogram(true);
      setShowMultiBand(true);
      setShowPitchContour(true);
      setShowRmsEnvelope(true);
      setShowStereoVu(true);
      setSpectrogramOpacity(0.5);
    }
  };

  return (
    <div
      id={`waveform-container-${sample.id}`}
      className="flex flex-col bg-(--display-bg) border border-(--display-grid) rounded p-2 select-none"
      ref={containerRef}
    >
      {/* ======================================================== */}
      {/* 1. TOP TRANSPORT & VISUALIZATION LAYER BAR              */}
      {/* ======================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-(--display-bg) border border-(--display-grid) mb-2">
        {/* Left: LCD Display & Acoustic Recognition */}
        <div className="order-1 flex min-w-0 items-center gap-2.5">
          <div className="px-2.5 py-1 bg-(--display-bg) border border-(--display-selection)/30 flex flex-col justify-center">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-mono text-(--display-muted)">
                {isPlaying ? 'Lecture' : sample.audioBuffer ? 'Prêt' : 'Chargement…'}
              </span>
              <span className="text-xs font-mono text-(--display-selection) font-bold truncate max-w-[170px]">
                {sample.name}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono text-(--display-selection) mt-0.5">
              <span>{formatTimeStr(currentTime)} / {formatTimeStr(sample.duration)}</span>
              {sample.key && <span className="text-(--display-marker)">• {sample.key}</span>}
              {sample.bpm && <span className="text-(--display-signal)">• {sample.bpm} BPM</span>}
              {sample.sampleRate > 0 && <span className="text-[#C3ACEA]">• {sample.sampleRate} Hz</span>}
            </div>
          </div>

          {/* AI/DSP Acoustic Recognition Badge */}
          {acousticAnalysis && (
            <div
              className="hidden lg:flex flex-col justify-center px-2 py-1 bg-(--display-bg) border border-[#C3ACEA]/40 text-[10px] font-mono"
              title="Analyse acoustique en temps réel : classification timbrale, transitoires, sub et envelope"
            >
              <div className="flex items-center gap-1 text-[#C3ACEA]">
                <Activity className="w-3 h-3" />
                <span className="font-bold uppercase text-(--display-selection)">
                  {acousticAnalysis.type.toUpperCase()}
                </span>
                {acousticAnalysis.acousticConfidence > 0 && (
                <span className="text-(--display-marker)">
                  ({Math.round(acousticAnalysis.acousticConfidence * 100)}%)
                </span>
                )}
              </div>
              <span className="text-[10px] text-(--display-muted) truncate max-w-[190px]">
                {acousticAnalysis.acousticDetails}
              </span>
            </div>
          )}
        </div>

        {/* Transport : sa propre ligne, pour ne jamais se couper en deux */}
        <div className="order-3 flex w-full flex-wrap items-center gap-1.5">
          {onPrevSample && (
            <button
              onClick={onPrevSample}
              className="p-1.5 bg-(--display-bg) text-(--display-muted) hover:text-white border border-(--display-grid) hover:bg-(--display-grid) transition"
              title="Sample précédent"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}

          {/* PLAY / PAUSE */}
          <button
            id="waveform-play-btn"
            onClick={handlePlayToggle}
            className={`px-3 py-1.5 text-xs font-mono flex items-center gap-1.5 font-bold transition ${
              isPlaying
                ? 'bg-(--display-marker) text-black hover:opacity-80'
                : 'bg-(--display-selection) text-black hover:opacity-80'
            }`}
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Écouter</span>
              </>
            )}
          </button>

          {/* STOP */}
          <button
            id="waveform-stop-btn"
            onClick={() => audioEngine.stop()}
            className="p-1.5 bg-(--display-bg) text-(--display-muted) hover:text-white border border-(--display-grid) hover:bg-(--display-grid) transition"
            title="Arrêter la lecture"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>

          {onNextSample && (
            <button
              onClick={onNextSample}
              className="p-1.5 bg-(--display-bg) text-(--display-muted) hover:text-white border border-(--display-grid) hover:bg-(--display-grid) transition"
              title="Sample suivant"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          {/* LOOP Switch */}
          <button
            id="waveform-loop-btn"
            onClick={() => audioEngine.toggleLoop()}
            className={`px-2 py-1 text-[10px] font-mono flex items-center gap-1 border transition ${
              playbackState.isLooping
                ? 'bg-(--display-selection)/20 text-(--display-selection) border-(--display-selection) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
            title="Lecture en boucle"
          >
            <Repeat className="w-3 h-3" />
            <span>Boucle</span>
          </button>

          {/* REVERSE Switch */}
          <button
            id="waveform-reverse-btn"
            onClick={() => audioEngine.toggleReverse()}
            className={`px-2 py-1 text-[10px] font-mono flex items-center gap-1 border transition ${
              playbackState.isReversed
                ? 'bg-(--display-selection)/20 text-(--display-selection) border-(--display-selection) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
            title="Inversion du son (Reverse)"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Inverser</span>
          </button>

          {/* Magnetic Zero-Crossing Snap Toggle */}
          <button
            onClick={() => setSnapToZeroCrossing(!snapToZeroCrossing)}
            className={`px-2 py-1 text-[10px] font-mono flex items-center gap-1 border transition ${
              snapToZeroCrossing
                ? 'bg-(--display-signal)/20 text-(--display-signal) border-(--display-signal) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid)'
            }`}
            title="Aimantation automatique aux passages à zéro (anti-clics)"
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden sm:inline">Anti-clic</span>
          </button>

          {/* Volume envelope editing */}
          <button
            onClick={() => {
              setIsVolumeEditing((current) => !current);
              setSelectedPointId(null);
            }}
            className={`px-2 py-1 text-[10px] font-mono flex items-center gap-1 border transition ${
              isVolumeEditing
                ? 'bg-(--display-selection)/20 text-(--display-selection) border-(--display-selection) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
            title="Ligne de volume : cliquer la ligne crée un point, glisser le règle, Suppr efface le point sélectionné"
          >
            <Volume2 className="w-3 h-3" />
            <span className="hidden sm:inline">Volume</span>
          </button>

          {gainPoints.length > 0 && (
            <button
              onClick={() => {
                setGainPoints([]);
                setSelectedPointId(null);
              }}
              className="px-2 py-1 text-[10px] font-mono flex items-center gap-1 border border-(--display-grid) bg-(--display-bg) text-(--display-muted) transition hover:text-white"
              title="Remettre la ligne de volume à plat"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{gainPoints.length} PT</span>
            </button>
          )}
        </div>

        {/* Right: Slicing Actions & Extraction Tools */}
        <div className="order-2 flex flex-wrap items-center gap-1.5">
          {/* Free zone (alt-drag): audition it, or copy it to a new sample */}
          {zone && (
            <div className="flex items-center gap-1 border border-(--display-marker)/50 bg-(--display-marker)/10 px-1.5 py-0.5">
              <span className="text-[10px] font-mono font-bold text-(--display-marker)">
                ZONE {(zone.endSec - zone.startSec).toFixed(3)}s
              </span>
              <button
                onClick={handlePlayZone}
                className="p-0.5 text-(--display-marker) hover:bg-(--display-marker)/20 transition"
                title="Écouter uniquement la zone sélectionnée (barre espace)"
              >
                <Play className="w-3 h-3 fill-current" />
              </button>
              <label
                className="flex items-center gap-0.5 text-[10px] font-mono text-(--display-marker)"
                title="Fondu d'ouverture appliqué à la zone (millisecondes)"
              >
                <span>FD IN</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={fadeInMs}
                  onChange={(e) => setFadeInMs(Math.max(0, Number(e.target.value) || 0))}
                  className="w-10 border border-(--display-marker)/40 bg-(--display-bg) px-1 py-0.5 text-[10px] text-(--display-marker)"
                />
              </label>
              <label
                className="flex items-center gap-0.5 text-[10px] font-mono text-(--display-marker)"
                title="Fondu de fermeture appliqué à la zone (millisecondes)"
              >
                <span>OUT</span>
                <input
                  type="number"
                  min={0}
                  max={2000}
                  value={fadeOutMs}
                  onChange={(e) => setFadeOutMs(Math.max(0, Number(e.target.value) || 0))}
                  className="w-10 border border-(--display-marker)/40 bg-(--display-bg) px-1 py-0.5 text-[10px] text-(--display-marker)"
                />
              </label>
              {onAddExtractedSamples && (
                <button
                  onClick={handleCopyZoneToNewSample}
                  disabled={isCopyingZone}
                  className="flex items-center gap-1 bg-(--display-marker) px-1.5 py-0.5 text-[10px] font-mono font-bold text-black transition hover:opacity-80 disabled:opacity-50"
                  title="Copier la zone dans un nouveau sample, sans toucher au son d'origine"
                >
                  <Copy className="w-3 h-3" />
                  <span>{isCopyingZone ? 'COPIE...' : 'NOUVEAU SAMPLE'}</span>
                </button>
              )}
              <button
                onClick={() => setZone(null)}
                className="p-0.5 text-(--display-marker) hover:bg-(--display-marker)/20 transition"
                title="Effacer la zone"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {sample.slices && sample.slices.length > 1 && (
            <button
              onClick={handleExtractSlices}
              disabled={isExtracting}
              className="flex items-center gap-1 px-2.5 py-1 bg-(--display-signal) hover:opacity-80 text-black font-bold border border-(--display-signal) text-[10px] font-mono transition"
              title="Découper et extraire les tranches P1..Pn en plusieurs petits fichiers WAV distincts"
            >
              <Scissors className="w-3 h-3" />
              <span>{isExtracting ? 'DÉCOUPE...' : `DÉCOUPER WAV (${sample.slices.length})`}</span>
            </button>
          )}

          {sample.slices && sample.slices.length > 1 && (
            <button
              onClick={handleExportOp1Aiff}
              className="hidden sm:flex items-center gap-1 px-2 py-1 bg-(--display-selection)/20 hover:bg-(--display-selection)/30 text-(--display-selection) border border-(--display-selection)/50 text-[10px] font-mono transition"
              title="Générer et exporter le patch OP-1 AIFF avec les balises temporelles APPL exactes"
            >
              <Layers className="w-3 h-3" />
              <span>PATCH OP-1</span>
            </button>
          )}

          {/* Display configuration — the only door to modes, layers, palette */}
          <button
            onClick={() => setDisplayCfgOpen((open) => !open)}
            className={`flex items-center gap-1 px-2 py-1 text-[10px] font-mono transition border ${
              displayCfgOpen
                ? 'bg-[#B2C3C0]/20 text-white border-[#B2C3C0] font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
            title="Modes d'affichage, couches (spectrogramme, 3-bandes, pitch, VU) et palette de couleurs"
          >
            <Sliders className="w-3 h-3" />
            <span>Affichage</span>
            <span className="text-[10px]">{displayCfgOpen ? '▲' : '▼'}</span>
          </button>

          {/* Guide Popup Button */}
          <button
            onClick={() => setIsGuideOpen(true)}
            className="flex items-center gap-1 px-2 py-1 bg-(--display-selection)/10 hover:bg-(--display-selection)/20 text-(--display-selection) border border-(--display-selection)/30 text-[10px] font-mono transition"
            title="Signal Lab : visualisations, modes de lecture, réglages et raccourcis de l'onde — tout y est"
          >
            <Info className="w-3 h-3" />
            <span className="hidden sm:inline">Guide</span>
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 2. LAYER COMBINER & VISUAL PRESET TOOLBAR (à la demande) */}
      {/* ======================================================== */}
      {displayCfgOpen && (
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2 py-1 bg-(--display-bg) border-x border-t border-(--display-grid) text-[10px] font-mono text-(--display-muted)">
        {/* Left: Quick Presets */}
        <div className="flex items-center gap-1">
          <span className="text-(--display-selection) font-bold mr-1 flex items-center gap-1">
            <Sliders className="w-3 h-3" />
            MODES :
          </span>
          <button
            onClick={() => applyPreset('hd-glow')}
            className={`px-2 py-0.5 rounded border transition ${
              showWaveform && !showSpectrogram && !showMultiBand
                ? 'bg-(--display-selection)/20 text-(--display-selection) border-(--display-selection) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
          >
            Onde lissée
          </button>
          <button
            onClick={() => applyPreset('multiband-dj')}
            className={`px-2 py-0.5 rounded border transition ${
              showMultiBand
                ? 'bg-(--display-marker)/20 text-(--display-marker) border-(--display-marker) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
          >
            🌈 Multi-Bandes DJ
          </button>
          <button
            onClick={() => applyPreset('spectro-combo')}
            className={`px-2 py-0.5 rounded border transition ${
              showSpectrogram && !showMultiBand
                ? 'bg-[#C3ACEA]/20 text-[#C3ACEA] border-[#C3ACEA] font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
          >
            🌌 Onde + Spectrogramme
          </button>
          <button
            onClick={() => applyPreset('full-lab')}
            className={`hidden md:block px-2 py-0.5 rounded border transition ${
              showSpectrogram && showMultiBand && showPitchContour
                ? 'bg-(--display-signal)/20 text-(--display-signal) border-(--display-signal) font-bold'
                : 'bg-(--display-bg) text-(--display-muted) border-(--display-grid) hover:text-white'
            }`}
          >
            🔬 Laboratoire Complet
          </button>
        </div>

        {/* Right: Individual Layer Toggles & Palette Selector */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1 bg-(--display-bg) p-0.5 border border-(--display-grid) rounded">
            <button
              onClick={() => setShowWaveform(!showWaveform)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                showWaveform ? 'bg-(--display-selection) text-black font-bold' : 'text-(--display-muted) hover:text-white'
              }`}
              title="Afficher/Masquer la forme d'onde principale"
            >
              ONDE
            </button>
            <button
              onClick={() => setShowSpectrogram(!showSpectrogram)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                showSpectrogram ? 'bg-[#C3ACEA] text-black font-bold' : 'text-(--display-muted) hover:text-white'
              }`}
              title="Afficher/Masquer le spectrogramme FFT (cascade fréquentielle)"
            >
              SPECTRO
            </button>
            <button
              onClick={() => setShowMultiBand(!showMultiBand)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                showMultiBand ? 'bg-(--display-marker) text-black font-bold' : 'text-(--display-muted) hover:text-white'
              }`}
              title="Afficher/Masquer la décomposition 3-bandes (basses rouge, médiums cyan, aigus jaune)"
            >
              3-BANDES
            </button>
            <button
              onClick={() => setShowPitchContour(!showPitchContour)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                showPitchContour ? 'bg-(--display-signal) text-black font-bold' : 'text-(--display-muted) hover:text-white'
              }`}
              title="Afficher/Masquer la trajectoire de pitch F0"
            >
              PITCH
            </button>
            <button
              onClick={() => setShowStereoVu(!showStereoVu)}
              className={`px-1.5 py-0.5 rounded text-[10px] transition ${
                showStereoVu ? 'bg-[#F0A5A6] text-black font-bold' : 'text-(--display-muted) hover:text-white'
              }`}
              title="Afficher/Masquer les VU-mètres stéréo"
            >
              VU-MÈTRE
            </button>
          </div>

          {/* Color Palette Switcher */}
          <select
            value={colorTheme}
            onChange={(e) => setColorTheme(e.target.value as WaveformColorTheme)}
            className="bg-(--display-bg) text-(--display-text) border border-(--display-grid) px-1.5 py-0.5 text-[10px] font-mono outline-none rounded"
            title="Thème de couleur"
          >
            <option value="signal-lab">Palette Signal Lab</option>
            <option value="cyber-neon">Palette Cyber Neon</option>
            <option value="sunset-amber">Palette Amber Sunset</option>
            <option value="emerald-matrix">Palette Matrix Emerald</option>
            <option value="magma-fire">Palette Magma Fire</option>
            <option value="ice-arctic">Palette Arctic Ice</option>
          </select>
        </div>
      </div>
      )}

      {/* Success Notification Banner */}
      {extractSuccessMsg && (
        <div className="mb-2 p-1.5 bg-(--display-signal)/20 border border-(--display-signal) text-(--display-signal) text-[10px] font-mono flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{extractSuccessMsg}</span>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. MAIN WAVEFORM CANVAS + INTEGRATED DYNAMIC STEREO VU   */}
      {/* ======================================================== */}
      <div className="relative flex w-full border border-(--display-grid) bg-(--display-bg) overflow-hidden">
        {/* Left / Center: Waveform + Spectrogram Canvas */}
        <div
          style={{ height: height ? `${height}px` : undefined }}
          className={`relative flex-1 ${height ? '' : 'h-44'} overflow-hidden ${
            isHoveringMarker || draggingSliceIndex !== null || scrubSec !== null || zoneDrag
              ? 'cursor-ew-resize'
              : 'cursor-crosshair'
          }`}
        >
          <canvas
            id="main-waveform-canvas"
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleContextMenu}
            className="w-full h-full block"
          />

          {/* Selected Slice Overlay Badge */}
          {selectedSlice && (
            <div className="absolute bottom-2 left-2 flex items-center gap-2 bg-(--display-bg)/90 px-2.5 py-1 border border-(--display-selection)/50 text-[10px] font-mono rounded shadow">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: selectedSlice.color }} />
              <span className="text-(--display-selection) font-bold">{selectedSlice.label}</span>
              <span className="text-(--display-muted)">
                [{selectedSlice.startSec.toFixed(3)}s → {selectedSlice.endSec.toFixed(3)}s]
              </span>
              <span className="text-(--display-marker)">
                ({((selectedSlice.endSec - selectedSlice.startSec) * 1000).toFixed(0)}ms)
              </span>
            </div>
          )}

          {/* Hint overlay : parti dans le Guide visuel (bouton GUIDE VISUEL de
              la barre) — un bandeau permanent en plein canvas faisait du bruit
              sur l'onde, et les raccourcis sont listés dans le guide. */}
        </div>

        {/* Right: Master Dynamic Stereo VU-Meters & Phase Correlometer */}
        {showStereoVu && (
          <div className="w-20 bg-(--display-bg) border-l border-(--display-grid) p-1.5 flex flex-col justify-between select-none">
            <div className="text-[10px] font-mono text-(--display-muted) text-center border-b border-(--display-grid) pb-0.5">
              VU-MÈTRE
            </div>

            {/* Peak & RMS meter — the engine's summed output, measured honestly. */}
            <div className="flex-1 flex justify-center gap-2.5 py-1">
              {/* Channel Left */}
              <div className="flex flex-col items-center">
                <span className="text-[10px] font-mono text-(--display-selection) font-bold mb-0.5">OUT</span>
                <div className="flex-1 w-2.5 bg-(--display-bg) border border-(--display-grid) rounded-sm overflow-hidden flex flex-col justify-end p-0.5">
                  <div
                    className="w-full transition-all duration-75"
                    style={{
                      height: `${Math.max(4, Math.min(100, (liveMeterL.peakDb + 60) * 1.66))}%`,
                      backgroundColor:
                        liveMeterL.peakDb > -1
                          ? '#FF9F9F'
                          : liveMeterL.peakDb > -6
                          ? '#FF9A4D'
                          : liveMeterL.peakDb > -18
                          ? '#93C9FF'
                          : '#64D9BC',
                      boxShadow: isPlaying ? '0 0 6px rgba(147, 201, 255, 0.6)' : 'none',
                    }}
                  />
                </div>
                <span className="text-[10px] font-mono text-(--display-muted) mt-0.5">
                  {isPlaying ? `${liveMeterL.peakDb.toFixed(0)}` : '-∞'}
                </span>
              </div>

              {/* dB Scale Labels */}
              <div className="flex flex-col justify-between py-1 text-[10px] font-mono text-(--display-muted) text-center">
                <span className="text-(--display-danger)">0</span>
                <span>-6</span>
                <span>-12</span>
                <span>-24</span>
                <span>-48</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* 4. SLICES QUICK STRIP & HIT TRIGGER PADS                 */}
      {/* ======================================================== */}
      {sample.slices && sample.slices.length > 0 && (
        <div className="mt-2 flex items-center gap-1 overflow-x-auto pb-0.5">
          <span className="text-[10px] font-mono text-(--display-muted) uppercase mr-1 shrink-0">
            PADS ({sample.slices.length}) :
          </span>
          {sample.slices.map((slice) => {
            const isSel = selectedSlice?.id === slice.id;
            return (
              <button
                key={slice.id}
                id={`slice-pill-${slice.id}`}
                onClick={() => {
                  setSelectedSlice(slice);
                  if (sample.audioBuffer) {
                    audioEngine.play(sample.audioBuffer, sample.id, {
                      startSec: slice.startSec,
                      endSec: slice.endSec,
                    });
                  }
                }}
                className={`px-2 py-0.5 text-[10px] font-mono flex items-center gap-1 transition shrink-0 border rounded ${
                  isSel
                    ? 'bg-(--display-selection) text-black font-bold border-(--display-selection) shadow'
                    : 'bg-(--display-bg) text-(--display-text) border-(--display-grid) hover:bg-(--display-bg)'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: slice.color }} />
                <span>{slice.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Audio Visualizer Guide Modal */}
      <AudioVisualizationGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />
    </div>
  );
};
