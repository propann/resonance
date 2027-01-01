import React, { useMemo, useState } from 'react';
import { Box, FolderTree, Grid3x3, List, Music, Star, Tag } from 'lucide-react';
import { FolderItem, SampleType, FilterState, SampleItem } from '../types/sample';
import { LibraryFolderTree } from './LibraryFolderTree';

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
  { id: 'all', label: 'Tous les sons', color: 'var(--focus)' },
  { id: 'kick', label: 'Kicks', color: 'var(--drm)' },
  { id: '808', label: '808 et basses', color: 'var(--bas)' },
  { id: 'snare', label: 'Snares et claps', color: 'var(--error)' },
  { id: 'hihat', label: 'Charleys et cymbales', color: 'var(--hw)' },
  { id: 'loop', label: 'Boucles et breaks', color: 'var(--focus)' },
  { id: 'lead', label: 'Synthés et leads', color: 'var(--focus)' },
  { id: 'vocal', label: 'Voix et chants', color: 'var(--error)' },
  { id: 'fx', label: 'Effets et montées', color: 'var(--bas)' },
  { id: 'multi-sound', label: 'Multi-sons', color: 'var(--focus)' },
];

const EP133_PAD_GROUPS = [
  { id: 'pad-1', slot: '001-099', label: 'Kicks', type: 'kick' },
  { id: 'pad-2', slot: '100-199', label: 'Snares', type: 'snare' },
  { id: 'pad-3', slot: '200-299', label: 'Charleys', type: 'hihat' },
  { id: 'pad-4', slot: '300-399', label: 'Claps et percus', type: 'clap' },
  { id: 'pad-5', slot: '400-499', label: '808 et basses', type: '808' },
  { id: 'pad-6', slot: '500-599', label: 'Leads', type: 'lead' },
  { id: 'pad-7', slot: '600-699', label: 'Nappes et accords', type: 'chord' },
  { id: 'pad-8', slot: '700-799', label: 'Voix et effets', type: 'vocal' },
  { id: 'pad-9', slot: '900-999', label: 'Boucles', type: 'loop' },
];

const SIDEBAR_TABS = [
  { id: 'folders', label: 'Dossiers', icon: FolderTree, title: 'Parcourir les dossiers de la bibliothèque' },
  { id: 'types', label: 'Types', icon: Tag, title: 'Filtrer par type de son' },
  { id: 'hardware', label: 'Pads', icon: Grid3x3, title: "Filtrer selon les emplacements de l'EP-133" },
  { id: 'keys', label: 'Notes', icon: Music, title: 'Filtrer par tonalité et tempo' },
] as const;

/** Un bouton à deux états : la même apparence partout dans le panneau. */
const Toggle: React.FC<{
  active: boolean;
  onClick: () => void;
  title?: string;
  id?: string;
  children: React.ReactNode;
}> = ({ active, onClick, title, id, children }) => (
  <button
    id={id}
    type="button"
    aria-pressed={active}
    onClick={onClick}
    title={title}
    className={`flex min-w-0 flex-1 items-center justify-center gap-1 rounded border px-1 py-1 text-[11px] transition ${
      active
        ? 'border-(--focus) bg-(--sel) font-semibold text-(--focus)'
        : 'border-(--line) bg-(--panel) text-(--text-2) hover:border-(--control) hover:text-(--ink)'
    }`}
  >
    {children}
  </button>
);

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
  // Un seul passage sur la bibliothèque : elle dépasse 100 000 sons.
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let loops = 0;
    for (const s of samples) {
      counts[s.type] = (counts[s.type] ?? 0) + 1;
      if (s.isLoop || s.category === 'loop' || s.type === 'loop') loops++;
    }
    return { ...counts, loop: loops } as Record<string, number>;
  }, [samples]);
  const getCountForType = (type: SampleType | 'all') => {
    if (type === 'all') return samples.length;
    if (type === 'snare') return (typeCounts.snare ?? 0) + (typeCounts.clap ?? 0);
    if (type === 'hihat') return (typeCounts.hihat ?? 0) + (typeCounts.cymbal ?? 0);
    return typeCounts[type] ?? 0;
  };

  return (
    <aside
      id="app-sidebar"
      style={{
        width: width ? `${width}px` : undefined,
        minWidth: width ? `${width}px` : undefined,
        maxWidth: width ? `${width}px` : undefined,
      }}
      className={`${width ? '' : 'w-72 sm:w-80'} bg-(--paper) flex flex-col h-full select-none overflow-hidden z-20 font-sans text-xs flex-shrink-0`}
    >
      <div className="space-y-2 border-b border-(--line) p-2">
        {/* Deux façons de voir les mêmes sons */}
        <div className="flex gap-1">
          <Toggle id="view-library-tab" active={activeView === 'library'} onClick={() => onViewChange('library')} title="Voir les sons en liste">
            <List size={13} className="shrink-0" /> Liste
          </Toggle>
          <Toggle id="view-timbre-tab" active={activeView === 'timbre'} onClick={() => onViewChange('timbre')} title="Voir les sons regroupés par ressemblance (F2)">
            <Box size={13} className="shrink-0" /> Carte 3D
          </Toggle>
        </div>

        {/* Comment chercher */}
        <div role="tablist" aria-label="Classement" className="flex border-b border-(--line)">
          {SIDEBAR_TABS.map(({ id, label, icon: Icon, title }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={sidebarTab === id}
              title={title}
              onClick={() => setSidebarTab(id)}
              className={`-mb-px flex min-w-0 flex-1 flex-col items-center gap-0.5 border-b-2 py-1 text-[11px] transition ${
                sidebarTab === id
                  ? 'border-(--focus) font-semibold text-(--focus)'
                  : 'border-transparent text-(--text-2) hover:text-(--ink)'
              }`}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>

        {/* Filtres rapides, toujours visibles */}
        <div className="flex gap-1">
          <Toggle
            active={filterState.selectedCategory === 'one-shot'}
            onClick={() => onFilterChange({ selectedCategory: filterState.selectedCategory === 'one-shot' ? 'all' : 'one-shot' })}
            title="Ne montrer que les sons joués une seule fois"
          >
            Seuls
          </Toggle>
          <Toggle
            active={filterState.selectedCategory === 'loop'}
            onClick={() => onFilterChange({ selectedCategory: filterState.selectedCategory === 'loop' ? 'all' : 'loop' })}
            title="Ne montrer que les boucles"
          >
            Boucles
          </Toggle>
          <Toggle
            active={filterState.favoritesOnly}
            onClick={() => onFilterChange({ favoritesOnly: !filterState.favoritesOnly })}
            title="Ne montrer que les favoris"
          >
            <Star size={12} className={`shrink-0 ${filterState.favoritesOnly ? 'fill-current' : ''}`} /> Favoris
          </Toggle>
        </div>
      </div>

      {/* MAIN CONTENT AREA ACCORDING TO SELECTED TAB */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {/* ======================================================== */}
        {/* TAB 1: FULL DEDICATED FOLDER EXPLORER (MAX SPACE)         */}
        {/* ======================================================== */}
        {sidebarTab === 'folders' && <LibraryFolderTree folders={folders} samples={samples} selected={filterState.selectedFolderId} onSelect={selectedFolderId => onFilterChange({selectedFolderId})} physicalSampleCount={physicalSampleCount} diskFolderCounts={diskFolderCounts}/>}

        {/* ======================================================== */}
        {/* TAB 2: SAMPLE TYPES (KICKS, SNARES, 808, LOOPS, ETC.)     */}
        {/* ======================================================== */}
        {sidebarTab === 'types' && (
          <div className="space-y-0.5">
            {SAMPLE_TYPES.map((t) => {
              const isSel = filterState.selectedType === t.id;
              const count = getCountForType(t.id);
              return (
                <button
                  key={t.id}
                  onClick={() => onFilterChange({ selectedType: t.id })}
                  className={`w-full flex items-center justify-between rounded px-2 py-1.5 text-xs transition ${
                    isSel
                      ? 'bg-(--sel) font-semibold text-(--focus) shadow-[inset_3px_0_0_var(--focus)]'
                      : 'text-(--ink) hover:bg-(--hover)'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: t.color }} />
                    <span>{t.label}</span>
                  </div>
                  <span className="text-[11px] tabular-nums text-(--text-2)">{count.toLocaleString('fr-FR')}</span>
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
            <p className="text-[11px] text-(--text-2)">Emplacements de l'EP-133 K.O. II</p>
            <div className="space-y-1">
              {EP133_PAD_GROUPS.map((pg) => {
                const isSel = filterState.selectedType === pg.type;
                const count = typeCounts[pg.type] ?? 0;
                return (
                  <button
                    key={pg.id}
                    onClick={() =>
                      onFilterChange({
                        selectedType: isSel ? 'all' : (pg.type as SampleType),
                      })
                    }
                    className={`w-full flex items-center justify-between rounded px-2 py-1.5 text-xs transition ${
                    isSel
                      ? 'bg-(--sel) font-semibold text-(--focus) shadow-[inset_3px_0_0_var(--focus)]'
                      : 'text-(--ink) hover:bg-(--hover)'
                  }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-(--hw-surface) px-1 font-mono text-[10px] text-(--hw-ink)">
                        {pg.slot}
                      </span>
                      <span>{pg.label}</span>
                    </div>
                    <span className="text-[11px] tabular-nums text-(--text-2)">{count.toLocaleString('fr-FR')}</span>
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
              <p className="mb-2 text-[11px] text-(--text-2)">Tonalité</p>
              <div className="grid grid-cols-4 gap-1">
                {MUSICAL_KEYS.map((k) => {
                  const isSel = filterState.selectedKey === k;
                  return (
                    <button
                      key={k}
                      onClick={() => onFilterChange({ selectedKey: k })}
                      className={`rounded border py-1 text-[11px] transition ${
                        isSel
                          ? 'border-(--focus) bg-(--sel) font-semibold text-(--focus)'
                          : 'border-(--line) bg-(--panel) text-(--text-2) hover:text-(--ink)'
                      }`}
                    >
                      {k === 'all' ? 'Toutes' : k}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-(--line)">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[11px] text-(--text-2)">
                  Tempo maximum : {filterState.maxBpm} BPM
                </span>
                <button
                  onClick={() => onFilterChange({ minBpm: 60, maxBpm: 180 })}
                  className="text-[11px] text-(--focus) hover:underline"
                >
                  Effacer
                </button>
              </div>
              <input
                type="range"
                aria-label="Tempo maximum"
                min="60"
                max="180"
                value={filterState.maxBpm}
                onChange={(e) => onFilterChange({ maxBpm: parseInt(e.target.value) })}
                className="w-full h-2 bg-(--rail) border border-(--line) accent-(--focus) cursor-pointer"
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

