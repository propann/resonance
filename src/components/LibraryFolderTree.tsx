import { useMemo, useState } from 'react';
import { ChevronRight, ChevronDown, Folder, FolderOpen, Library } from 'lucide-react';
import type { FolderItem, SampleItem } from '../types/sample';
import { diskPathForFolder, folderLabel, libraryFolderCounts } from '../services/libraryFolders';

/** Show the indexed count and, only when available and different, the
 * physical count. Never present max(index,disk) as a count of playable rows. */
function CountBadge({ indexed, physical }: { indexed: number; physical?: number }) {
  const differs = physical !== undefined && physical !== indexed;
  return <span className="shrink-0 text-[11px] text-(--text-2) tabular-nums text-right"
    title={differs ? `${indexed} indexés, ${physical} sur disque` : `${indexed} indexés`}>
    {indexed.toLocaleString('fr-FR')}{differs && <span className="block text-[10px] text-(--warning)">{physical.toLocaleString('fr-FR')} disque</span>}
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
          className={`flex items-center gap-1 rounded px-1 ${selected === f.id ? 'bg-(--sel) text-(--focus) shadow-[inset_3px_0_0_var(--focus)]' : 'text-(--ink) hover:bg-(--hover)'}`}
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          {nested.length ? (
            <button
              type="button"
              className="flex h-6 w-5 shrink-0 items-center justify-center text-(--text-2) hover:text-(--ink)"
              aria-label={`${open ? 'Replier' : 'Déplier'} ${folderLabel(f)}`}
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
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          <button
            type="button"
            aria-pressed={selected === f.id}
            onClick={() => onSelect(f.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
            title={`Dossier sur le disque : ${f.path.replace(/^\//, '')}`}
          >
            {open && nested.length ? (
              <FolderOpen size={14} className="shrink-0 text-(--warning)" />
            ) : (
              <Folder size={14} className="shrink-0 text-(--warning)" />
            )}
            <span className={`truncate text-xs ${depth === 0 || selected === f.id ? 'font-semibold' : ''}`}>{folderLabel(f)}</span>
          </button>
          <CountBadge indexed={count} physical={disk} />
        </div>
        {open && nested.map((child) => branch(child, depth + 1))}
      </div>
    );
  }
  return (
    <nav aria-label="Dossiers de sons" className="space-y-0.5 font-sans">
      <button
        id={`${idPrefix}folder-all-btn`}
        type="button"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
        className={`mb-1 flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-xs font-semibold ${selected === null ? 'bg-(--sel) text-(--focus) shadow-[inset_3px_0_0_var(--focus)]' : 'text-(--ink) hover:bg-(--hover)'}`}
      >
        <Library size={14} className="shrink-0" />
        <span className="flex-1 truncate text-left">Tous les sons</span>
        <CountBadge indexed={samples.length} physical={physicalSampleCount > 0 ? physicalSampleCount : undefined} />
      </button>
      {(children.get(undefined) ?? []).map((f) => branch(f, 0))}
    </nav>
  );
}
