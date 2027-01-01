import { OP1_VOLUME_UNITY } from '../services/hardware/op1og';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { toast } from '../stores/toastStore';
import {
  X,
  Activity,
  Play,
  Pause,
  Download,
  Sparkles,
  Sliders,
  FolderOpen,
  RefreshCw,
  Layers,
  Zap,
  Music,
  Scissors,
  HardDrive,
  Search,
  GripVertical,
  Trash2,
  Plus,
  FileCode2,
  ImagePlus,
  Send,
  Save,
  Square,
  Usb,
} from 'lucide-react';
import { SampleItem, SampleType, SliceRegion } from '../types/sample';
import { audioEngine } from '../services/audioEngine';
import { inspectOp1Kit } from '../services/op1Composite';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import { useAudition } from '../stores/transportStore';
import { useMidiInput } from '../hooks/useMidiInput';
import { KitBrowserColumn } from './KitBrowserColumn';
import {
  Op1DrumSlice,
  OP1_KEY_NAMES,
  OP1_KEY_COLORS,
  OP1_DEFAULT_CATEGORIES,
  autoPopulate24Op1Slots,
  buildOp1DrumBuffer,
  encodeOp1AiffPatch,
  batchGenerateOp1Kits,
  kitConventionFromSlices,
} from '../services/op1PatchEncoder';
import {
  CONVENTION_ROLES,
  CONVENTION_ROLE_LABELS,
  assignConventionPads,
} from '../services/op1KitPlacement';
import { triggerFileDownload } from '../services/audioConverter';
import { desktopFS, isDesktop } from '../services/desktopBridge';
import { op1Bridge } from '../services/op1Machine';
import { useOp1Store } from '../stores/op1Store';
import { packFileName, packFromSlices } from '../services/op1Pack';
import { listPackFiles, packCoverUrl, previewPackFile, sendPackFileToMachine, setPackCover } from '../services/op1PackTransfer';
import { Modal } from './Modal';
import {
  calculateAudioMetrics,
  classifySample,
  detectAutoSlices,
  detectBpm,
  detectPitchAndKey,
  detectLoopVsOneShot,
  classifyGenre,
} from '../services/audioAnalyzer';
import { MiniWaveform } from './MiniWaveform';

interface Op1KitBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableSamples: SampleItem[];
  resolveAudio: SampleAudioResolver;
  currentSelectedSample?: SampleItem | null;
  onImportNewSamples?: (samples: SampleItem[]) => void;
}

// Computer keyboard mappings to 24 OP-1 keys
const KEYBOARD_SHORTCUTS = [
  'z', 's', 'x', 'd', 'c', 'v', 'g', 'b', 'h', 'n', 'j', 'm', // Octave 1: C1 to B1
  'q', '2', 'w', '3', 'e', 'r', '5', 't', '6', 'y', '7', 'u', // Octave 2: C2 to B2
];

/** Taille lisible : Mo (1 décimale), Go au-delà. */
const fmtBytes = (bytes: number | null | undefined): string => {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  if (bytes >= 1000 * 1000 * 1000) return `${(bytes / (1000 * 1000 * 1000)).toFixed(2)} Go`;
  return `${Math.round(bytes / (10 * 1000)) / 100} Mo`;
};

// Familles de donnees DS 2.3 : tous les drums partagent le bleu de famille,
// le role (kick, snare...) reste porte par le libelle.
const TYPE_BADGES: Record<SampleType, { bg: string; text: string; label: string }> = {  kick: { bg: 'bg-(--drm)/10 border-(--drm)/30', text: 'text-(--drm)', label: 'Kick' },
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
  'multi-sound': { bg: 'bg-(--aut)/10 border-(--aut)/30', text: 'text-(--aut)', label: 'Multi' },
  other: { bg: 'bg-(--panel) border-(--line)', text: 'text-(--text-2)', label: 'Sample' },
};

export const Op1KitBuilderModal: React.FC<Op1KitBuilderModalProps> = ({
  isOpen,
  onClose,
  availableSamples,
  resolveAudio,
  currentSelectedSample,
  onImportNewSamples,
}) => {
  const [kitName, setKitName] = useState<string>('Resonance_OP1_Kit');
  const op1Status = useOp1Store((st) => st.status);
  const op1Root = useOp1Store((st) => st.root);
  const op1Packs = useOp1Store((st) => st.packs);
  const op1Storage = useOp1Store((st) => st.storage);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [packFiles, setPackFiles] = useState<string[]>([]);
  const [sendingPack, setSendingPack] = useState<string | null>(null);
  const [previewingPack, setPreviewingPack] = useState<string | null>(null);
  const [previewWave, setPreviewWave] = useState<{ name: string; buffer: AudioBuffer; slices: SliceRegion[] } | null>(null);
  const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});
  const [slices, setSlices] = useState<Op1DrumSlice[]>([]);
  const [selectedPadIndex, setSelectedPadIndex] = useState<number>(0);
  const [compositeBuffer, setCompositeBuffer] = useState<AudioBuffer | null>(null);
  const [exportBuffer, setExportBuffer] = useState<AudioBuffer | null>(null);
  const [compileNotice, setCompileNotice] = useState<string | null>(null);
  const compileRequest = useRef(0);
  const auditionRequest = useRef(0);
  const [isPlayingFullKit, setIsPlayingFullKit] = useState<boolean>(false);
  const [activePlayingPad, setActivePlayingPad] = useState<number | null>(null);
  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [loudnessMatch, setLoudnessMatch] = useState<boolean>(true);
  const [useMono, setUseMono] = useState<boolean>(true);
  const [isBatchExporting, setIsBatchExporting] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'batch' | 'packs' | 'help'>('editor');

  // Left sidebar search & filter
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
  const [draggedSampleId, setDraggedSampleId] = useState<string | null>(null);
  const [draggedPadSourceIndex, setDraggedPadSourceIndex] = useState<number | null>(null);
  const [hoveredDropTargetPad, setHoveredDropTargetPad] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Populate the 24 slots when the studio OPENS — not on every library
  // change while it is open: re-populating mid-editing wiped whatever the
  // user had dragged onto the pads.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const initialSlots = autoPopulate24Op1Slots(availableSamples);
      setSlices(initialSlots);
      void rebuildCompositeBuffer(initialSlots, useMono, loudnessMatch, true);
    }
    if (!isOpen) { compileRequest.current++; auditionRequest.current++; }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Rebuild the stitched 12.0s buffer whenever slices or audio settings change
  const rebuildCompositeBuffer = async (currentSlices: Op1DrumSlice[], mono = useMono, match = loudnessMatch, replan = false) => {
    const request = ++compileRequest.current;
    setIsCompiling(true);
    setCompileNotice(null);
    // Invalidate the previous export immediately: only the current pad state
    // is eligible to ship, not the last successful render.
    setCompositeBuffer(null);
    setExportBuffer(null);
    setSlices(currentSlices);
    try {
      const errors: string[] = [];
      let loaded = await Promise.all(currentSlices.map(async (slice, index) => {
        if (slice.audioBuffer || !slice.sampleItem) return slice;
        try {
          const sample = await resolveAudio(slice.sampleItem);
          return { ...slice, sampleItem: sample, audioBuffer: sample.audioBuffer };
        } catch { errors.push(`${index + 1} (${slice.name})`); return slice; }
      }));
      if (request !== compileRequest.current) return;
      if (replan && !errors.length) {
        const candidates = [...new Map(loaded.flatMap(s => s.sampleItem && s.audioBuffer ? [[s.sampleItem.id, s.sampleItem] as const] : [])).values()];
        if (candidates.length) loaded = autoPopulate24Op1Slots(candidates);
      }
      const { audioBuffer, exportBuffer: pcm, calculatedSlices, truncatedPads } = await buildOp1DrumBuffer(loaded, {
        useMono: mono, loudnessMatch: match, maxTotalDurationSec: 12.0,
      });
      if (request !== compileRequest.current) return;
      setCompositeBuffer(audioBuffer);
      setExportBuffer(pcm);
      setSlices(calculatedSlices);
      setCompileNotice([
        errors.length ? `Sources non chargées : ${errors.join(', ')}` : '',
        truncatedPads.length ? `Queues raccourcies pour respecter 12 s : pads ${truncatedPads.join(', ')}` : '',
      ].filter(Boolean).join(' · ') || null);
    } catch (err) {
      if (request === compileRequest.current) setCompileNotice(err instanceof Error ? err.message : 'Compilation impossible.');
    } finally {
      if (request === compileRequest.current) setIsCompiling(false);
    }
  };

  const auditionSource = async (sample: SampleItem) => {
    const request = ++auditionRequest.current;
    try {
      const loaded = await resolveAudio(sample);
      if (request === auditionRequest.current) audioEngine.play(loaded.audioBuffer, loaded.id, { loudnessGainDb: loudnessMatch ? loaded.loudnessGainDb : 0 });
    } catch (error) {
      if (request === auditionRequest.current) toast.error(error instanceof Error ? error.message : 'Lecture impossible.');
    }
  };

  // Filter available samples in left drawer
  const filteredLibrarySamples = useMemo(() => {
    return availableSamples.filter((sample) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        sample.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        sample.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase())) ||
        sample.genre?.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesType = selectedTypeFilter === 'all' || sample.type === selectedTypeFilter;

      return matchesSearch && matchesType;
    });
  }, [availableSamples, searchQuery, selectedTypeFilter]);

  // Draw 12-second visual waveform with 24 colored slice zones (Compact & crisp)
  useEffect(() => {
    if (!canvasRef.current || !compositeBuffer) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const bufferLength = compositeBuffer.length;
    const channelData = compositeBuffer.getChannelData(0);

    // Clear background — écran de mesure DS 2.2 (couleurs réelles : le canvas
    // ne résout pas var()).
    ctx.fillStyle = '#191F21';
    ctx.fillRect(0, 0, width, height);

    // Grid lines (seconds)
    ctx.strokeStyle = 'rgba(57, 69, 66, 0.4)';
    ctx.lineWidth = 1;
    for (let s = 1; s <= 12; s++) {
      const x = (s / 12) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Draw slice regions
    slices.forEach((slice, idx) => {
      const startX = (slice.startSec / 12.0) * width;
      const endX = (slice.endSec / 12.0) * width;
      const sliceWidth = Math.max(2, endX - startX);

      // Slice background highlight
      const isSelected = selectedPadIndex === idx;
      const isPlaying = activePlayingPad === idx;
      const isHovered = hoveredDropTargetPad === idx;
      const baseColor = slice.color || OP1_KEY_COLORS[idx % OP1_KEY_COLORS.length];

      ctx.fillStyle = isPlaying
        ? 'rgba(147, 201, 255, 0.35)'
        : isHovered
        ? 'rgba(255, 154, 77, 0.25)'
        : isSelected
        ? 'rgba(178, 195, 192, 0.18)'
        : idx % 2 === 0
        ? 'rgba(57, 69, 66, 0.15)'
        : 'rgba(0, 0, 0, 0.15)';
      ctx.fillRect(startX, 0, sliceWidth, height);

      // Top colored indicator
      ctx.fillStyle = isHovered ? '#FF9A4D' : baseColor;
      ctx.fillRect(startX, 0, sliceWidth, isSelected || isHovered ? 3 : 2);

      // Slice divider line
      ctx.strokeStyle = isSelected ? '#DAE5DF' : isHovered ? '#FF9A4D' : 'rgba(104, 120, 115, 0.5)';
      ctx.lineWidth = isSelected || isHovered ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(startX, 0);
      ctx.lineTo(startX, height);
      ctx.stroke();

      // Key label on canvas
      if (sliceWidth > 16) {
        ctx.fillStyle = isSelected ? '#DAE5DF' : 'rgba(178, 195, 192, 0.8)';
        ctx.font = '10px IBM Plex Mono, monospace';
        ctx.fillText(OP1_KEY_NAMES[idx], startX + 2, 11);
      }
    });

    // Draw Waveform (Crisp, compact)
    ctx.strokeStyle = '#64D9BC';
    ctx.lineWidth = 1.2;
    ctx.beginPath();

    const step = Math.ceil(bufferLength / width);
    const midY = height / 2;

    for (let x = 0; x < width; x++) {
      const sampleIdx = Math.floor(x * step);
      let min = 1.0;
      let max = -1.0;

      for (let j = 0; j < step && sampleIdx + j < bufferLength; j++) {
        const val = channelData[sampleIdx + j];
        if (val < min) min = val;
        if (val > max) max = val;
      }

      if (min > max) {
        min = 0;
        max = 0;
      }

      const y1 = midY + min * (height * 0.40);
      const y2 = midY + max * (height * 0.40);

      ctx.moveTo(x, y1);
      ctx.lineTo(x, y2);
    }
    ctx.stroke();

    // End 12s line
    ctx.strokeStyle = '#FF9F9F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width - 1, 0);
    ctx.lineTo(width - 1, height);
    ctx.stroke();
  }, [compositeBuffer, slices, selectedPadIndex, activePlayingPad, hoveredDropTargetPad]);

  // Keyboard shortcut listener for live finger-drumming (Space goes through
  // the shared transport, registered below next to the kit playback toggle)
  // Pochettes des packs (covers/AZ_<KIT>.jpg) chargées avec la liste.
  const refreshCovers = async (rels: string[]) => {
    const entries = await Promise.all(
      rels.map(async (rel) => [rel, await packCoverUrl(rel.split('/').pop()!.replace(/\.pack\.json$/, ''))] as const)
    );
    setCoverUrls(Object.fromEntries(entries.filter(([, u]) => !!u)));
  };

  // La liste des packs de données de la bibliothèque, rechargée à l'ouverture.
  useEffect(() => {
    if (!isOpen || !isDesktop()) return;
    void listPackFiles().then((rels) => { setPackFiles(rels); void refreshCovers(rels); }).catch(() => setPackFiles([]));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      const key = e.key.toLowerCase();
      const padIdx = KEYBOARD_SHORTCUTS.indexOf(key);

      if (padIdx >= 0 && padIdx < 24) {
        e.preventDefault();
        triggerPad(padIdx);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, slices, compositeBuffer]);

  // Trigger individual pad playback
  const triggerPad = (padIdx: number) => {
    setSelectedPadIndex(padIdx);
    setActivePlayingPad(padIdx);

    const slice = slices[padIdx];
    if (!slice) return;

    if (compositeBuffer && !isCompiling && (slice.audioBuffer || slice.sampleItem?.audioBuffer)) {
      const start = Math.round(slice.startSec * compositeBuffer.sampleRate);
      const end = Math.round(slice.endSec * compositeBuffer.sampleRate);
      if (end > start) {
        const pad = audioEngine.getAudioContext().createBuffer(compositeBuffer.numberOfChannels, end - start, compositeBuffer.sampleRate);
        for (let c = 0; c < pad.numberOfChannels; c++) pad.getChannelData(c).set(compositeBuffer.getChannelData(c).subarray(start, end));
        audioEngine.play(pad, `op1-pad-${padIdx}`, { reverse: slice.reverse, loop: false, loudnessGainDb: 0, pitchSemitones: slice.pitch });
      }
    } else toast.info('Ce pad n’a pas de source audio chargée.');

    setTimeout(() => {
      setActivePlayingPad((current) => (current === padIdx ? null : current));
    }, 250);
  };

  // Le clavier de la machine (OP-1 en USB MIDI, ou tout clavier) joue les
  // pads : C1..B2 = pads 1..24, la convention du composite et de l'OP-1.
  const midiStatus = useMidiInput(
    isOpen,
    (note) => {
      const padIdx = note - 24;
      if (padIdx >= 0 && padIdx < 24) triggerPad(padIdx);
    },
    () => {}
  );

  // Play full 12.0s composite kit
  const togglePlayFullKit = () => {
    if (isPlayingFullKit) {
      audioEngine.stop();
      setIsPlayingFullKit(false);
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    } else if (compositeBuffer) {
      audioEngine.play(compositeBuffer, 'op1-full-kit', {
        loop: false,
      });
      setIsPlayingFullKit(true);

      const startTime = Date.now();
      const durationMs = compositeBuffer.duration * 1000;

      const updatePlayhead = () => {
        const elapsed = Date.now() - startTime;
        if (elapsed >= durationMs) {
          setIsPlayingFullKit(false);
        } else {
          animationFrameRef.current = requestAnimationFrame(updatePlayhead);
        }
      };
      animationFrameRef.current = requestAnimationFrame(updatePlayhead);
    }
  };

  // Space plays / stops the full kit while this window is open.
  useAudition('Studio OP-1', togglePlayFullKit, isOpen);

  // Assign a sample directly into a target pad slot
  const assignSampleToPad = (sample: SampleItem, targetPadIndex: number) => {
    const updated = [...slices];
    const dur = Math.min(2.5, sample.duration || 0.5);

    updated[targetPadIndex] = {
      id: `op1-slice-${targetPadIndex}`,
      name: sample.name,
      type: sample.type,
      startSec: 0,
      endSec: dur,
      pitch: 0,
      reverse: false,
      playmode: 0,
      volume: OP1_VOLUME_UNITY,
      sampleItem: sample,
      audioBuffer: sample.audioBuffer,
      color: OP1_KEY_COLORS[targetPadIndex],
    };

    setSelectedPadIndex(targetPadIndex);
    rebuildCompositeBuffer(updated);
    setStatusMessage(`"${sample.name}" assigné à la touche ${OP1_KEY_NAMES[targetPadIndex]} !`);
    setTimeout(() => setStatusMessage(null), 2500);
  };

  // Swap or move between two pads
  const swapPadSlots = (sourceIndex: number, targetIndex: number) => {
    if (sourceIndex === targetIndex) return;
    const updated = [...slices];
    const temp = { ...updated[sourceIndex] };

    updated[sourceIndex] = {
      ...updated[targetIndex],
      id: `op1-slice-${sourceIndex}`,
      color: OP1_KEY_COLORS[sourceIndex],
    };

    updated[targetIndex] = {
      ...temp,
      id: `op1-slice-${targetIndex}`,
      color: OP1_KEY_COLORS[targetIndex],
    };

    setSelectedPadIndex(targetIndex);
    rebuildCompositeBuffer(updated);
    setStatusMessage(`Pads ${OP1_KEY_NAMES[sourceIndex]} et ${OP1_KEY_NAMES[targetIndex]} échangés !`);
    setTimeout(() => setStatusMessage(null), 2500);
  };

  // Drag & Drop Handlers
  const handleDragStartFromLibrary = (e: React.DragEvent, sample: SampleItem) => {
    e.dataTransfer.setData('application/json', JSON.stringify({ type: 'library-sample', sampleId: sample.id }));
    setDraggedSampleId(sample.id);
    setDraggedPadSourceIndex(null);
  };

  const handleDragStartFromPad = (e: React.DragEvent, padIndex: number) => {
    e.dataTransfer.setData('application/json', JSON.stringify({ type: 'pad-slot', padIndex }));
    setDraggedPadSourceIndex(padIndex);
    setDraggedSampleId(null);
  };

  const handleDragOverPad = (e: React.DragEvent, padIndex: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (hoveredDropTargetPad !== padIndex) {
      setHoveredDropTargetPad(padIndex);
    }
  };

  const handleDragLeavePad = (e: React.DragEvent, padIndex: number) => {
    if (hoveredDropTargetPad === padIndex) {
      setHoveredDropTargetPad(null);
    }
  };

  const handleDropOnPad = (e: React.DragEvent, targetPadIndex: number) => {
    e.preventDefault();
    setHoveredDropTargetPad(null);

    try {
      const rawData = e.dataTransfer.getData('application/json');
      if (rawData) {
        const payload = JSON.parse(rawData);
        if (payload.type === 'library-sample') {
          const sample = availableSamples.find((s) => s.id === payload.sampleId);
          if (sample) {
            assignSampleToPad(sample, targetPadIndex);
          }
        } else if (payload.type === 'pad-slot') {
          swapPadSlots(payload.padIndex, targetPadIndex);
        }
      } else if (draggedSampleId) {
        const sample = availableSamples.find((s) => s.id === draggedSampleId);
        if (sample) assignSampleToPad(sample, targetPadIndex);
      } else if (draggedPadSourceIndex !== null) {
        swapPadSlots(draggedPadSourceIndex, targetPadIndex);
      }
    } catch (err) {
      console.error('Drop handling error', err);
    } finally {
      setDraggedSampleId(null);
      setDraggedPadSourceIndex(null);
    }
  };

  // Clear single pad
  const handleClearPad = (padIdx: number, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = [...slices];
    const defaultMeta = OP1_DEFAULT_CATEGORIES[padIdx] || { suggestedType: 'other', label: `Pad ${padIdx + 1}` };

    updated[padIdx] = {
      id: `op1-slice-${padIdx}`,
      name: `Slot ${padIdx + 1} (${defaultMeta.label})`,
      type: defaultMeta.suggestedType,
      startSec: 0,
      endSec: 0.1,
      pitch: 0,
      reverse: false,
      playmode: 0,
      volume: OP1_VOLUME_UNITY,
      color: OP1_KEY_COLORS[padIdx],
    };

    rebuildCompositeBuffer(updated);
    setStatusMessage(`Touche ${OP1_KEY_NAMES[padIdx]} réinitialisée.`);
    setTimeout(() => setStatusMessage(null), 2000);
  };

  // Auto-arrange all 24 slots using DSP taxonomic profiling
  const handleAutoArrange = async () => {
    const arranged = autoPopulate24Op1Slots(availableSamples);
    setSlices(arranged);
    await rebuildCompositeBuffer(arranged, useMono, loudnessMatch, true);
    setStatusMessage('Rangement préparé ; vérifier les sources et le contrôle audio.');
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Slice a long sample (Drum break / loop) into 24 even slices
  const handleAutoSliceSelectedSample = async () => {
    const target = currentSelectedSample || availableSamples[0];
    if (!target) {
      toast.info('Veuillez sélectionner un sample ou une boucle à découper en 24 tranches.');
      return;
    }

    let targetSample;
    try { targetSample = await resolveAudio(target); } catch (error) { toast.error(error instanceof Error ? error.message : 'Source non chargée.'); return; }
    const buf = targetSample.audioBuffer;
    const dur = buf.duration;
    const sliceDur = dur / 24;

    const newSlices: Op1DrumSlice[] = [];
    for (let i = 0; i < 24; i++) {
      const startSec = i * sliceDur;
      const endSec = (i + 1) * sliceDur;
      newSlices.push({
        id: `op1-slice-${i}`,
        name: `${targetSample.name}_Slice_${String(i + 1).padStart(2, '0')}`,
        type: 'percussion',
        startSec: 0,
        endSec: 0,
        sourceStartSec: startSec,
        sourceEndSec: endSec,
        sampleItem: targetSample,
        pitch: 0,
        reverse: false,
        playmode: 0,
        volume: OP1_VOLUME_UNITY,
        audioBuffer: buf,
        color: OP1_KEY_COLORS[i],
      });
    }

    setSlices(newSlices);
    await rebuildCompositeBuffer(newSlices);
    setStatusMessage(`Découpe en 24 tranches régulières de "${targetSample.name}" terminée !`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  // Folder drop / selection handler with automatic DSP analysis & slot assignment
  const handleFolderUpload = async (fileList: FileList | File[]) => {
    const audioFiles = Array.from(fileList).filter((f) =>
      f.name.match(/\.(wav|aif|aiff|mp3|flac|ogg|m4a)$/i)
    );

    if (audioFiles.length === 0) {
      toast.info('Aucun fichier audio valide trouvé dans le dossier.');
      return;
    }

    setIsCompiling(true);
    setStatusMessage(`Ingestion & analyse DSP de ${audioFiles.length} samples...`);

    const importedSampleItems: SampleItem[] = [];

    for (let i = 0; i < audioFiles.length; i++) {
      const file = audioFiles[i];
      try {
        const arrayBuf = await file.arrayBuffer();
        const buffer = await audioEngine.decodeAudioData(arrayBuf);
        const cleanName = file.name.replace(/\.[^/.]+$/, '');

        const metrics = calculateAudioMetrics(buffer);
        const pitchKey = detectPitchAndKey(buffer);
        const loopAnalysis = detectLoopVsOneShot(buffer);
        const bpm = loopAnalysis.bpm || detectBpm(buffer);
        const slices = detectAutoSlices(buffer, { sensitivity: 0.5 });
        const classification = classifySample(buffer, cleanName, metrics, slices.length);
        const genre = classifyGenre(cleanName, bpm, loopAnalysis.isLoop, classification.type);

        const loudnessGainDb = Math.max(-12, Math.min(12, -14.0 - metrics.lufs));

        importedSampleItems.push({
          id: `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          originalFileName: file.name,
          format: 'wav',
          size: file.size,
          duration: buffer.duration,
          sampleRate: buffer.sampleRate,
          bitDepth: 24,
          channels: buffer.numberOfChannels,
          bpm,
          key: pitchKey?.keyString,
          pitchHz: pitchKey?.pitchHz,
          type: classification.type,
          category: loopAnalysis.isLoop ? 'loop' : 'one-shot',
          genre,
          isLoop: loopAnalysis.isLoop,
          lufs: metrics.lufs,
          loudnessGainDb,
          ep133Slot: i + 1,
          tags: [...classification.tags, 'op1-imported'],
          folderId: 'f-op1',
          folderPath: '/OP1_Import',
          favorite: false,
          rating: 0,
          spectralCentroid: metrics.spectralCentroid,
          dynamicRangeDb: metrics.dynamicRangeDb,
          peakDb: metrics.peakDb,
          rmsDb: metrics.rmsDb,
          zeroCrossingRate: metrics.zeroCrossingRate,
          slices: [],
          blobUrl: URL.createObjectURL(file),
          audioBuffer: buffer,
          dateAdded: Date.now(),
        });
      } catch (err) {
        console.warn(`Erreur lors du décodage de ${file.name}`, err);
      }
    }

    if (onImportNewSamples && importedSampleItems.length > 0) {
      onImportNewSamples(importedSampleItems);
    }

    // Auto arrange the 24 slots with newly imported samples
    const arranged = autoPopulate24Op1Slots(
      importedSampleItems.length > 0 ? importedSampleItems : availableSamples
    );
    setSlices(arranged);
    await rebuildCompositeBuffer(arranged);

    setIsCompiling(false);
    setStatusMessage(`${importedSampleItems.length} samples analysés et rangés sur les 24 touches OP-1 !`);
    setTimeout(() => setStatusMessage(null), 3500);
  };

  // The kit's strike table in the shape the firmware workshop publishes:
  // one sequencer line = one pad, measured on the layout as it ships.
  const conventionTableJson = () =>
    JSON.stringify(
      {
        does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
        source:
          'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads du kit',
        rows: [...CONVENTION_ROLES],
        labels: CONVENTION_ROLE_LABELS,
        kits: [
          {
            name: kitName,
            file: `${kitName.replace(/[^a-zA-Z0-9_-]/g, '_')}.aif`,
            rows: kitConvention.rows,
            evidence: kitConvention.evidence,
            notes: kitConvention.notes,
          },
        ],
      },
      null,
      2
    );

  const safeKitName = () => kitName.replace(/[^a-zA-Z0-9_-]/g, '_');

  // Save the kit as a DATA pack into the library (03_HARDWARE/OP-1_DRUM_PATCHES):
  // a .pack.json listing which library sound goes on which pad — a few KB, not
  // the ~1 MB .aif. The .aif is only materialized when sending to the machine.
  const handleSaveToLibrary = async () => {
    if (!kitReady || !packSourcesReady) { toast.error('Kit incomplet ou sources non référencées dans la bibliothèque.'); return; }
    if (!isDesktop()) {
      toast.error('Enregistrement bibliothèque : réservé au build desktop.');
      return;
    }
    try {
      const pack = packFromSlices(kitName, slices.map(s => loudnessMatch ? s : ({ ...s, sampleItem: s.sampleItem ? { ...s.sampleItem, loudnessGainDb: 0 } : undefined })), kitConvention, null);
      if (pack.pads.length !== 24) throw new Error('24 sources disque sont requises.');
      const dir = '03_HARDWARE/OP-1_DRUM_PATCHES';
      await desktopFS().mkdirp(dir);
      await desktopFS().writeFile(`${dir}/${packFileName(kitName)}`, new TextEncoder().encode(JSON.stringify(pack, null, 2)));
      await desktopFS().writeFile(
        `${dir}/${safeKitName()}.convention-pads.json`,
        new TextEncoder().encode(conventionTableJson())
      );
      toast.success(`Pack de données enregistré : ${packFileName(kitName)} (${pack.pads.length} pads référencés)`);
      setPackFiles(await listPackFiles());
    } catch (error) {
      console.error('Écriture du pack impossible', error);
      toast.error("Le pack n'a pas pu être écrit dans la bibliothèque.");
    }
  };

  // Materialize one data pack from disk and push it onto the connected OP-1.
  const handleSendPackFile = async (rel: string) => {
    setSendingPack(rel);
    try {
      const result = await sendPackFileToMachine(rel);
      toast.success(
        `Pack ${result.pack.name} matérialisé (${result.aifBytes} o, ${result.durationSec.toFixed(2)} s) et envoyé sur l'OP-1 (${result.sentTo})${result.missing.length ? ` — ${result.missing.length} source(s) manquante(s)` : ''}`
      );
      setPackFiles(await listPackFiles());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Le pack n'a pas pu être envoyé.");
    } finally {
      setSendingPack(null);
    }
  };

  // Attribue une pochette à un pack (image copiée dans covers/, champ cover réécrit).
  const handlePackCover = async (rel: string) => {
    const name = rel.split('/').pop()!.replace(/\.pack\.json$/, '');
    const res = await setPackCover(rel, name);
    if (!res.ok) {
      toast.error(res.error ?? "La pochette n'a pas pu être ajoutée.");
      return;
    }
    toast.success(`Pochette ajoutée : ${res.cover}`);
    await refreshCovers([rel]);
  };

  // Écoute un pack de données dans l'app : on matérialise le composite 12 s
  // (mêmes sources, même punch que le .aif envoyé) et on le joue tel quel.
  const handlePreviewPack = async (rel: string) => {
    if (previewingPack === rel) {
      audioEngine.stop();
      setPreviewingPack(null);
      setPreviewWave(null);
      return;
    }
    setPreviewingPack(rel);
    try {
      const { pack, composite, slices, missing } = await previewPackFile(rel);
      audioEngine.play(composite, `preview-${pack.name}`, { loop: false });
      setPreviewWave({
        name: pack.name,
        buffer: composite,
        slices: slices.map((s, i) => ({
          id: s.id || `pad-${i}`,
          index: i,
          startSec: s.startSec,
          endSec: s.endSec,
          label: s.name,
          color: OP1_KEY_COLORS[i % OP1_KEY_COLORS.length],
        })),
      });
      toast.success(
        `Lecture du pack ${pack.name} (${composite.duration.toFixed(1)} s)${missing.length ? ` — ${missing.length} source(s) manquante(s)` : ''}`
      );
      // arrêt à la fin du composite
      const ms = composite.duration * 1000;
      window.setTimeout(() => {
        setPreviewingPack((cur) => (cur === rel ? null : cur));
        setPreviewWave((cur) => (cur?.name === pack.name ? null : cur));
      }, ms);
    } catch (error) {
      setPreviewingPack(null);
      setPreviewWave(null);
      toast.error(error instanceof Error ? error.message : "Le pack n'a pas pu être lu.");
    }
  };

  // Push the finished pack onto the connected OP-1 (drum/user + conventions/).
  const handleSendToMachine = async () => {
    if (!kitReady || !exportBuffer) { toast.error('Kit incomplet ou silencieux : envoi bloqué.'); return; }
    setIsSending(true);
    try {
    const bridge = op1Bridge();
    if (!bridge) {
      toast.error('Envoi machine : réservé au build desktop.');
      return;
    }
    const status = await useOp1Store.getState().refresh();
    if (!status.root) {
      toast.error('Aucune OP-1 détectée. Mode disque sur la machine (SHIFT+COM → DISK), puis réessayer.');
      return;
    }
    const blob = encodeOp1AiffPatch(exportBuffer, slices, safeKitName());
    const result = await bridge.sendPack({
      fileName: `${safeKitName()}.aif`,
      aif: await blob.arrayBuffer(),
      conventionName: `${safeKitName()}.convention-pads.json`,
      conventionJson: conventionTableJson(),
    });
    if (!result.ok) {
      toast.error(`Envoi OP-1 refusé : ${result.error ?? 'erreur inconnue'}`);
      return;
    }
    if (result.packs) useOp1Store.setState({ packs: result.packs, status: 'connected', root: status.root });
    toast.success(`Pack envoyé sur l'OP-1 (${status.root}): drum/user/${safeKitName()}.aif + conventions/`);
  } catch (error) {
    console.error('Envoi OP-1 impossible', error);
    toast.error("Le pack n'a pas pu être copié sur la machine.");
  } finally {
    setIsSending(false);
  }
};

  // Export current kit as official OP-1 AIFF patch
  const handleExportAiff = () => {
    if (!kitReady || !exportBuffer) { toast.error('Kit incomplet ou silencieux : export bloqué.'); return; }
    const blob = encodeOp1AiffPatch(exportBuffer, slices, kitName);
    const safeName = kitName.replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerFileDownload(blob, `${safeName}.aif`);
  };

  // Export the kit's strike table, in the shape the firmware workshop
  // publishes (data/convention-pads.json): one sequencer line, one pad.
  const handleExportConvention = () => {
    const blob = new Blob([conventionTableJson()], { type: 'application/json' });
    triggerFileDownload(blob, `${safeKitName()}.convention-pads.json`);
    toast.info('Table du kit exportée : une ligne du séquenceur = un pad.');
  };

  // Batch Export multiple OP-1 Kits into a ZIP
  const handleBatchExportZip = async () => {
    setIsBatchExporting(true);
    setBatchProgress(10);
    try {
      const zipBlob = await batchGenerateOp1Kits(
        availableSamples,
        {
          packName: kitName,
          loudnessMatch,
          useMono,
          resolveAudio,
        },
        (progress, currentKit) => {
          setBatchProgress(progress);
          setStatusMessage(`Génération de ${currentKit} (${progress}%)...`);
        }
      );
      triggerFileDownload(zipBlob, `${kitName}_OP1_Drum_Kits_Pack.zip`);
      setStatusMessage('Pack complet OP-1 exporté avec succès !');
      setTimeout(() => setStatusMessage(null), 4000);
    } catch (err) {
      console.error('Erreur export pack OP-1', err);
      toast.error('Erreur lors de la génération du pack OP-1.');
    } finally {
      setIsBatchExporting(false);
      setBatchProgress(0);
    }
  };

  // Selected slice parameters update
  const handleUpdateSelectedSlice = (updates: Partial<Op1DrumSlice>) => {
    const updated = slices.map((s, idx) => (idx === selectedPadIndex ? { ...s, ...updates } : s));
    setSlices(updated);
    rebuildCompositeBuffer(updated);
  };

  const kitQuality = useMemo(() => compositeBuffer ? inspectOp1Kit(compositeBuffer, slices) : null, [compositeBuffer, slices]);
  const kitReady = !isCompiling && !!kitQuality?.ready;
  const packSourcesReady = slices.length === 24 && slices.every(s => !!s.sampleItem?.diskPath);
  const selectedSlice = slices[selectedPadIndex];
  const totalAllocatedSec = compositeBuffer ? compositeBuffer.duration.toFixed(2) : '0.00';

  // The kit's strike table, read off the pads as they sit: measured again on
  // The kit's strike table, read off the composite as it ships: measured
  // again on every layout change, so a pad dragged by hand moves its line
  // with it. Before the first stitch there is nothing to measure.
  const kitConvention = useMemo(
    () => (compositeBuffer ? kitConventionFromSlices(compositeBuffer, slices) : assignConventionPads([])),
    [compositeBuffer, slices]
  );

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="full"
      accent='var(--hw)'
      icon={<Music className="h-5 w-5" />}
      title="Studio Drum Kit OP-1"
      subtitle="Balisage temporel APPL JSON, glisser-déposer modulaire et export patch .AIF 12.0s"
      bodyClassName="flex flex-col overflow-hidden"
      headerRight={
        <>
            <div className="flex bg-(--paper) p-0.5 rounded-lg border border-(--line) text-xs font-mono">
              <button
                onClick={() => setActiveTab('editor')}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  activeTab === 'editor'
                    ? 'bg-(--focus) text-(--text-inv) font-bold shadow'
                    : 'text-(--text-2) hover:text-(--ink)'
                }`}
              >
                Éditeur 24 Pads
              </button>
              <button
                onClick={() => setActiveTab('batch')}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  activeTab === 'batch'
                    ? 'bg-(--hw) text-(--text-inv) font-bold shadow'
                    : 'text-(--text-2) hover:text-(--ink)'
                }`}
              >
                Générateur Multi-Kits ZIP
              </button>
              <button
                onClick={() => setActiveTab('packs')}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  activeTab === 'packs'
                    ? 'bg-(--focus) text-(--text-inv) font-bold shadow'
                    : 'text-(--text-2) hover:text-(--ink)'
                }`}
              >
                Packs de données
              </button>
              <button
                onClick={() => setActiveTab('help')}
                className={`px-3 py-1.5 rounded-md transition-all ${
                  activeTab === 'help'
                    ? 'bg-(--rail) text-(--ink) font-bold'
                    : 'text-(--text-2) hover:text-(--ink)'
                }`}
              >
                Guide OP-1
              </button>
            </div>

        </>
      }
    >
        {/* Status banner */}
        {statusMessage && (
          <div className="bg-(--sel)/15 border-b border-(--focus)/30 px-5 py-1.5 text-xs font-mono text-(--focus) flex items-center justify-between animate-in fade-in">
            <span className="flex items-center gap-2">
              <Zap className="w-3.5 h-3.5" />
              {statusMessage}
            </span>
          </div>
        )}

        {/* Content Tabs */}
        {activeTab === 'editor' && (
          <div className="flex-1 flex overflow-hidden">
            {/* LEFT COLUMN: Clean Somber Sample Library Drawer (Drag Source) */}
            <div className="w-80 border-r border-(--line) bg-(--paper) flex flex-col shrink-0">
              {/* Drawer Header */}
              <div className="p-3.5 border-b border-(--line) space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-semibold text-(--ink) flex items-center gap-1.5">
                    <FolderOpen className="w-3.5 h-3.5 text-(--focus)" />
                    Base de Samples ({filteredLibrarySamples.length})
                  </span>
                  <span className="text-[10px] font-mono text-(--text-2) px-1.5 py-0.5 rounded bg-(--panel)">
                    Glisser vers les pads
                  </span>
                </div>

                {/* Search Field */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-(--text-2)" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Chercher un sample, kick, snare..."
                    className="w-full bg-(--panel) border border-(--line) rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-(--ink) placeholder-(--text-2) focus:outline-none focus:border-(--focus)"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-(--text-2) hover:text-(--ink)"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Type Filter Pills */}
                <div className="flex flex-wrap gap-1">
                  {['all', 'kick', 'snare', 'hihat', 'clap', '808', 'percussion', 'bass', 'lead'].map((t) => (
                    <button
                      key={t}
                      onClick={() => setSelectedTypeFilter(t)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase transition-all ${
                        selectedTypeFilter === t
                          ? 'bg-(--focus) text-(--text-inv) font-bold'
                          : 'bg-(--panel) text-(--text-2) hover:text-(--ink) hover:bg-(--rail)'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sample List (Draggable Items) */}
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {filteredLibrarySamples.length === 0 ? (
                  <div className="p-6 text-center text-xs font-mono text-(--text-2)">
                    Aucun sample correspondant.
                  </div>
                ) : (
                  /* 73 000 lignes rendues d'un coup montaient la modale en
                     70 s (un canvas MiniWaveform par sample) : sans filtre
                     ni recherche, on n'affiche que les premiers — la
                     recherche et le filtre par type affinent le reste. */
                  filteredLibrarySamples.slice(0, 100).map((sample) => {
                    const badge = TYPE_BADGES[sample.type] || TYPE_BADGES.other;
                    const isCurrent = currentSelectedSample?.id === sample.id;

                    return (
                      <div
                        key={sample.id}
                        draggable
                        onDragStart={(e) => handleDragStartFromLibrary(e, sample)}
                        onClick={() => void auditionSource(sample)}
                        className={`group p-2 rounded-lg border flex items-center justify-between cursor-grab active:cursor-grabbing select-none transition-all ${
                          isCurrent
                            ? 'bg-(--rail) border-(--focus)/40'
                            : 'bg-(--panel) border-(--line) hover:bg-(--rail) hover:border-(--control)'
                        }`}
                        title="Cliquez pour écouter, glissez sur une touche pour l'assigner"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <GripVertical className="w-3 h-3 text-(--text-2) group-hover:text-(--focus) shrink-0" />
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void auditionSource(sample);
                            }}
                            className="w-5 h-5 rounded bg-(--rail) hover:bg-(--focus) hover:text-(--ink) text-(--text-2) flex items-center justify-center shrink-0 transition-colors"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-(--ink) truncate group-hover:text-(--focus)">
                              {sample.name}
                            </p>
                            <div className="flex items-center gap-1 text-[10px] font-mono text-(--text-2)">
                              <span>{sample.duration.toFixed(2)}s</span>
                              <span>•</span>
                              <span>{sample.lufs ? `${sample.lufs.toFixed(0)} LUFS` : 'WAV'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <MiniWaveform
                            audioBuffer={sample.audioBuffer}
                            sampleId={sample.id}
                            type={sample.type}
                            width={55}
                            height={18}
                          />
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border uppercase shrink-0 ${badge.bg} ${badge.text}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Bottom Quick Ingest button */}
              <div className="p-3 border-t border-(--line) bg-(--paper)">
                <button
                  onClick={() => folderInputRef.current?.click()}
                  className="w-full py-2 rounded-lg bg-(--rail) hover:bg-(--rail) border border-(--line) text-xs font-mono text-(--ink) flex items-center justify-center gap-1.5 transition-all"
                >
                  <Plus className="w-3.5 h-3.5 text-(--focus)" />
                  Importer d'autres fichiers
                </button>
              </div>
            </div>

            {/* RIGHT MAIN AREA: Waveform + 24 Pad Matrix + Pad Controls */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 flex flex-col bg-(--panel)">
              {/* Top Toolbar: Kit Name & Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-(--paper) p-3 rounded-xl border border-(--line)">
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono text-(--text-2) uppercase tracking-wider">Kit :</span>
                  <input
                    type="text"
                    value={kitName}
                    onChange={(e) => setKitName(e.target.value)}
                    className="bg-(--panel) border border-(--line) rounded-lg px-3 py-1 text-xs font-mono text-(--ink) focus:outline-none focus:border-(--focus) w-52"
                    placeholder="Mon_Kit_OP1"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={folderInputRef}
                    type="file"
                    {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                    multiple
                    className="hidden"
                    onChange={(e) => e.target.files && handleFolderUpload(e.target.files)}
                  />

                  <button
                    onClick={handleAutoArrange}
                    className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-(--sel)/20 to-(--sel)/10 hover:from-(--sel)/30 hover:to-(--sel)/20 border border-(--focus)/40 text-xs font-mono text-(--focus) flex items-center gap-1.5 transition-all"
                    title="Mesure chaque sample (fréquence dominante, durée, bruit) et range les 6 rôles de la convention sur leurs pads : kick 1, snare 4, clap 6, charleston fermé 8, ouvert 10, tom 12 — le reste du grave à l'aigu"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Rangement Auto I.A.
                  </button>

                  <button
                    onClick={handleAutoSliceSelectedSample}
                    className="px-3 py-1.5 rounded-lg bg-(--rail) hover:bg-(--rail) border border-(--line) text-xs font-mono text-(--hw) flex items-center gap-1.5 transition-all"
                    title="Découpe le sample sélectionné en 24 tranches régulières sur tout le clavier"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Découpe 24 Tranches
                  </button>

                  <label className="flex items-center gap-1.5 text-xs font-mono text-(--text-2) cursor-pointer ml-1">
                    <input
                      type="checkbox"
                      checked={loudnessMatch}
                      onChange={(e) => {
                        setLoudnessMatch(e.target.checked);
                        void rebuildCompositeBuffer(slices, useMono, e.target.checked);
                      }}
                      className="rounded bg-(--panel) border-(--line) text-(--focus) focus:ring-0"
                    />
                    Gain de loudness (si mesuré)
                  </label>

                  <label
                    className="flex items-center gap-1.5 text-xs font-mono text-(--text-2) cursor-pointer ml-1"
                    title="Bande mono : deux fois moins de données par son — le geste d'économie de place avant création et envoi"
                  >
                    <input
                      type="checkbox"
                      checked={useMono}
                      onChange={(e) => {
                        setUseMono(e.target.checked);
                        void rebuildCompositeBuffer(slices, e.target.checked, loudnessMatch);
                      }}
                      className="rounded bg-(--panel) border-(--line) text-(--focus) focus:ring-0"
                    />
                    Aperçu mono (AIF toujours mono)
                  </label>
                </div>
              </div>

              <div role="status" className={`p-2 text-xs ${kitReady ? 'text-(--success)' : 'text-(--warning)'}`}>
                {isCompiling ? 'Chargement et contrôle des sources…' : `${24 - (kitQuality?.missingPads.length ?? 24)}/24 sources chargées · ${kitQuality?.audible ?? 0} pads audibles · ${kitQuality?.distinct ?? 0} sources/tranches distinctes`}
                {kitQuality && !kitQuality.ready && <p>{kitQuality.problems.join(' · ')}</p>}
                {kitReady && <p>Contrôle technique OK · pas une certification Pro. Vérifier les 6 rôles mesurés et les variantes ci-dessous.</p>}
                {compileNotice && <p>{compileNotice}</p>}
                {kitReady && !packSourcesReady && <p>Enregistrement pack indisponible : imports non référencés. Export AIF possible.</p>}
              </div>
              {/* Compact Visual Tape & Waveform Strip (Reduced Height) */}
              <div className="bg-(--paper) p-3 rounded-xl border border-(--line) space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <div className="flex items-center gap-2.5">
                    <span className="text-(--text-2) flex items-center gap-1.5 text-xs">
                      <Sliders className="w-3 h-3 text-(--focus)" />
                      Bande Master OP-1 12.0s (44.1 kHz / 16-bit)
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        Number(totalAllocatedSec) > 12.0
                          ? 'bg-red-500/20 text-red-400 border border-red-500/40'
                          : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      }`}
                    >
                      {totalAllocatedSec}s / 12.00s MAX
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={togglePlayFullKit}
                      className="px-2.5 py-1 rounded bg-(--focus) hover:opacity-90 text-(--text-inv) font-mono font-bold text-xs flex items-center gap-1.5 transition-all shadow"
                    >
                      {isPlayingFullKit ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                      {isPlayingFullKit ? 'Pause' : 'Écouter Master'}
                    </button>
                  </div>
                </div>

                {/* Compact Waveform Canvas (Reduced to 60px height) */}
                <div className="relative rounded-lg overflow-hidden border border-(--line)">
                  <canvas
                    ref={canvasRef}
                    width={1000}
                    height={64}
                    className="w-full h-16 cursor-pointer block"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const clickX = e.clientX - rect.left;
                      const ratio = clickX / rect.width;
                      const clickedSec = ratio * 12.0;

                      // Find clicked slice
                      const foundIdx = slices.findIndex(
                        (s) => clickedSec >= s.startSec && clickedSec <= s.endSec
                      );
                      if (foundIdx >= 0) {
                        triggerPad(foundIdx);
                      }
                    }}
                  />
                </div>
              </div>

              {/* 24-Pad Hardware Keyboard Visualizer (C1 to B2) with Drag & Drop */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono text-(--text-2)">
                  <span className="flex items-center gap-1.5 text-(--ink) font-medium">
                    <Music className="w-3.5 h-3.5 text-(--focus)" />
                    CLAVIER OP-1 (2 OCTAVES : 24 TOUCHES PHYSIQUES)
                  </span>
                  <span className="text-[11px] text-(--text-2)">
                    Glisser un sample de la colonne de gauche ou réorganiser entre touches
                  </span>
                </div>
                <div
                  className={`text-[10px] font-mono ${/MIDI :/.test(midiStatus) ? 'text-(--focus)' : 'text-(--text-2)'}`}
                  title="Le clavier de la machine branché en USB MIDI joue les pads : C1 → pad 01 … B2 → pad 24 (la convention du composite)."
                >
                  {/MIDI :/.test(midiStatus)
                    ? `${midiStatus} — les touches de la machine jouent les pads (C1 → pad 01)`
                    : `○ ${midiStatus}`}
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-12 gap-1.5">
                  {slices.map((slice, idx) => {
                    const isSelected = selectedPadIndex === idx;
                    const isPlaying = activePlayingPad === idx;
                    const isDropTarget = hoveredDropTargetPad === idx;
                    const keyName = OP1_KEY_NAMES[idx];
                    const shortcut = KEYBOARD_SHORTCUTS[idx]?.toUpperCase();
                    const sliceDuration = (slice.endSec - slice.startSec).toFixed(2);
                    const baseColor = slice.color || OP1_KEY_COLORS[idx];
                    const hasSample = !!(slice.audioBuffer || slice.sampleItem);

                    return (
                      <div
                        key={slice.id || idx}
                        draggable
                        onDragStart={(e) => handleDragStartFromPad(e, idx)}
                        onDragOver={(e) => handleDragOverPad(e, idx)}
                        onDragLeave={(e) => handleDragLeavePad(e, idx)}
                        onDrop={(e) => handleDropOnPad(e, idx)}
                        onClick={() => triggerPad(idx)}
                        style={{
                          borderColor: isDropTarget
                            ? 'var(--hw)'
                            : isPlaying
                            ? 'var(--focus)'
                            : isSelected
                            ? 'var(--ink)'
                            : 'var(--rail)',
                          boxShadow: isPlaying
                            ? `inset 0 0 0 2px ${baseColor}`
                            : isDropTarget
                            ? 'inset 0 0 0 2px var(--hw)'
                            : 'none',
                        }}
                        className={`group relative p-2 rounded-xl border flex flex-col justify-between cursor-pointer transition-all min-h-[96px] select-none ${
                          isPlaying
                            ? 'bg-(--sel)/25 scale-95'
                            : isDropTarget
                            ? 'bg-(--hw)/20 border-(--hw)'
                            : isSelected
                            ? 'bg-(--rail)'
                            : 'bg-(--panel) hover:bg-(--rail)'
                        }`}
                      >
                        {/* Top Bar with Key Note & Color Pill & Clear Button */}
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold font-mono text-(--ink) flex items-center gap-1">
                            <span
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: baseColor }}
                            />
                            {keyName}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-mono px-1 py-0.2 rounded bg-(--rail) text-(--text-2)">
                              {shortcut}
                            </span>
                            {hasSample && (
                              <button
                                onClick={(e) => handleClearPad(idx, e)}
                                className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-(--text-2) hover:text-red-400 transition-opacity"
                                title="Réinitialiser ce pad"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Sound Name & Type */}
                        <div className="my-1">
                          <p className="text-[11px] font-semibold text-(--ink) truncate" title={slice.name}>
                            {slice.name}
                          </p>
                          <span className="text-[10px] font-mono uppercase text-(--focus) tracking-wider block">
                            {slice.type}
                          </span>
                        </div>

                        {/* Waveform du son posé sur le pad */}
                        {(slice.audioBuffer || slice.sampleItem?.audioBuffer) && (
                          <div className="my-1 rounded-md overflow-hidden bg-(--paper)/70 border border-(--line)/60">
                            <MiniWaveform
                              audioBuffer={slice.audioBuffer || slice.sampleItem!.audioBuffer}
                              sampleId={slice.id}
                              type={slice.type}
                              width={112}
                              height={20}
                              color={baseColor}
                              isPlaying={isPlaying}
                            />
                          </div>
                        )}

                        {/* Footer: Duration & Pitch */}
                        <div className="flex items-center justify-between text-[10px] font-mono text-(--text-2) border-t border-(--line)/50 pt-1">
                          <span>{sliceDuration}s</span>
                          <span>{slice.pitch !== 0 ? `${slice.pitch > 0 ? '+' : ''}${slice.pitch}st` : '0st'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Strike Convention: one sequencer line, one pad — measured on the layout */}
              <div className="bg-(--paper) p-3 rounded-xl border border-(--line) space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-(--text-2) uppercase tracking-wider flex items-center gap-1.5">
                    <Zap className="w-3 h-3 text-(--focus)" />
                    Convention du kit — une ligne du séquenceur = un pad (mesuré)
                  </span>
                  <button
                    onClick={handleExportConvention}
                    className="px-2.5 py-1 rounded bg-(--rail) hover:bg-(--rail) border border-(--line) text-[10px] font-mono text-(--text-2) hover:text-(--ink) transition-all"
                    title="Télécharge la table du kit au format convention-pads.json (dépôt Az-OP-1-firmware-)"
                  >
                    convention-pads.json
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                  {CONVENTION_ROLES.map((role) => {
                    const pad = kitConvention.rows[role];
                    const proof = kitConvention.evidence[role];
                    return (
                      <div
                        key={role}
                        onClick={() => pad > 0 && setSelectedPadIndex(pad - 1)}
                        className={`p-2 rounded-lg border text-left transition-all ${
                          pad > 0
                            ? 'bg-(--panel) border-(--line) hover:border-(--focus)/50 cursor-pointer'
                            : 'bg-(--paper) border-dashed border-(--line) opacity-70'
                        }`}
                        title={
                          proof
                            ? `Pad ${proof.pad} — dominante ${proof.dominant} Hz, ${Math.round(proof.ms)} ms, ${proof.dbfs} dBFS`
                            : 'Aucun son mesuré ne remplit cette ligne'
                        }
                      >
                        <p className="text-[10px] font-mono uppercase text-(--text-2) truncate">
                          {CONVENTION_ROLE_LABELS[role]}
                        </p>
                        <p className="text-xs font-bold font-mono text-(--ink) mt-0.5">
                          {pad > 0 ? `Pad ${pad}` : '—'}
                        </p>
                        <p className="text-[10px] font-mono text-(--focus) truncate">
                          {proof ? `${proof.dominant} Hz · ${Math.round(proof.ms)} ms` : 'non réglé'}
                        </p>
                      </div>
                    );
                  })}
                </div>
                {kitConvention.notes.length > 0 && (
                  <p className="text-[10px] font-mono text-(--hw)">
                    {kitConvention.notes.join(' · ')}
                  </p>
                )}
              </div>

              {/* Individual Pad Fine-Tuning Deck */}
              {selectedSlice && (
                <div className="bg-(--paper) p-4 rounded-xl border border-(--line) space-y-3 mt-auto">
                  <div className="flex items-center justify-between border-b border-(--line) pb-2.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: selectedSlice.color || OP1_KEY_COLORS[selectedPadIndex] }}
                      />
                      <h3 className="text-xs font-bold font-mono text-(--ink)">
                        Paramètres Touche {OP1_KEY_NAMES[selectedPadIndex]} : {selectedSlice.name}
                      </h3>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => triggerPad(selectedPadIndex)}
                        className="px-2.5 py-1 rounded bg-(--rail) hover:bg-(--rail) text-xs font-mono text-(--ink) flex items-center gap-1 border border-(--line)"
                      >
                        <Play className="w-3 h-3 text-(--focus) fill-current" /> Tester
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    {/* Pitch Semi-tones */}
                    <div className="bg-(--panel) p-2.5 rounded-lg border border-(--line) space-y-1">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-(--text-2)">Hauteur (Pitch) :</span>
                        <span className="text-(--focus) font-bold">
                          {selectedSlice.pitch > 0 ? `+${selectedSlice.pitch}` : selectedSlice.pitch} st
                        </span>
                      </div>
                      <input
                        type="range"
                        min="-24"
                        max="24"
                        step="1"
                        value={selectedSlice.pitch}
                        onChange={(e) => handleUpdateSelectedSlice({ pitch: Number(e.target.value) })}
                        className="w-full accent-(--focus) h-1.5 bg-(--rail) rounded-lg"
                      />
                    </div>

                    {/* Volume (OP-1 Scale: 0 to 8192) */}
                    <div className="bg-(--panel) p-2.5 rounded-lg border border-(--line) space-y-1">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-(--text-2)">Volume OP-1 :</span>
                        <span className="text-(--hw) font-bold">{selectedSlice.volume}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max={OP1_VOLUME_UNITY}
                        step="64"
                        value={selectedSlice.volume}
                        onChange={(e) => handleUpdateSelectedSlice({ volume: Number(e.target.value) })}
                        className="w-full accent-(--hw) h-1.5 bg-(--rail) rounded-lg"
                      />
                    </div>

                    {/* Reverse Toggle */}
                    <div className="bg-(--panel) p-2.5 rounded-lg border border-(--line) flex items-center justify-between">
                      <div>
                        <span className="text-xs font-mono text-(--text-2) block">Mode Reverse :</span>
                        <span className="text-[10px] text-(--text-2)">Lecture Inversée</span>
                      </div>
                      <button
                        onClick={() => handleUpdateSelectedSlice({ reverse: !selectedSlice.reverse })}
                        className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                          selectedSlice.reverse
                            ? 'bg-(--hw) text-(--text-inv)'
                            : 'bg-(--rail) text-(--text-2) hover:text-(--ink)'
                        }`}
                      >
                        {selectedSlice.reverse ? 'ACTIF' : 'NORMAL'}
                      </button>
                    </div>

                    {/* Play Mode (One-Shot vs Loop) */}
                    <div className="bg-(--panel) p-2.5 rounded-lg border border-(--line) flex items-center justify-between">
                      <div>
                        <span className="text-xs font-mono text-(--text-2) block">Mode Lecture :</span>
                        <span className="text-[10px] text-(--text-2)">Trigger vs Gate/Loop</span>
                      </div>
                      <button
                        onClick={() =>
                          handleUpdateSelectedSlice({
                            playmode: selectedSlice.playmode === 0 ? 1 : 0,
                          })
                        }
                        className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                          selectedSlice.playmode === 1
                            ? 'bg-(--focus) text-(--text-inv)'
                            : 'bg-(--rail) text-(--ink)'
                        }`}
                      >
                        {selectedSlice.playmode === 1 ? 'LOOP / GATE' : 'ONE-SHOT'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: the sound kits — covers, sort, quick listen
                (same spirit as the engines window; full pack ops stay in
                the packs tab, one primary action per zone). */}
            <KitBrowserColumn
              packs={packFiles}
              covers={coverUrls}
              previewing={previewingPack}
              onPreview={(rel) => void handlePreviewPack(rel)}
              onSend={op1Status === 'connected' ? (rel) => void handleSendPackFile(rel) : null}
              sending={sendingPack}
              machineConnected={op1Status === 'connected'}
              onOpenManager={() => setActiveTab('packs')}
            />
          </div>
        )}

        {/* Batch Pack Generator Tab */}
        {activeTab === 'batch' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="bg-(--paper) p-6 rounded-2xl border border-(--line) space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-(--hw)/15 rounded-xl border border-(--hw)/30 text-(--hw)">
                  <Layers className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-(--ink)">Générateur Automatique de Banques OP-1 (Multi-Kits)</h3>
                  <p className="text-xs text-(--text-2) font-mono">
                    Transforme automatiquement l'intégralité de vos {availableSamples.length} samples en kits OP-1 prêts à l'emploi.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-(--line)">
                <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
                  <span className="text-xs font-mono text-(--text-2) block">Samples Détectés :</span>
                  <span className="text-2xl font-bold font-mono text-(--ink) mt-1 block">
                    {availableSamples.length}
                  </span>
                </div>

                <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
                  <span className="text-xs font-mono text-(--text-2) block">Kits OP-1 Générés (24 pads/kit) :</span>
                  <span className="text-2xl font-bold font-mono text-(--focus) mt-1 block">
                    {Math.max(1, Math.ceil(availableSamples.length / 24))} Kits
                  </span>
                </div>

                <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
                  <span className="text-xs font-mono text-(--text-2) block">Format de Sortie :</span>
                  <span className="text-xs font-mono text-emerald-400 mt-2 block">
                    AIFF 16-bit 44.1kHz + APPL Chunk
                  </span>
                </div>
              </div>

              {isBatchExporting && (
                <div className="space-y-2 py-4">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-(--text-2)">Progression de l'export :</span>
                    <span className="text-(--focus)">{batchProgress}%</span>
                  </div>
                  <div className="w-full bg-(--panel) h-2 rounded-full overflow-hidden border border-(--line)">
                    <div
                      className="bg-gradient-to-r from-(--hw) to-(--focus) h-full transition-all duration-300"
                      style={{ width: `${batchProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="pt-4 flex justify-end">
                <button
                  disabled={isBatchExporting || availableSamples.length === 0}
                  onClick={handleBatchExportZip}
                  className="px-6 py-3 rounded-xl bg-gradient-to-r from-(--hw) to-(--hw) hover:from-(--hw) hover:to-(--hw) text-(--text-inv) font-mono font-bold text-sm flex items-center gap-2 shadow-lg transition-all disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {isBatchExporting ? 'Génération en cours...' : 'Générer & Télécharger le Pack OP-1 (.ZIP)'}
                </button>
              </div>
            </div>
          </div>
        )}


        {/* Packs de données tab: the kits as data files, sent to the machine on demand */}
        {activeTab === 'packs' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className="bg-(--paper) p-4 rounded-2xl border border-(--line) space-y-2">
              <h3 className="text-sm font-bold text-(--ink) flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-(--focus)" />
                Packs de données — fichiers .pack.json, pas du son
              </h3>
              <p className="text-xs text-(--text-2) font-mono">
                Un pack ne référence que des sons de la bibliothèque (quelques ko). Le .aif est fabriqué
                au moment de l&apos;envoi sur l&apos;OP-1, puis copié dans <code className="text-(--focus)">drum/user</code> avec sa
                table de convention dans <code className="text-(--focus)">conventions/</code>.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <span className={`text-[10px] font-mono ${op1Status === 'connected' ? 'text-(--focus)' : 'text-(--text-2)'}`}>
                  {op1Status === 'connected' ? `OP-1 connectée : ${op1Root} (${op1Packs.length} pack(s) dans drum/user)` : 'OP-1 non détectée — SHIFT+COM → DISK sur la machine'}
                </span>
                <button
                  onClick={() => void listPackFiles().then(setPackFiles)}
                  className="ml-auto px-2 py-1 rounded bg-(--rail) hover:bg-(--rail) border border-(--line) text-[10px] font-mono text-(--text-2) hover:text-(--ink)"
                  title="Recharger la liste des packs"
                >
                  <RefreshCw className="w-3 h-3 inline mr-1" />Recharger
                </button>
              </div>
              {op1Status === 'connected' && op1Storage && op1Storage.totalBytes != null && (
                <div className="pt-1 space-y-1" data-testid="op1-storage-view">
                  <div
                    className="h-2 rounded-full bg-(--rail) overflow-hidden border border-(--line)"
                    title={`Stockage OP-1 : ${fmtBytes(op1Storage.totalBytes - (op1Storage.freeBytes ?? 0))} utilisés, ${fmtBytes(op1Storage.freeBytes)} libres sur ${fmtBytes(op1Storage.totalBytes)}`}
                  >
                    <div
                      className="h-full bg-(--ink) rounded-full transition-[width]"
                      style={{ width: `${Math.max(0, Math.min(100, 100 - (100 * (op1Storage.freeBytes ?? 0)) / op1Storage.totalBytes))}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-[10px] font-mono text-(--text-2)">
                    <span>
                      {fmtBytes((op1Storage.totalBytes ?? 0) - (op1Storage.freeBytes ?? 0))} utilisés · drum/user : {fmtBytes(op1Storage.packs.reduce((sum, p) => sum + (p.bytes ?? 0), 0))} ({op1Storage.packs.length} pack(s))
                    </span>
                    <span className={op1Storage.freeBytes != null && op1Storage.freeBytes < 50 * 1000 * 1000 ? 'text-(--warning) font-bold' : ''}>
                      {fmtBytes(op1Storage.freeBytes)} libres sur {fmtBytes(op1Storage.totalBytes)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {previewWave && (
              <div className="bg-(--paper) p-4 rounded-2xl border border-(--focus)/30 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-(--focus) flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5" />
                    Onde du pack « {previewWave.name} » — exactement ce qui sera envoyé (.aif, 12 s)
                  </span>
                  <span className="text-(--text-2)">{previewWave.buffer.duration.toFixed(2)} s / 12.00 s</span>
                </div>
                <div className="rounded-lg overflow-hidden border border-(--line)">
                  <MiniWaveform
                    audioBuffer={previewWave.buffer}
                    sampleId={`preview-${previewWave.name}`}
                    width={920}
                    height={56}
                    slices={previewWave.slices}
                    color='var(--focus)'
                  />
                </div>
              </div>
            )}

            {packFiles.length === 0 ? (
              <div className="text-xs font-mono text-(--text-2) bg-(--paper) border border-(--line) rounded-2xl p-6">
                Aucun pack de données. Assemblez un kit dans l&apos;onglet Éditeur, puis « Bibliothèque » dans le pied de page.
              </div>
            ) : (
              <div className="grid gap-2">
                {packFiles.map((rel) => {
                  const name = rel.split('/').pop()!.replace(/\.pack\.json$/, '');
                  return (
                    <div key={rel} className="flex items-center gap-3 bg-(--paper) border border-(--line) rounded-xl px-4 py-3">
                      <FileCode2 className="w-4 h-4 text-(--focus) shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-mono text-(--ink) truncate">{name}</div>
                        <div className="text-[10px] font-mono text-(--text-2) truncate">{rel}</div>
                      </div>
                      {coverUrls[rel] && (
                        <img src={coverUrls[rel]} alt={`pochette ${name}`} className="w-9 h-9 rounded-lg object-cover border border-(--line) shrink-0" />
                      )}
                      <button
                        disabled={sendingPack !== null || previewingPack !== null}
                        onClick={() => void handlePackCover(rel)}
                        className="shrink-0 p-1.5 rounded-lg bg-(--rail) hover:bg-(--rail) text-(--text-2) hover:text-(--focus) border border-(--line) transition-all"
                        title={coverUrls[rel] ? 'Changer la pochette du kit (format vendeur, covers/)' : 'Ajouter une pochette au kit (format vendeur, covers/)'}
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        disabled={sendingPack !== null || previewingPack !== null}
                        onClick={() => void handlePreviewPack(rel)}
                        className="shrink-0 px-3 py-1.5 rounded-lg bg-(--sel)/10 hover:bg-(--sel)/25 text-(--focus) border border-(--focus)/30 font-mono font-bold text-[10px] flex items-center gap-1.5 transition-all disabled:opacity-50"
                        title="Matérialiser ce pack en mémoire et l'écouter ici, avant l'envoi (même son que le .aif)"
                      >
                        {previewingPack === rel ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                        {previewingPack === rel ? 'Stop' : 'Écouter'}
                      </button>
                      <button
                        disabled={sendingPack !== null || op1Status !== 'connected'}
                        onClick={() => void handleSendPackFile(rel)}
                        className="ml-auto shrink-0 px-3 py-1.5 rounded-lg bg-(--focus)/20 hover:bg-(--focus)/40 text-(--success) border border-(--focus)/40 font-mono font-bold text-[10px] flex items-center gap-1.5 transition-all disabled:opacity-50"
                        title={op1Status === 'connected' ? "Matérialiser ce pack (.aif) et l'envoyer sur la machine OP-1" : 'OP-1 non détectée'}
                      >
                        <Send className="w-3 h-3" />
                        {sendingPack === rel ? 'Envoi…' : 'Envoyer sur la machine'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Guide OP-1 Installation Tab */}
        {activeTab === 'help' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm text-(--text-2)">
            <div className="bg-(--paper) p-6 rounded-2xl border border-(--line) space-y-4">
              <h3 className="text-base font-bold text-(--ink) flex items-center gap-2">
                <HardDrive className="w-5 h-5 text-(--focus)" />
                Comment transférer vos patchs sur le Teenage Engineering OP-1 ?
              </h3>

              <ol className="space-y-3 font-mono text-xs text-(--ink) list-decimal list-inside">
                <li>
                  Allumez votre <strong>OP-1</strong> et connectez-le à votre ordinateur avec le câble USB.
                </li>
                <li>
                  Sur l'OP-1, appuyez sur <kbd className="px-2 py-0.5 bg-(--rail) rounded">Shift + COM</kbd>, puis appuyez sur la touche <kbd className="px-2 py-0.5 bg-(--rail) rounded">3</kbd> pour passer en <strong>Disk Mode</strong>.
                </li>
                <li>
                  Le disque de stockage <strong>OP-1</strong> apparaît sur votre ordinateur.
                </li>
                <li>
                  Ouvrez le dossier <code className="text-(--focus)">/drum/user/</code> et déposez simplement vos fichiers <code className="text-(--focus)">.aif</code> créés ici.
                </li>
                <li>
                  Éjectez le disque OP-1 en toute sécurité, puis appuyez sur la touche <kbd className="px-2 py-0.5 bg-(--rail) rounded">DRUM</kbd> de la machine.
                </li>
                <li>
                  Sélectionnez votre kit dans le sous-dossier <em>user</em> : toutes les 24 touches sont instantanément calées et balisées sans découpe manuelle nécessaire !
                </li>
              </ol>
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-(--line) bg-(--panel)">
          <div className="flex items-center gap-3 text-xs font-mono text-(--text-2)">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-(--success)" />
              Moteur Audio OP-1 Prêt
            </span>
            <span
              className={`flex items-center gap-1.5 ${op1Status === 'connected' ? 'text-(--focus)' : 'text-(--text-2)'}`}
              title={op1Status === 'connected'
                ? `OP-1 détectée : ${op1Root} — ${op1Packs.length} pack(s) dans drum/user (${op1Packs.slice(0, 4).join(', ')}${op1Packs.length > 4 ? ', …' : ''})${op1Storage?.totalBytes != null ? ` · ${fmtBytes(op1Storage.freeBytes)} libres sur ${fmtBytes(op1Storage.totalBytes)}` : ''}`
                : 'OP-1 non détectée — brancher la machine en mode disque (SHIFT+COM → DISK)'}
            >
              <Usb className="w-3.5 h-3.5" />
              {op1Status === 'connected'
                ? `OP-1 connectée (${op1Root}) · ${op1Packs.length} pack(s)${op1Storage?.freeBytes != null ? ` · ${fmtBytes(op1Storage.freeBytes)} libres` : ''}`
                : 'OP-1 non détectée'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-mono text-(--text-2) hover:text-(--ink) hover:bg-(--rail) transition-colors"
            >
              Fermer
            </button>

            <button
              disabled={!kitReady || !packSourcesReady || !isDesktop()}
              onClick={() => void handleSaveToLibrary()}
              className="px-4 py-2.5 rounded-lg bg-(--bas)/20 hover:bg-(--bas)/40 text-(--bas) border border-(--bas)/40 font-mono font-bold text-xs flex items-center gap-2 transition-all disabled:opacity-50"
              title="Écrire le pack dans la bibliothèque : 03_HARDWARE/OP-1_DRUM_PATCHES (.aif + convention-pads.json)"
            >
              <Save className="w-4 h-4" />
              Bibliothèque
            </button>

            <button
              disabled={!kitReady || isSending || op1Status !== 'connected'}
              onClick={() => void handleSendToMachine()}
              className="px-4 py-2.5 rounded-lg bg-(--focus)/20 hover:bg-(--focus)/40 text-(--success) border border-(--focus)/40 font-mono font-bold text-xs flex items-center gap-2 transition-all disabled:opacity-50"
              title={op1Status === 'connected'
                ? `Copier le pack sur l'OP-1 (${op1Root}): drum/user + conventions/`
                : 'OP-1 non détectée : brancher la machine en mode disque (SHIFT+COM → DISK)'}
            >
              <Send className="w-4 h-4" />
              {isSending ? 'Envoi…' : 'Envoyer sur la machine'}
            </button>

            <button
              disabled={!kitReady}
              onClick={handleExportAiff}
              className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-(--focus) to-(--focus) hover:from-(--focus) hover:to-(--focus) text-(--text-inv) font-mono font-bold text-xs flex items-center gap-2 shadow-lg transition-all disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Exporter Patch OP-1 (.AIF)
            </button>
          </div>
        </div>
    </Modal>
  );
};
