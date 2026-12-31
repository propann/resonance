import React from 'react';
import { Download, Pause, Play, Scissors, Star, Trash2 } from 'lucide-react';
import { SampleItem } from '../types/sample';
import { MiniWaveform } from './MiniWaveform';
import { openSlicerModal } from '../stores/sampleTargetStore';
import { ROW_HEIGHT, TYPE_BADGES, type ColumnWidths } from './sampleTableColumns';

interface SampleRowProps {
  sample: SampleItem;
  colWidths: ColumnWidths;
  isSelected: boolean;
  isPlaying: boolean;
  isChecked: boolean;
  /** Playback position 0-100, only meaningful while this row is playing. */
  playbackProgress: number;
  onSelectSample: (sample: SampleItem) => void;
  onToggleFavorite: (sampleId: string) => void;
  onDeleteSample: (sampleId: string) => void;
  onToggleSelectSample: (sampleId: string) => void;
  onPlaySample: (e: React.MouseEvent, sample: SampleItem) => void;
  onDownloadWav: (e: React.MouseEvent, sample: SampleItem) => void;
}

/**
 * One row of the sample table. Memoized: the table renders only the rows in
 * view, and a scroll must not re-render the rows that stayed put.
 */
export const SampleRow = React.memo(function SampleRow({
  sample,
  colWidths,
  isSelected,
  isPlaying,
  isChecked,
  playbackProgress,
  onSelectSample,
  onToggleFavorite,
  onDeleteSample,
  onToggleSelectSample,
  onPlaySample,
  onDownloadWav,
}: SampleRowProps) {
  const badge = TYPE_BADGES[sample.type] || TYPE_BADGES.other;

  return (
    <div
      id={`sample-row-${sample.id}`}
      onClick={() => onSelectSample(sample)}
      style={{ height: `${ROW_HEIGHT}px` }}
      className={`flex items-center text-xs transition select-none cursor-pointer group min-w-max border-b border-(--line) ${
        isSelected
          ? 'bg-(--sel)/15 shadow-[inset_4px_0_0_var(--focus)]'
          : 'hover:bg-(--panel)'
      }`}
    >
      {/* 1. Select Checkbox & Play Button */}
      <div
        style={{ width: `${colWidths.select}px`, minWidth: `${colWidths.select}px` }}
        className="px-2 py-1.5 flex items-center gap-1.5 flex-shrink-0"
      >
        <input
          aria-label={`Sélectionner ${sample.name}`}
          type="checkbox"
          checked={isChecked}
          onChange={(e) => {
            e.stopPropagation();
            onToggleSelectSample(sample.id);
          }}
          className="rounded-none border-(--line) text-(--focus) focus:ring-0 w-3 h-3 bg-(--paper) accent-(--focus) cursor-pointer"
        />
        <button
          onClick={(e) => onPlaySample(e, sample)}
          className={`w-5 h-5 flex items-center justify-center transition border pixel-btn flex-shrink-0 ${
            isPlaying
              ? 'bg-(--warning-surface) text-(--warning) font-bold border-(--warning)'
              : 'bg-(--panel) hover:bg-(--rail) text-(--focus) border-(--line)'
          }`}
        >
          {isPlaying ? (
            <Pause className="w-2.5 h-2.5 fill-current" />
          ) : (
            <Play className="w-2.5 h-2.5 fill-current ml-0.5" />
          )}
        </button>
      </div>

      {/* 2. Mini Waveform Visualizer */}
      <div
        style={{ width: `${colWidths.wave}px`, minWidth: `${colWidths.wave}px` }}
        className="px-2 py-1.5 flex-shrink-0"
      >
        <MiniWaveform
          audioBuffer={sample.audioBuffer}
          sampleId={sample.id}
          type={sample.type}
          isPlaying={isPlaying}
          progress={isPlaying ? playbackProgress : 0}
          width={Math.max(60, colWidths.wave - 16)}
          height={22}
          slices={sample.slices}
          onClick={(e) => onPlaySample(e, sample)}
        />
      </div>

      {/* 3. Name & Multi-sound slices tag */}
      <div
        style={{ width: `${colWidths.name}px`, minWidth: `${colWidths.name}px` }}
        className="px-2 py-1.5 flex items-center gap-1.5 truncate flex-shrink-0"
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(sample.id);
          }}
          className="text-(--text-2) hover:text-(--warning) transition flex-shrink-0"
        >
          <Star
            className={`w-3 h-3 ${
              sample.favorite ? 'fill-(--warning) text-(--warning)' : ''
            }`}
          />
        </button>

        <span className="font-mono text-[11px] font-medium text-(--ink) truncate group-hover:text-(--focus) transition">
          {sample.name}
        </span>

        {sample.isMultiSound && (
          <span className="px-1 py-0.2 text-[10px] font-pixel bg-(--sel)/20 text-(--focus) border border-(--focus)/40 flex items-center gap-0.5 flex-shrink-0">
            <Scissors className="w-2 h-2" />
            <span>{sample.slices?.length || 1}</span>
          </span>
        )}
      </div>

      {/* 4. Category & Type Badge */}
      <div
        style={{ width: `${colWidths.type}px`, minWidth: `${colWidths.type}px` }}
        className="px-2 py-1.5 flex items-center gap-1 flex-wrap flex-shrink-0"
      >
        {sample.isLoop ? (
          <span className="px-1 py-0.2 text-[10px] font-pixel bg-(--bas)/20 text-(--bas) border border-(--bas)/40">
            LOOP
          </span>
        ) : (
          <span className="px-1 py-0.2 text-[10px] font-pixel bg-(--sel)/15 text-(--focus) border border-(--focus)/30">
            1-SHOT
          </span>
        )}
        <span
          className={`px-1 py-0.2 text-[10px] font-pixel border uppercase ${badge.bg} ${badge.text}`}
        >
          {badge.label}
        </span>
      </div>

      {/* 5. Musical Key & BPM */}
      <div
        style={{ width: `${colWidths.key}px`, minWidth: `${colWidths.key}px` }}
        className="px-2 py-1.5 font-mono flex flex-col gap-0.5 text-[11px] flex-shrink-0"
      >
        {sample.key ? (
          <span className="text-(--warning)">
            {sample.key}
          </span>
        ) : null}
        {sample.bpm ? (
          <span className="text-(--success)">{sample.bpm} BPM</span>
        ) : (
          !sample.key && <span className="text-(--text-2)">—</span>
        )}
      </div>

      {/* 6. Genre */}
      <div
        style={{ width: `${colWidths.genre}px`, minWidth: `${colWidths.genre}px` }}
        className="px-2 py-1.5 truncate text-[11px] font-mono text-(--text-2) flex-shrink-0"
      >
        <span>{sample.genre?.split('/')[0] || 'Universal'}</span>
      </div>

      {/* 7. Loudness LUFS & Étalon Status */}
      <div
        style={{ width: `${colWidths.lufs}px`, minWidth: `${colWidths.lufs}px` }}
        className="px-2 py-1.5 font-mono text-[11px] flex-shrink-0 flex items-center gap-1"
      >
        {sample.measurementsAvailable === false ? (
          <span title="Mesure acoustique indisponible" className="text-(--text-2)">—</span>
        ) : (
          <>
            <div className={Number.isFinite(sample.lufs) && sample.lufs > -10 ? 'text-(--warning)' : 'text-(--ink)'}>
              {Number.isFinite(sample.lufs) ? `${sample.lufs.toFixed(0)} LUFS` : '—'}
            </div>
            {Number.isFinite(sample.lufs) && Math.abs(sample.lufs + 14) <= 1 && (
              <span className="text-[10px] text-(--focus)" title="Proche de −14 LUFS (mesure, non certification)">✓</span>
            )}
          </>
        )}
      </div>

      {/* 8. Quick Action Tools */}
      <div
        style={{ width: `${colWidths.tools}px`, minWidth: `${colWidths.tools}px` }}
        className="px-2 py-1.5 flex items-center justify-end gap-1 flex-shrink-0"
      >
        {/* Découpe Auto Button */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            openSlicerModal(sample);
          }}
          className="p-1 bg-(--sel)/15 hover:bg-(--sel)/30 text-(--focus) border border-(--focus)/40 pixel-btn"
          title="Découpe"
        >
          <Scissors className="w-2.5 h-2.5" />
        </button>

        {/* Export Single WAV */}
        <button
          onClick={(e) => onDownloadWav(e, sample)}
          className="p-1 bg-(--panel) hover:bg-(--rail) text-(--ink) border border-(--line) pixel-btn"
          title="Télécharger WAV"
        >
          <Download className="w-2.5 h-2.5" />
        </button>

        {/* Delete */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDeleteSample(sample.id);
          }}
          className="p-1 text-(--text-2) hover:text-(--error) pixel-btn"
          title="Supprimer"
        >
          <Trash2 className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
});
