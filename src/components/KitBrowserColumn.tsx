/**
 * Colonne « Kits de sons » — partagée par le Studio Kits (drum) et la page
 * moteurs (synth) : les deux fenêtres partagent le même esprit (DA 7.5/7.6).
 * Pochette en miniature, recherche, tri alphabétique, écoute rapide et envoi
 * machine d'un geste. La colonne ne fait que parcourir et écouter : les
 * opérations complètes (pochette, stockage, machine) restent dans l'onglet
 * packs du builder — une action principale par zone (DS 4.1).
 */
import { packGroup } from '../services/kitCatalogue';
import { useMemo, useState } from 'react';
import type { FC } from 'react';
import { Disc3, Pencil, Play, Search, Square, Usb, X, ArrowDownAZ, ArrowUpAZ, FileCode2 } from 'lucide-react';

export const kitNameOf = (rel: string): string =>
  rel.split('/').pop()!.replace(/\.pack\.json$|\.aiff?$/i, '');

interface KitBrowserColumnProps {
  packs: string[];
  /** Pochettes résolues par chemin relatif (URL d'image ou null). */
  covers: Record<string, string | null>;
  /** Ce que contient chaque kit, en une phrase. */
  contents?: Record<string, string>;
  /** Rayon de chaque kit ; à défaut, le style ou la collection. */
  shelves?: Record<string, string>;
  /** Chemin en cours d'écoute, ou null. */
  previewing: string | null;
  onPreview: (rel: string) => void;
  onLoad?: (rel: string)=>void;
  selected?: string|null; loading?: boolean;
  /** Envoi machine : absent = pas d'envoi depuis cette colonne. */
  onSend?: ((rel: string) => void) | null;
  sending?: string | null;
  machineConnected?: boolean;
  /** Ouvrir le gestionnaire complet (onglet packs du builder). */
  onOpenManager?: (() => void) | null;
  /** Libellés : le Studio Synth parle de patches, pas de kits. */
  titleLabel?: string;
  /** Extraction du nom affiché (défaut : nom de kit .pack.json). */
  nameOf?: (rel: string) => string;
  /** Indication d'écoute (infobulle du bouton lecture). */
  previewHint?: string;
  /** Indication d'envoi machine (infobulle du bouton USB). */
  sendHint?: string;
}

export const KitBrowserColumn: FC<KitBrowserColumnProps> = ({
  packs,
  covers,
  contents = {},
  shelves,
  previewing,
  onPreview, onLoad, selected, loading,
  onSend = null,
  sending = null,
  machineConnected = false,
  onOpenManager = null,
  titleLabel = 'Kits de sons',
  nameOf = kitNameOf,
  previewHint = 'Écouter ce kit (12 s)',
  sendHint = 'Envoyer ce kit sur la machine OP-1 (drum/user)',
}) => {
  const [query, setQuery] = useState('');
  const [desc, setDesc] = useState(false);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return packs
      .filter((rel) => `${nameOf(rel)} ${packGroup(rel)}`.toLowerCase().includes(needle))
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b)) * (desc ? -1 : 1));
  }, [packs, query, desc, nameOf]);

  const grouped=useMemo(()=>{const groups=new Map<string,string[]>();for(const rel of visible){const group=shelves?.[rel]??packGroup(rel);const list=groups.get(group)??[];list.push(rel);groups.set(group,list);}return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b));},[visible, shelves]);

  return (
    <div className="flex w-48 xl:w-72 shrink-0 flex-col border-l border-(--line) bg-(--paper)">
      {/* En-tête : titre, tri, recherche */}
      <div className="space-y-2 border-b border-(--line) p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-(--ink)">
            <Disc3 className="h-3.5 w-3.5 text-(--focus)" />
            {titleLabel} ({packs.length})
          </span>
          <button
            onClick={() => setDesc((d) => !d)}
            className="flex items-center gap-1 rounded border border-(--control) bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--text-2) transition hover:text-(--ink)"
            title={desc ? 'Tri : Z→A' : 'Tri : A→Z'}
          >
            {desc ? <ArrowUpAZ className="h-3 w-3" /> : <ArrowDownAZ className="h-3 w-3" />}
            {desc ? 'Z→A' : 'A→Z'}
          </button>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--text-2)" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher un kit…"
            className="w-full rounded-lg border border-(--line) bg-(--panel) py-1.5 pl-8 pr-7 font-mono text-xs text-(--ink) placeholder-(--text-2) focus:border-(--focus) focus:outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-(--text-2) hover:text-(--ink)"
              title="Effacer la recherche"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Liste des kits */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {packs.length === 0 && (
          <div className="rounded-lg border border-(--line) bg-(--panel) p-3 font-mono text-[10px] leading-relaxed text-(--text-2)">
            Aucun kit pour l'instant. Assemblez un kit dans l&apos;éditeur, puis enregistrez-le dans la bibliothèque.
          </div>
        )}
        {packs.length > 0 && visible.length === 0 && (
          <div className="rounded-lg border border-(--line) bg-(--panel) p-3 font-mono text-[10px] text-(--text-2)">
            Aucun kit ne correspond à « {query} ».
          </div>
        )}
        {grouped.map(([group,rels])=><details key={group} open={!!shelves || !!query || rels.includes(selected??'') || undefined} className="space-y-1"><summary className="cursor-pointer text-xs text-(--warning) font-mono p-1">{group} ({rels.length})</summary>{rels.map((rel) => {
          const name = nameOf(rel);
          const cover = covers[rel];
          const isPreviewing = previewing === rel;
          return (
            <div
              key={rel}
              className={`group flex items-center gap-2 rounded-lg border p-1.5 transition-all ${
                isPreviewing
                  ? 'border-(--focus)/40 bg-(--sel)/15'
                  : 'border-(--line) bg-(--panel) hover:border-(--control) hover:bg-(--rail)'
              }`}
              title={`Kit ${name} — cliquer Écouter pour l'entendre (12 s, même son que le .aif)`}
            >
              {cover ? (
                <img
                  src={cover}
                  alt={`pochette ${name}`}
                  className="h-10 w-10 shrink-0 rounded-md border border-(--line) object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-(--line) bg-(--rail) text-(--text-2)">
                  <FileCode2 className="h-4 w-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <button type="button" disabled={!onLoad || loading} aria-pressed={selected===rel} onClick={()=>onLoad?.(rel)} title={onLoad?`Charger ${name} dans l’éditeur`:name} className="block w-full text-left truncate text-xs font-medium text-(--ink)">{name}</button>
                {shelves && packGroup(rel) !== 'Non classé' && rel.endsWith('.pack.json') && <p className="truncate text-[11px] text-(--warning)">{packGroup(rel)}</p>}
                <p className="line-clamp-2 text-[11px] leading-snug text-(--text-2)" title={contents[rel] ?? rel}>
                  {contents[rel] ?? rel.split('/').slice(0, -1).join('/')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onLoad && (
                  <button
                    type="button"
                    onClick={() => onLoad(rel)}
                    disabled={loading}
                    className={`flex h-7 w-7 items-center justify-center rounded border transition disabled:opacity-40 ${
                      selected === rel ? 'border-(--focus)/40 bg-(--focus) text-(--text-inv)' : 'border-(--line) bg-(--rail) text-(--text-2) hover:text-(--focus)'
                    }`}
                    title={`Ouvrir ${name} pour le modifier`}
                    aria-label={`Modifier ${name}`}
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                )}
                <button
                  onClick={() => onPreview(rel)}
                  className={`flex h-7 w-7 items-center justify-center rounded border transition ${
                    isPreviewing
                      ? 'border-(--focus)/40 bg-(--focus) text-(--text-inv)'
                      : 'border-(--line) bg-(--rail) text-(--text-2) hover:text-(--focus)'
                  }`}
                  title={isPreviewing ? 'Arrêter l\'écoute' : previewHint}
                  aria-label={isPreviewing ? `Arrêter ${name}` : `Écouter ${name}`}
                >
                  {isPreviewing ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3 fill-current" />}
                </button>
                {onSend && machineConnected && (
                  <button
                    onClick={() => onSend(rel)}
                    disabled={sending !== null}
                    className="flex h-7 w-7 items-center justify-center rounded border border-(--hw)/40 bg-(--hw-surface) text-(--hw) transition hover:bg-(--hw) hover:text-(--text-inv) disabled:opacity-40"
                    title={sendHint}
                  >
                    <Usb className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}</details>)}
      </div>

      {onOpenManager && (
        <div className="border-t border-(--line) bg-(--panel) p-2">
          <button
            onClick={onOpenManager}
            className="w-full rounded border border-(--line) bg-(--rail) px-2 py-1.5 font-mono text-[10px] text-(--text-2) transition hover:text-(--ink)"
            title="Onglet packs : pochettes, stockage machine, envois"
          >
            Gérer les packs (pochettes, machine) →
          </button>
        </div>
      )}
    </div>
  );
};
