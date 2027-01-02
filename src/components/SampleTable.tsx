import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Disc,
  RotateCcw,
} from 'lucide-react';
import { SampleItem, FilterState } from '../types/sample';
import { audioEngine } from '../services/audioEngine';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import { toast } from '../stores/toastStore';
import { audioBufferToWavBlob, triggerFileDownload } from '../services/audioConverter';
import { SampleRow } from './SampleRow';
import { ColumnHeader } from './ColumnHeader';
import {
  DEFAULT_COLUMN_WIDTHS,
  fitColumns,
  MIN_COLUMN_WIDTHS,
  ROW_HEIGHT,
  visibleRowRange,
  type ColumnWidths,
} from './sampleTableColumns';
import { startDrag } from '../hooks/dragResize';

interface SampleTableProps {
  samples: SampleItem[];
  resolveAudio: SampleAudioResolver;
  selectedSampleId: string | null;
  onSelectSample: (sample: SampleItem) => void;
  onToggleFavorite: (sampleId: string) => void;
  onDeleteSample: (sampleId: string) => void;
  filterState: FilterState;
  onFilterChange: (newFilter: Partial<FilterState>) => void;
  selectedSampleIds: string[];
  onToggleSelectSample: (sampleId: string) => void;
  onSelectAllSamples: (select: boolean) => void;
  /** Appele depuis l'etat vide quand il n'y a aucun sample a montrer. */
  onChooseFolder?: () => void;
  /** Appele depuis l'etat vide pour ouvrir l'import. */
  onImport?: () => void;
  onShowSimilar: (sample: SampleItem) => void;
  /** Nom du son dont la liste montre les voisins. */
  similarTo?: string;
  onLeaveSimilar: () => void;
}

export const SampleTable: React.FC<SampleTableProps> = ({
  samples,
  resolveAudio,
  selectedSampleId,
  onSelectSample,
  onToggleFavorite,
  onDeleteSample,
  filterState,
  onFilterChange,
  selectedSampleIds,
  onToggleSelectSample,
  onSelectAllSamples,
  onChooseFolder,
  onImport,
  onShowSimilar,
  similarTo,
  onLeaveSimilar,
}) => {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playbackProgress, setPlaybackProgress] = useState<number>(0);

  // Colonnes redimensionnables comme un tableur
  const [savedWidths, setColWidths] = useState<ColumnWidths>(() => {
    try {
      const saved = localStorage.getItem('resonance_sample_table_col_widths_v3');
      if (saved) {
        return { ...DEFAULT_COLUMN_WIDTHS, ...JSON.parse(saved) };
      }
    } catch {
      // Ignorer
    }
    return DEFAULT_COLUMN_WIDTHS;
  });

  // Row windowing: 400+ samples must not mean 400+ mounted rows (each one
  // carries a canvas waveform). Only the rows in view plus an overscan margin
  // are rendered; spacer divs above and below keep the scrollbar honest.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const playRequest = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const colWidths = useMemo(() => fitColumns(savedWidths, viewportWidth), [savedWidths, viewportWidth]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const header = headerRef.current;
    const sync = () => {
      if (header && header.scrollLeft !== el.scrollLeft) header.scrollLeft = el.scrollLeft;
      setScrollTop(el.scrollTop);
      setViewportHeight(el.clientHeight);
      setViewportWidth(el.clientWidth);
    };
    sync();
    const syncHeader = () => { if (header && el.scrollLeft !== header.scrollLeft) el.scrollLeft = header.scrollLeft; };
    el.addEventListener('scroll', sync, { passive: true });
    header?.addEventListener('scroll', syncHeader, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', sync);
      header?.removeEventListener('scroll', syncHeader);
      observer.disconnect();
    };
  }, []);

  const { first: firstVisible, last: lastVisible } = visibleRowRange(
    scrollTop,
    viewportHeight,
    samples.length
  );

  // Set lookup: `includes` on the selection array once per rendered row was
  // O(rows x selection).
  const checkedIds = useMemo(() => new Set(selectedSampleIds), [selectedSampleIds]);

  // With only the visible rows mounted, a selection made elsewhere (the
  // restored last sample, a modal, the explorer) has to be scrolled to.
  const revealedIdRef = useRef<string | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !selectedSampleId || revealedIdRef.current === selectedSampleId) return;
    const index = samples.findIndex((s) => s.id === selectedSampleId);
    if (index < 0) return;
    revealedIdRef.current = selectedSampleId;
    const top = index * ROW_HEIGHT;
    // Leave it alone when the row is already on screen: no jump on a click.
    if (top >= el.scrollTop && top + ROW_HEIGHT <= el.scrollTop + el.clientHeight) return;
    el.scrollTop = Math.max(0, top - el.clientHeight / 2 + ROW_HEIGHT / 2);
  }, [selectedSampleId, samples]);

  const [activeResizingCol, setActiveResizingCol] = useState<keyof ColumnWidths | null>(null);

  // Sauvegarde des largeurs
  useEffect(() => {
    try {
      localStorage.setItem('resonance_sample_table_col_widths_v3', JSON.stringify(savedWidths));
    } catch {
      // Ignorer
    }
  }, [savedWidths]);

  // Gestionnaire de redimensionnement de colonne (Spreadsheet resize handler)
  const handleStartResize = (e: React.MouseEvent, colKey: keyof ColumnWidths) => {
    e.preventDefault();
    e.stopPropagation();
    setActiveResizingCol(colKey);
    const width = colWidths[colKey];
    const min = MIN_COLUMN_WIDTHS[colKey] || 50;
    startDrag('x', e, (delta) => setColWidths((prev) => ({ ...prev, [colKey]: Math.max(min, width + delta) })), () => setActiveResizingCol(null));
  };

  // Double-clic sur le resizer pour reset la colonne
  const handleResetColWidth = (colKey: keyof ColumnWidths) => {
    setColWidths((prev) => ({
      ...prev,
      [colKey]: DEFAULT_COLUMN_WIDTHS[colKey],
    }));
  };

  // Reset toutes les colonnes
  const handleResetAllCols = () => {
    setColWidths(DEFAULT_COLUMN_WIDTHS);
  };

  // Subscribe to audio engine playback state
  useEffect(() => {
    const unsub = audioEngine.subscribe((state) => {
      setPlayingId(state.isPlaying ? state.sampleId : null);
      const prog = state.duration > 0 ? (state.currentTime / state.duration) * 100 : 0;
      setPlaybackProgress(prog);
    });
    return () => unsub();
  }, []);

  const handlePlaySample = useCallback(
    async (e: React.MouseEvent, sample: SampleItem) => {
      e.stopPropagation();
      const request = ++playRequest.current;
      if (audioEngine.getState().isPlaying && audioEngine.getState().sampleId === sample.id) {
        audioEngine.stop();
        setPlayingId(null);
      } else {
        onSelectSample(sample);
        try {
          const loaded = await resolveAudio(sample);
          if (request === playRequest.current) audioEngine.play(loaded.audioBuffer, sample.id, loaded.loudnessGainDb);
        } catch (error) {
          if (request === playRequest.current) toast.error(error instanceof Error ? error.message : 'Lecture impossible.');
        }
      }
    },
    [onSelectSample, resolveAudio]
  );

  const handleDownloadSingleWav = useCallback(async (e: React.MouseEvent, sample: SampleItem) => {
    e.stopPropagation();
    try {
      const loaded = await resolveAudio(sample);
      const blob = audioBufferToWavBlob(loaded.audioBuffer, { bitDepth: 24, normalize: true, targetPeakDb: -0.2 });
      triggerFileDownload(blob, `${sample.name}_24bit.wav`);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Export impossible.'); }
  }, [resolveAudio]);

  const isAllSelected = samples.length > 0 && selectedSampleIds.length === samples.length;

  const handleSort = (field: FilterState['sortField']) => {
    if (filterState.sortField === field) {
      onFilterChange({
        sortDirection: filterState.sortDirection === 'asc' ? 'desc' : 'asc',
      });
    } else {
      onFilterChange({
        sortField: field,
        sortDirection: 'asc',
      });
    }
  };

  return (
    <div id="sample-table-container" className="flex-1 flex flex-col bg-(--paper) border border-(--line) rounded overflow-hidden select-none">
      {/* Table Top Controls & Info Bar */}
      <div
        title="Glissez les séparateurs de colonnes pour les redimensionner (double-clic sur un séparateur pour réinitialiser)."
        className="bg-(--paper) border-b border-(--line) px-3 py-1 flex items-center justify-between text-xs text-(--text-2)"
      >
        <div className="flex items-center gap-3">
          {similarTo ? (
            <>
              <button type="button" onClick={onLeaveSimilar} className="flex items-center gap-1 px-2 py-0.5 rounded border border-(--control) text-(--focus) font-semibold hover:bg-(--hover)">
                <ArrowLeft className="w-3 h-3" /> Revenir à la liste
              </button>
              <span role="status" className="text-(--ink) font-semibold truncate">Sons proches de « {similarTo} », du plus au moins ressemblant</span>
            </>
          ) : (
            <span className="text-(--ink) font-semibold">
              {samples.length.toLocaleString('fr-FR')} son{samples.length > 1 ? 's' : ''}
            </span>
          )}
          {selectedSampleIds.length > 0 && (
            <span className="bg-(--sel) text-(--focus) px-1.5 rounded font-semibold">
              {selectedSampleIds.length} sélectionné{selectedSampleIds.length > 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleResetAllCols}
            className="p-1 hover:text-(--ink) text-(--text-2) hover:bg-(--rail) rounded border border-transparent hover:border-(--control) transition-colors"
            title="Réinitialiser la largeur des colonnes"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Spreadsheet-like Resizable Table Header */}
      <div ref={headerRef} className="bg-(--rail) border-b border-(--line) text-(--text-2) text-[11px] font-semibold flex items-center select-none overflow-hidden">
        {/* Column 1: Checkbox & Play */}
        <div
          style={{ width: `${colWidths.select}px`, minWidth: `${colWidths.select}px` }}
          className="relative px-2 py-2 flex items-center gap-1.5 flex-shrink-0 border-r border-(--line)"
        >
          <input
            type="checkbox"
            aria-label="Tout sélectionner"
            checked={isAllSelected}
            onChange={(e) => onSelectAllSamples(e.target.checked)}
            className="rounded-none border-(--line) text-(--focus) focus:ring-0 w-3 h-3 bg-(--paper) accent-(--focus) cursor-pointer"
          />
          <div
            onMouseDown={(e) => handleStartResize(e, 'select')}
            onDoubleClick={() => handleResetColWidth('select')}
            className={`absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-(--focus) transition-colors z-10 ${
              activeResizingCol === 'select' ? 'bg-(--focus)' : ''
            }`}
            title="Double-clic pour réinitialiser"
          />
        </div>

        <ColumnHeader
          label="Onde"
          colKey="wave"
          width={colWidths.wave}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Nom"
          colKey="name"
          width={colWidths.name} onSort={() => handleSort('name')}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Type"
          colKey="type"
          width={colWidths.type} onSort={() => handleSort('type')}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Note"
          colKey="key"
          width={colWidths.key} onSort={() => handleSort('key')}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Style"
          colKey="genre"
          width={colWidths.genre}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Volume"
          colKey="lufs"
          width={colWidths.lufs}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol}
        />

        <ColumnHeader
          label="Actions"
          colKey="tools"
          width={colWidths.tools}
          onResizeStart={handleStartResize}
          onReset={handleResetColWidth}
          activeResizing={activeResizingCol} alignEnd
        />
      </div>

      {/* Table Rows Container — windowed: only the visible rows are mounted */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-auto custom-scrollbar"
      >
        {samples.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-(--text-2)">
            <Disc className="w-8 h-8 text-(--text-2)" />
            <span className="text-sm font-semibold">Aucun son à afficher</span>
            <span className="text-xs">Changez de dossier, videz la recherche ou ajoutez des sons.</span>
            {(onChooseFolder || onImport) && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-xs font-semibold">
                {onChooseFolder && (
                  <button
                    type="button"
                    onClick={onChooseFolder}
                    className="px-3 py-1.5 rounded border border-(--focus) bg-(--focus) text-(--text-inv) hover:opacity-90 transition-colors"
                  >
                    Choisir un dossier
                  </button>
                )}
                {onImport && (
                  <button
                    type="button"
                    onClick={onImport}
                    className="px-3 py-1.5 rounded border border-(--control) text-(--text-2) hover:border-(--focus) hover:text-(--focus) transition-colors"
                  >
                    Importer des sons
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <div style={{ height: `${firstVisible * ROW_HEIGHT}px` }} />
            {samples.slice(firstVisible, lastVisible).map((sample) => (
              <SampleRow
                key={sample.id}
                sample={sample}
                colWidths={colWidths}
                isSelected={selectedSampleId === sample.id}
                isPlaying={playingId === sample.id}
                isChecked={checkedIds.has(sample.id)}
                playbackProgress={playbackProgress}
                onSelectSample={onSelectSample}
                onToggleFavorite={onToggleFavorite}
                onDeleteSample={onDeleteSample}
                onToggleSelectSample={onToggleSelectSample}
                onPlaySample={handlePlaySample}
                onDownloadWav={handleDownloadSingleWav}
                onShowSimilar={onShowSimilar}
              />
            ))}
            <div style={{ height: `${(samples.length - lastVisible) * ROW_HEIGHT}px` }} />
          </>
        )}
      </div>
    </div>
  );
};
