import React, { useState, useMemo } from 'react';
import {
  Folder,
  Star,
  Sparkles,
  Radio,
  ChevronRight,
  ChevronDown,
  Layers,
  FolderTree,
} from 'lucide-react';
import { FolderItem, SampleType, FilterState, SampleItem } from '../types/sample';
import { diskPathForFolder, folderMatcher } from '../services/libraryFolders';

interface SidebarProps {
  width?: number;
  folders: FolderItem[];
  samples: SampleItem[];
  filterState: FilterState;
  onFilterChange: (newFilter: Partial<FilterState>) => void;
  activeView: 'library' | 'timbre';
  onViewChange: (view: 'library' | 'timbre') => void;
  physicalSampleCount?: number;
  diskFolderCounts?: Record<string, number>;
}

const MUSICAL_KEYS = ['all', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// The visual tree predates the on-disk structure. Map its useful category nodes
// to the canonical folders so their badges always show physical file counts.
const SAMPLE_TYPES: { id: SampleType | 'all'; label: string; color: string }[] = [
  { id: 'all', label: 'TOUS LES SONS', color: 'var(--focus)' },
  { id: 'kick', label: 'KICKS (BD)', color: 'var(--focus)' },
  { id: '808', label: '808 & BASS', color: 'var(--bas)' },
  { id: 'snare', label: 'SNARES & CLAPS', color: 'var(--error)' },
  { id: 'hihat', label: 'HI-HATS & CYMB', color: 'var(--hw)' },
  { id: 'loop', label: 'LOOPS & BREAKS', color: 'var(--focus)' },
  { id: 'lead', label: 'SYNTH & LEADS', color: 'var(--focus)' },
  { id: 'vocal', label: 'VOCALS & CHANTS', color: 'var(--error)' },
  { id: 'fx', label: 'FX & RISERS', color: 'var(--bas)' },
  { id: 'multi-sound', label: 'MULTI-SOUNDS', color: 'var(--focus)' },
];

const EP133_PAD_GROUPS = [
  { id: 'pad-1', slot: '001-099', label: '01 KICKS', type: 'kick' },
  { id: 'pad-2', slot: '100-199', label: '02 SNARES', type: 'snare' },
  { id: 'pad-3', slot: '200-299', label: '03 HI-HATS', type: 'hihat' },
  { id: 'pad-4', slot: '300-399', label: '04 CLAPS/PERC', type: 'clap' },
  { id: 'pad-5', slot: '400-499', label: '05 808/BASS', type: '808' },
  { id: 'pad-6', slot: '500-599', label: '06 LEADS', type: 'lead' },
  { id: 'pad-7', slot: '600-699', label: '07 PADS/CHORDS', type: 'chord' },
  { id: 'pad-8', slot: '700-799', label: '08 VOCALS/FX', type: 'vocal' },
  { id: 'pad-9', slot: '900-999', label: '00 LOOPS', type: 'loop' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  width,
  folders,
  samples,
  filterState,
  onFilterChange,
  activeView,
  onViewChange,
  physicalSampleCount = 0,
  diskFolderCounts = {},
}) => {
  const [sidebarTab, setSidebarTab] = useState<'folders' | 'types' | 'hardware' | 'keys'>('folders');
  /**
   * What a folder's badge shows: the samples loaded in memory that the library
   * filter would list for it, or the count read off the disk, whichever is
   * higher (the disk is ahead of the manifest right after an import).
   */
  const countFor = (folder: FolderItem) => {
    const inFolder = folderMatcher(folder.id, folders);
    const loaded = samples.filter(inFolder).length;
    return Math.max(loaded, diskFolderCounts[diskPathForFolder(folder)] || 0);
  };
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    'f-root-oneshots': true,
    'f-root-loops': true,
    'f-os-drums': true,
    'f-lp-drums': true,
  });

  const toggleFolderExpand = (folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedFolders((prev) => ({
      ...prev,
      [folderId]: !prev[folderId],
    }));
  };

  // Group folders by root vs children
  const rootFolders = useMemo(() => {
    return folders.filter((f) => !f.parentId);
  }, [folders]);

  const getChildFolders = (parentId: string) => {
    return folders.filter((f) => f.parentId === parentId);
  };

  const getCountForType = (type: SampleType | 'all') => {
    if (type === 'all') return samples.length;
    if (type === 'snare') {
      return samples.filter((s) => s.type === 'snare' || s.type === 'clap').length;
    }
    if (type === 'hihat') {
      return samples.filter((s) => s.type === 'hihat' || s.type === 'cymbal').length;
    }
    return samples.filter((s) => s.type === type).length;
  };

  return (
    <aside
      id="app-sidebar"
      style={{
        width: width ? `${width}px` : undefined,
        minWidth: width ? `${width}px` : undefined,
        maxWidth: width ? `${width}px` : undefined,
      }}
      className={`${width ? '' : 'w-72 sm:w-80'} bg-(--paper) border-r-2 border-(--line) flex flex-col h-full select-none overflow-hidden z-20 font-mono text-xs flex-shrink-0`}
    >
      {/* Top Header Mode Banner - Retro Hardware Switch */}
      <div className="p-2.5 bg-(--paper) border-b-2 border-(--line) space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[11px] font-pixel text-(--focus)">
            <FolderTree className="w-4 h-4 text-(--focus)" />
            <span>EXPLORATEUR</span>
          </div>
          <span className="text-[10px] font-pixel bg-(--sel)/15 text-(--focus) px-1.5 py-0.5 border border-(--focus)/40">
            {samples.length} SAMPLES
          </span>
        </div>

        {/* View Switcher Tabs: Library vs 2D Timbre */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            id="view-library-tab"
            onClick={() => onViewChange('library')}
            className={`py-1 px-2 text-[10px] font-pixel tracking-wider flex items-center justify-center gap-1.5 transition pixel-btn ${
              activeView === 'library'
                ? 'bg-(--focus) text-(--text-inv) font-bold border-(--focus)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>LISTE</span>
          </button>
          <button
            id="view-timbre-tab"
            onClick={() => onViewChange('timbre')}
            className={`py-1 px-2 text-[10px] font-pixel tracking-wider flex items-center justify-center gap-1.5 transition pixel-btn ${
              activeView === 'timbre'
                ? 'bg-(--bas) text-(--text-inv) font-bold border-(--bas)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>2D MAP</span>
          </button>
        </div>

        {/* Navigation Selector Tabs: Big Priority for FOLDERS */}
        <div className="grid grid-cols-4 gap-1 pt-1">
          <button
            onClick={() => setSidebarTab('folders')}
            className={`py-1 text-[10px] font-pixel tracking-tighter uppercase text-center border transition ${
              sidebarTab === 'folders'
                ? 'bg-(--warning-surface) text-(--warning) font-bold border-(--warning)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
            title="Dossiers & Arborescence Fichiers"
          >
            📁 Dossiers
          </button>
          <button
            onClick={() => setSidebarTab('types')}
            className={`py-1 text-[10px] font-pixel tracking-tighter uppercase text-center border transition ${
              sidebarTab === 'types'
                ? 'bg-(--focus) text-(--text-inv) font-bold border-(--focus)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
            title="Types de son"
          >
            ⚡ Types
          </button>
          <button
            onClick={() => setSidebarTab('hardware')}
            className={`py-1 text-[10px] font-pixel tracking-tighter uppercase text-center border transition ${
              sidebarTab === 'hardware'
                ? 'bg-(--hw) text-(--text-inv) font-bold border-(--hw)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
            title="Pads EP-133 / OP-1"
          >
            🎛️ Pads
          </button>
          <button
            onClick={() => setSidebarTab('keys')}
            className={`py-1 text-[10px] font-pixel tracking-tighter uppercase text-center border transition ${
              sidebarTab === 'keys'
                ? 'bg-(--bas) text-(--text-inv) font-bold border-(--bas)'
                : 'bg-(--panel) text-(--text-2) hover:text-(--ink) border-(--line)'
            }`}
            title="Tonalités Musicales & BPM"
          >
            🎹 Clés
          </button>
        </div>
      </div>

      {/* Quick Filters Pill Bar (Always accessible, compact) */}
      <div className="px-2.5 py-1.5 bg-(--paper) border-b-2 border-(--line) flex items-center justify-between gap-1 text-[10px]">
        <button
          onClick={() =>
            onFilterChange({
              selectedCategory:
                filterState.selectedCategory === 'one-shot' ? 'all' : 'one-shot',
            })
          }
          className={`flex-1 py-0.5 text-center font-pixel text-[10px] border transition ${
            filterState.selectedCategory === 'one-shot'
              ? 'bg-(--sel)/20 text-(--focus) border-(--focus)'
              : 'bg-(--panel) text-(--text-2) border-(--line) hover:text-(--ink)'
          }`}
        >
          ONE-SHOT
        </button>
        <button
          onClick={() =>
            onFilterChange({
              selectedCategory:
                filterState.selectedCategory === 'loop' ? 'all' : 'loop',
            })
          }
          className={`flex-1 py-0.5 text-center font-pixel text-[10px] border transition ${
            filterState.selectedCategory === 'loop'
              ? 'bg-(--focus)/20 text-(--focus) border-(--focus)'
              : 'bg-(--panel) text-(--text-2) border-(--line) hover:text-(--ink)'
          }`}
        >
          LOOPS
        </button>
        <button
          onClick={() => onFilterChange({ favoritesOnly: !filterState.favoritesOnly })}
          className={`px-2 py-0.5 font-pixel text-[10px] border flex items-center gap-1 transition ${
            filterState.favoritesOnly
              ? 'bg-(--hw)/20 text-(--hw) border-(--hw)'
              : 'bg-(--panel) text-(--text-2) border-(--line) hover:text-(--ink)'
          }`}
        >
          <Star className={`w-2.5 h-2.5 ${filterState.favoritesOnly ? 'fill-current' : ''}`} />
          FAV
        </button>
      </div>

      {/* MAIN CONTENT AREA ACCORDING TO SELECTED TAB */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {/* ======================================================== */}
        {/* TAB 1: FULL DEDICATED FOLDER EXPLORER (MAX SPACE)         */}
        {/* ======================================================== */}
        {sidebarTab === 'folders' && (
          <div className="space-y-2">
            {/* Header of the folder explorer.
                Le curateur et l'auto-tri vivaient ici en doublon : RANGER
                (header) et FICHIER ▸ Auto-classer font la même chose. */}
            <div className="flex items-center justify-between pb-1 border-b border-(--line)">
              <span className="text-[10px] font-pixel text-(--warning) tracking-wider uppercase flex items-center gap-1.5">
                <Folder className="w-3.5 h-3.5 text-(--warning)" />
                Arborescence Pro
              </span>
            </div>

            {/* Folder Tree List */}
            <div className="space-y-1">
              {/* Root / All Samples Folder */}
              <button
                id="folder-all-btn"
                onClick={() => onFilterChange({ selectedFolderId: null })}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 border transition pixel-btn ${
                  filterState.selectedFolderId === null
                    ? 'bg-(--panel) text-(--focus) border-(--focus) font-bold shadow-xs'
                    : 'bg-(--panel) text-(--ink) border-(--line) hover:border-(--line)'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="text-(--focus) text-sm">📂</span>
                  <span className="font-mono text-xs font-semibold">TOUS LES FICHIERS</span>
                </div>
                <span className="text-[10px] font-pixel px-1.5 py-0.2 bg-(--sel)/15 text-(--focus) border border-(--focus)/30">
                  {Math.max(samples.length, physicalSampleCount)}
                </span>
              </button>

              {/* Hierarchical Folder Rendering */}
              {Math.max(samples.length, physicalSampleCount) === 0 && (
                <p className="px-2.5 py-3 text-[10px] font-mono leading-relaxed text-(--text-2)">
                  Bibliothèque vide : les dossiers apparaissent au premier import.
                  <br />
                  Utilisez IMPORTER, ou CHOISIR UN DOSSIER pour repartir d&apos;un autre dossier.
                </p>
              )}
              {rootFolders.map((rootFolder) => {
                if (Math.max(samples.length, physicalSampleCount) === 0) return null;
                const isRootSel = filterState.selectedFolderId === rootFolder.id;
                const isExpanded = !!expandedFolders[rootFolder.id];
                const childFolders = getChildFolders(rootFolder.id);
                const hasChildren = childFolders.length > 0;

                const totalCount = countFor(rootFolder);

                return (
                  <div key={rootFolder.id} className="space-y-0.5">
                    {/* Root Folder Row */}
                    <div
                      className={`group flex items-center justify-between px-2 py-1.5 border transition pixel-btn ${
                        isRootSel
                          ? 'bg-(--panel) text-(--ink) border-(--warning) font-bold'
                          : 'bg-(--panel) text-(--ink) border-(--line) hover:border-(--line)'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        {hasChildren ? (
                          <button
                            type="button"
                            onClick={(e) => toggleFolderExpand(rootFolder.id, e)}
                            className="p-0.5 hover:bg-(--rail) rounded text-(--text-2) hover:text-(--ink)"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3 h-3 text-(--warning)" />
                            ) : (
                              <ChevronRight className="w-3 h-3 text-(--text-2)" />
                            )}
                          </button>
                        ) : (
                          <span className="w-3" />
                        )}

                        <button
                          onClick={() => onFilterChange({ selectedFolderId: rootFolder.id })}
                          className="flex items-center gap-1.5 flex-1 text-left truncate"
                        >
                          <span style={{ color: rootFolder.color || 'var(--warning)' }} className="text-xs">
                            📁
                          </span>
                          <span className="text-xs font-semibold truncate tracking-tight">
                            {rootFolder.name}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className="text-[10px] font-pixel px-1.5 py-0.2 border"
                          style={{
                            color: rootFolder.color || 'var(--warning)',
                            borderColor: `${rootFolder.color || 'var(--warning)'}44`,
                            backgroundColor: `${rootFolder.color || 'var(--warning)'}15`,
                          }}
                        >
                          {totalCount}
                        </span>
                      </div>
                    </div>

                    {/* Sub-Folders (Level 1) */}
                    {hasChildren && isExpanded && (
                      <div className="pl-3 space-y-0.5 border-l border-(--line) ml-2">
                        {childFolders.map((subFolder) => {
                          const isSubSel = filterState.selectedFolderId === subFolder.id;
                          const isSubExpanded = !!expandedFolders[subFolder.id];
                          const subChildren = getChildFolders(subFolder.id);
                          const hasSubChildren = subChildren.length > 0;

                          const subCount = countFor(subFolder);

                          return (
                            <div key={subFolder.id} className="space-y-0.5">
                              {/* Sub Folder Row */}
                              <div
                                className={`group flex items-center justify-between px-2 py-1 border transition pixel-btn ${
                                  isSubSel
                                    ? 'bg-(--rail) text-(--ink) border-(--focus) font-bold'
                                    : 'bg-(--paper) text-(--text-2) border-(--line) hover:border-(--line)'
                                }`}
                              >
                                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                                  {hasSubChildren ? (
                                    <button
                                      type="button"
                                      onClick={(e) => toggleFolderExpand(subFolder.id, e)}
                                      className="p-0.5 hover:bg-(--rail) rounded text-(--text-2) hover:text-(--ink)"
                                    >
                                      {isSubExpanded ? (
                                        <ChevronDown className="w-2.5 h-2.5 text-(--focus)" />
                                      ) : (
                                        <ChevronRight className="w-2.5 h-2.5 text-(--text-2)" />
                                      )}
                                    </button>
                                  ) : (
                                    <span className="w-2.5" />
                                  )}

                                  <button
                                    onClick={() => onFilterChange({ selectedFolderId: subFolder.id })}
                                    className="flex items-center gap-1.5 flex-1 text-left truncate"
                                  >
                                    <span style={{ color: subFolder.color || 'var(--focus)' }} className="text-[10px]">
                                      ↳
                                    </span>
                                    <span className="text-[11px] truncate">{subFolder.name}</span>
                                  </button>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className="text-[10px] font-pixel px-1 py-0.2 border"
                                    style={{
                                      color: subFolder.color || 'var(--focus)',
                                      borderColor: `${subFolder.color || 'var(--focus)'}44`,
                                      backgroundColor: `${subFolder.color || 'var(--focus)'}15`,
                                    }}
                                  >
                                  {subCount}
                                  </span>
                                </div>
                              </div>

                              {/* Sub-Folders Level 2 */}
                              {hasSubChildren && isSubExpanded && (
                                <div className="pl-3 space-y-0.5 border-l border-(--line) ml-2">
                                  {subChildren.map((leafFolder) => {
                                    const isLeafSel = filterState.selectedFolderId === leafFolder.id;
                                    const leafCount = countFor(leafFolder);

                                    return (
                                      <div
                                        key={leafFolder.id}
                                        className={`group flex items-center justify-between px-2 py-0.5 border transition pixel-btn ${
                                          isLeafSel
                                            ? 'bg-(--rail) text-(--focus) border-(--focus) font-bold'
                                            : 'bg-(--paper) text-(--text-2) border-(--line) hover:border-(--line)'
                                        }`}
                                      >
                                        <button
                                          onClick={() => onFilterChange({ selectedFolderId: leafFolder.id })}
                                          className="flex items-center gap-1.5 flex-1 text-left truncate"
                                        >
                                          <span className="text-[10px] text-(--text-2)">•</span>
                                          <span className="text-[10px] truncate">{leafFolder.name}</span>
                                        </button>
                                        <span className="text-[10px] font-pixel text-(--text-2) bg-(--panel) px-1 py-0.2 border border-(--line)">
                                          {leafCount}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Raccourcis REC / STUDIO OP-1 retirés : l'enregistreur vit dans
                AUDIO/DSP ▸ Enregistreur, le studio OP-1 dans le bouton
                PACK BATTERIE du header et HARDWARE ▸ OP-1. */}
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: SAMPLE TYPES (KICKS, SNARES, 808, LOOPS, ETC.)     */}
        {/* ======================================================== */}
        {sidebarTab === 'types' && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-pixel text-(--focus) pb-1 border-b border-(--line) uppercase">
              ⚡ Catégories Sonores
            </div>
            {SAMPLE_TYPES.map((t) => {
              const isSel = filterState.selectedType === t.id;
              const count = getCountForType(t.id);
              return (
                <button
                  key={t.id}
                  onClick={() => onFilterChange({ selectedType: t.id })}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 border text-xs transition pixel-btn ${
                    isSel
                      ? 'bg-(--panel) text-(--focus) border-(--focus) font-bold'
                      : 'bg-(--panel) text-(--ink) border-(--line) hover:border-(--line)'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2" style={{ backgroundColor: t.color }} />
                    <span className="font-pixel text-[10px]">{t.label}</span>
                  </div>
                  <span className="text-[10px] font-mono text-(--text-2)">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: HARDWARE SAMPLER BANKS (EP-133 SLOTS)             */}
        {/* ======================================================== */}
        {sidebarTab === 'hardware' && (
          <div className="space-y-2">
            <div className="text-[10px] font-pixel text-(--hw) pb-1 border-b border-(--line) flex items-center justify-between">
              <span>🎛️ SLOTS EP-133 K.O. II</span>
              <Radio className="w-3 h-3 text-(--hw)" />
            </div>
            <div className="space-y-1">
              {EP133_PAD_GROUPS.map((pg) => {
                const isSel = filterState.selectedType === pg.type;
                const count = samples.filter((s) => {
                  if (pg.type === 'loop') return s.isLoop || s.category === 'loop' || s.type === 'loop';
                  return s.type === pg.type;
                }).length;
                return (
                  <button
                    key={pg.id}
                    onClick={() =>
                      onFilterChange({
                        selectedType: isSel ? 'all' : (pg.type as SampleType),
                      })
                    }
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 border text-xs transition pixel-btn ${
                      isSel
                        ? 'bg-(--hw)/20 text-(--hw) border-(--hw) font-bold'
                        : 'bg-(--panel) text-(--ink) border-(--line) hover:border-(--line)'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-pixel text-(--hw) bg-(--hw)/15 px-1 border border-(--hw)/30">
                        {pg.slot}
                      </span>
                      <span className="font-mono text-xs font-semibold">{pg.label}</span>
                    </div>
                    <span className="text-[10px] font-pixel text-(--text-2)">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 4: MUSICAL KEYS & BPM FILTER                         */}
        {/* ======================================================== */}
        {sidebarTab === 'keys' && (
          <div className="space-y-3">
            <div>
              <div className="text-[10px] font-pixel text-(--bas) pb-1 border-b border-(--line) mb-2 uppercase">
                🎹 Tonalité Détectée (Root Key)
              </div>
              <div className="grid grid-cols-4 gap-1">
                {MUSICAL_KEYS.map((k) => {
                  const isSel = filterState.selectedKey === k;
                  return (
                    <button
                      key={k}
                      onClick={() => onFilterChange({ selectedKey: k })}
                      className={`py-1 text-[10px] font-pixel font-bold border transition ${
                        isSel
                          ? 'bg-(--bas) text-(--text-inv) border-white'
                          : 'bg-(--panel) text-(--text-2) border-(--line) hover:text-(--ink)'
                      }`}
                    >
                      {k}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-(--line)">
              <div className="flex items-center justify-between text-xs font-mono mb-1.5">
                <span className="font-pixel text-[10px] text-(--bas)">
                  BPM MAX : {filterState.maxBpm}
                </span>
                <button
                  onClick={() => onFilterChange({ minBpm: 60, maxBpm: 180 })}
                  className="text-[10px] font-pixel text-(--focus) hover:underline"
                >
                  RESET
                </button>
              </div>
              <input
                type="range"
                min="60"
                max="180"
                value={filterState.maxBpm}
                onChange={(e) => onFilterChange({ maxBpm: parseInt(e.target.value) })}
                className="w-full h-2 bg-(--rail) border border-(--line) accent-(--bas) cursor-pointer"
              />
            </div>
          </div>
        )}
      </div>

      {/* Footer doc retiré : AIDE ▸ Documentation & Conventions ouvre le même
          guide — un bouton permanent de moins sur l'écran. */}
    </aside>
  );
};

