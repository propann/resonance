import { TYPE_BADGES } from './sampleTableColumns';
import { useMemo, useState } from 'react';
import type { ReactNode, DragEvent } from 'react';
import { Play, Search } from 'lucide-react';
import { LibraryFolderTree } from './LibraryFolderTree';
import { folderMatcher } from '../services/libraryFolders';
import { useLibraryStore } from '../stores/libraryStore';
import type { SampleItem } from '../types/sample';

export function StudioSampleExplorer({
  samples,
  selectedId,
  onSelect,
  onPreview,
  onDragStart,
  footer,
}: {
  samples: SampleItem[];
  selectedId?: string | null;
  onSelect: (sample: SampleItem) => void;
  onPreview?: (sample: SampleItem) => void;
  onDragStart?: (event: DragEvent, sample: SampleItem) => void;
  footer?: ReactNode;
}) {
  const folders = useLibraryStore((s) => s.folders);
  const [folder, setFolder] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const inFolder = folderMatcher(folder, folders);
    const needle = query.trim().toLowerCase();
    return samples.filter(
      (s) =>
        inFolder(s) &&
        (!needle ||
          [s.name, s.originalFileName, s.type, s.folderPath, ...(s.tags ?? [])].some((v) =>
            v?.toLowerCase().includes(needle)
          ))
    );
  }, [samples, folders, folder, query]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / 50));
  const activePage = Math.min(page, totalPages - 1);
  return (
    <aside
      aria-label="Explorateur des sons"
      className="flex w-48 xl:w-72 shrink-0 flex-col overflow-hidden border-r border-(--line) bg-(--paper)"
    >
      <div className="space-y-2 border-b border-(--line) p-2">
        <label className="flex items-center gap-1 text-xs text-(--ink)">
          <Search size={14} />
          <input
            aria-label="Rechercher un son"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Nom, famille…"
            className="min-w-0 w-full bg-(--panel) border border-(--line) px-2 py-1"
          />
        </label>
      </div>
      <div className="max-h-[42%] min-h-0 overflow-y-auto p-2 border-b border-(--line)">
        <LibraryFolderTree
          idPrefix="studio-"
          folders={folders}
          samples={samples}
          selected={folder}
          onSelect={(id) => {
            setFolder(id);
            setPage(0);
          }}
        />
      </div>
      <p className="px-2 pt-2 text-[10px] font-mono text-(--text-2)" role="status">
        {filtered.length} sons · page {activePage + 1}/{totalPages}
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
        {filtered.slice(activePage * 50, activePage * 50 + 50).map((s) => (
          <div
            key={s.id}
            draggable={!!onDragStart}
            onDragStart={(e) => onDragStart?.(e, s)}
            className={`flex gap-1 items-center border rounded p-1 ${selectedId === s.id ? 'border-(--focus) bg-(--rail)' : 'border-(--line)'}`}
          >
            <button
              type="button"
              onClick={() => onSelect(s)}
              className="min-w-0 flex-1 text-left"
              aria-pressed={selectedId === s.id}
              title={s.name}
            >
              <span className="block truncate text-xs">{s.name}</span>
              <span className="block text-[10px] text-(--text-2)">
                {TYPE_BADGES[s.type]?.label ?? s.type} · {s.duration > 0 ? `${s.duration.toFixed(2)} s` : 'durée non mesurée'}
              </span>
            </button>
            {onPreview && (
              <button
                aria-label={`Écouter ${s.name}`}
                type="button"
                onClick={() => onPreview(s)}
                className="p-1 text-(--focus)"
              >
                <Play size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between p-2 text-xs border-t border-(--line)">
        <button disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>
          ← Précédent
        </button>
        <button disabled={activePage + 1 >= totalPages} onClick={() => setPage(activePage + 1)}>
          Suivant →
        </button>
      </div>
      {footer}
    </aside>
  );
}
