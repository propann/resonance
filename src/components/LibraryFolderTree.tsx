import { useMemo, useState } from 'react';
import { ChevronRight, ChevronDown, Folder, FolderTree } from 'lucide-react';
import type { FolderItem, SampleItem } from '../types/sample';
import { diskPathForFolder, libraryFolderCounts } from '../services/libraryFolders';

/** Show the indexed count and, only when available and different, the
 * physical count. Never present max(index,disk) as a count of playable rows. */
function CountBadge({ indexed, physical }: { indexed: number; physical?: number }) {
  const differs = physical !== undefined && physical !== indexed;
  return <span className="shrink-0 text-[10px] text-(--text-2) tabular-nums text-right"
    title={differs ? `${indexed} indexés, ${physical} sur disque` : `${indexed} indexés`}>
    {indexed}{differs && <span className="block text-(--warning)">↳ {physical} disque</span>}
  </span>;
}

export function LibraryFolderTree({
  folders,
  samples,
  selected,
  onSelect,
  physicalSampleCount = 0,
  diskFolderCounts,
  idPrefix = '',
}: {
  folders: FolderItem[];
  samples: SampleItem[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  physicalSampleCount?: number;
  diskFolderCounts?: Record<string, number>;
  idPrefix?: string;
}) {
  const [expanded, setExpanded] = useState(
    new Set(['f-root-oneshots', 'f-root-loops', 'f-os-drums', 'f-lp-drums'])
  );
  const counts = useMemo(() => libraryFolderCounts(samples, folders), [folders, samples]);
  const children = useMemo(() => {
    const map = new Map<string | undefined, FolderItem[]>();
    for (const f of folders) {
      const key = f.parentId || undefined;
      const list = map.get(key) ?? [];
      list.push(f);
      map.set(key, list);
    }
    return map;
  }, [folders]);
  function branch(f: FolderItem, depth: number) {
    const nested = children.get(f.id) ?? [];
    const open = expanded.has(f.id);
    const count = counts.get(f.id) ?? 0;
    const disk = diskFolderCounts?.[diskPathForFolder(f)];
    return (
      <div key={f.id}>
        <div
          className={`flex items-center gap-1 border px-1 py-1 pixel-btn ${selected === f.id ? 'border-(--focus) bg-(--rail) text-(--focus)' : 'border-(--line) bg-(--paper) text-(--ink)'}`}
          style={{ marginLeft: depth * 10 }}
        >
          {nested.length ? (
            <button
              type="button"
              aria-label={`${open ? 'Replier' : 'Déplier'} ${f.name}`}
              aria-expanded={open}
              onClick={() =>
                setExpanded((old) => {
                  const next = new Set(old);
                  if (open) next.delete(f.id);
                  else next.add(f.id);
                  return next;
                })
              }
            >
              {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <span className="w-3" />
          )}
          <button
            type="button"
            aria-pressed={selected === f.id}
            onClick={() => onSelect(f.id)}
            className="flex min-w-0 flex-1 items-center gap-1 text-left"
            title={f.path}
          >
            <Folder size={12} className="shrink-0 text-(--warning)" />
            <span className="truncate text-[11px]">{f.name}</span>
          </button>
          <CountBadge indexed={count} physical={disk} />
        </div>
        {open && nested.map((child) => branch(child, depth + 1))}
      </div>
    );
  }
  return (
    <nav aria-label="Arborescence Pro" className="space-y-1 font-mono">
      <p className="flex items-center gap-1 text-[10px] uppercase text-(--warning)">
        <FolderTree size={13} /> Arborescence Pro
      </p>
      <button
        id={`${idPrefix}folder-all-btn`}
        type="button"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
        className={`flex w-full items-center justify-between border px-2 py-1.5 text-xs pixel-btn ${selected === null ? 'border-(--focus) text-(--focus)' : 'border-(--line) text-(--ink)'}`}
      >
        TOUS LES FICHIERS{' '}
        <CountBadge indexed={samples.length} physical={physicalSampleCount > 0 ? physicalSampleCount : undefined} />
      </button>
      {(children.get(undefined) ?? []).map((f) => branch(f, 0))}
    </nav>
  );
}
