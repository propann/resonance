import React from 'react';
import { AudioLines, Download, Pause, Play, Repeat, Scissors, Star, Trash2 } from 'lucide-react';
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
  onShowSimilar: (sample: SampleItem) => void;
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
  onShowSimilar,
}: SampleRowProps) {
  const badge = TYPE_BADGES[sample.type] || TYPE_BADGES.other;

  return (
    <div
      id={`sample-row-${sample.id}`}
      onClick={() => onSelectSample(sample)}
      style={{ height: `${ROW_HEIGHT}px` }}
      className={`flex items-center text-xs select-none cursor-pointer group min-w-max border-b border-(--line)/60 ${
        isSelected
          ? 'bg-(--sel) shadow-[inset_4px_0_0_var(--focus)]'
          : 'bg-(--panel) hover:bg-(--hover)'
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
          aria-label={`${isPlaying ? 'Arrêter' : 'Écouter'} ${sample.name}`}
          title={isPlaying ? 'Arrêter' : 'Écouter'}
          className={`w-6 h-6 rounded-full flex items-center justify-center transition border flex-shrink-0 ${
            isPlaying
              ? 'bg-(--focus) text-(--text-inv) border-(--focus)'
              : 'bg-(--panel) text-(--focus) border-(--control) hover:bg-(--focus) hover:text-(--text-inv)'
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
      {colWidths.wave > 0 && (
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
      )}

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
          aria-pressed={sample.favorite}
          aria-label={`Favori : ${sample.name}`}
          title={sample.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          className="text-(--control) hover:text-(--warning) transition flex-shrink-0"
        >
          <Star
            className={`w-3.5 h-3.5 ${
              sample.favorite ? 'fill-(--warning) text-(--warning)' : ''
            }`}
          />
        </button>

        <span title={sample.diskPath ?? sample.name} className={`truncate text-xs text-(--ink) ${isSelected ? 'font-semibold' : 'font-medium'}`}>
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
        <span
          className={`rounded px-1.5 text-[11px] font-medium border ${badge.bg} ${badge.text}`}
        >
          {badge.label}
        </span>
        {sample.isLoop && sample.type !== 'loop' && <Repeat className="w-3 h-3 text-(--loop)" aria-label="Boucle" />}
      </div>

      {/* 5. Musical Key & BPM */}
      {colWidths.key > 0 && (
      <div
        style={{ width: `${colWidths.key}px`, minWidth: `${colWidths.key}px` }}
        className="px-2 py-1.5 font-mono flex items-center gap-1.5 text-[11px] whitespace-nowrap overflow-hidden flex-shrink-0"
      >
        {sample.key ? (
          <span className="text-(--warning)">
            {sample.key}
          </span>
        ) : null}
        {sample.bpm ? (
          <span className="text-(--text-2)">{sample.bpm}</span>
        ) : (
          !sample.key && <span className="text-(--text-2)">—</span>
        )}
      </div>
      )}

      {/* 6. Genre */}
      {colWidths.genre > 0 && (
      <div
        style={{ width: `${colWidths.genre}px`, minWidth: `${colWidths.genre}px` }}
        className="px-2 py-1.5 truncate text-[11px] text-(--text-2) flex-shrink-0"
      >
        <span>{sample.genre && !sample.genre.startsWith('Universal') ? sample.genre.split('/')[0] : '—'}</span>
      </div>
      )}

      {/* 7. Loudness LUFS & Étalon Status */}
      {colWidths.lufs > 0 && (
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
      )}

      {/* 8. Quick Action Tools */}
      <div
        style={{ width: `${colWidths.tools}px`, minWidth: `${colWidths.tools}px` }}
        className="px-2 py-1.5 flex items-center justify-end gap-1 flex-shrink-0"
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            onShowSimilar(sample);
          }}
          className="p-1 rounded text-(--text-2) hover:bg-(--rail) hover:text-(--focus)"
          title="Trouver les sons qui ressemblent à celui-ci"
          aria-label={`Sons proches de ${sample.name}`}
        >
          <AudioLines className="w-3.5 h-3.5" />
        </button>

        {/* Découpe Auto Button */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            openSlicerModal(sample);
          }}
          className="p-1 rounded text-(--text-2) hover:bg-(--rail) hover:text-(--focus)"
          title="Découper ce son"
          aria-label={`Découper ${sample.name}`}
        >
          <Scissors className="w-3.5 h-3.5" />
        </button>

        {/* Export Single WAV */}
        <button
          onClick={(e) => onDownloadWav(e, sample)}
          className="p-1 rounded text-(--text-2) hover:bg-(--rail) hover:text-(--focus)"
          title="Exporter en WAV"
          aria-label={`Exporter ${sample.name}`}
        >
          <Download className="w-3.5 h-3.5" />
        </button>

        {/* Delete */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDeleteSample(sample.id);
          }}
          className="p-1 rounded text-(--text-2) hover:bg-(--error-surface) hover:text-(--error)"
          title="Supprimer ce son"
          aria-label={`Supprimer ${sample.name}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
