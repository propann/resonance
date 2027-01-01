import { useMemo, useRef, useState } from 'react';
import { Search, Play, X } from 'lucide-react';
import type { SampleItem } from '../types/sample';
import {
  parsePilotIndex,
  neighbors,
  PILOT_MAX_BYTES,
  type PilotIndex,
  type Neighbor,
  type EmbeddingRow,
} from '../services/embeddingNeighbors';

export type VerifyIndexedSource = (
  sample: SampleItem,
  row: EmbeddingRow,
  action: 'verify' | 'select' | 'play'
) => Promise<void>;
interface Props {
  samples: SampleItem[];
  selectedSampleId: string | null;
  onVerify: VerifyIndexedSource;
  onNeighborPaths: (paths: string[]) => void;
  onClose: () => void;
}
const button = 'border border-(--control) rounded px-2 py-1 hover:bg-(--hover) disabled:opacity-40';
export function SimilarSoundsPanel({
  samples,
  selectedSampleId,
  onVerify,
  onNeighborPaths,
  onClose,
}: Props) {
  const [index, setIndex] = useState<PilotIndex | null>(null);
  const [results, setResults] = useState<Neighbor[]>([]);
  const [reference, setReference] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const byPath = useMemo(() => {
    const map = new Map<string, SampleItem | null>();
    for (const s of samples) if (s.diskPath) map.set(s.diskPath, map.has(s.diskPath) ? null : s);
    return map;
  }, [samples]);
  const selected = useMemo(
    () => samples.find((s) => s.id === selectedSampleId),
    [samples, selectedSampleId]
  );
  const refCurrent = useRef({ byPath, selected, index });
  refCurrent.current = { byPath, selected, index };
  const query =
    selected?.diskPath && byPath.get(selected.diskPath) === selected
      ? index?.rows.get(selected.diskPath)
      : undefined;
  const clear = () => {
    setResults([]);
    setReference(null);
    onNeighborPaths([]);
  };
  const load = async (file: File) => {
    const request = ++epoch.current;
    clear();
    setIndex(null);
    setBusy(true);
    setStatus('');
    try {
      if (file.size > PILOT_MAX_BYTES) throw new Error('Pilote JSON limité à 16 Mio.');
      const next = parsePilotIndex(JSON.parse(await file.text()));
      if (request !== epoch.current) return;
      setIndex(next);
      setStatus('Index chargé, provenance déclarée seulement ; aucune inference CLAP exécutée.');
    } catch (e) {
      if (request === epoch.current) setStatus(e instanceof Error ? e.message : 'Import refusé.');
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  };
  const search = async () => {
    if (!index || !query || !selected || busy) return;
    const request = ++epoch.current;
    clear();
    setBusy(true);
    setStatus('');
    try {
      await onVerify(selected, query, 'verify');
      if (request !== epoch.current) return;
      // Selection/filter/root changes during verification cannot publish a stale query.
      if (
        refCurrent.current.selected !== selected ||
        refCurrent.current.index !== index ||
        refCurrent.current.byPath.get(query.path) !== selected
      )
        throw new Error('Sélection modifiée. Relancez la recherche.');
      const allowed = new Set(
        [...refCurrent.current.byPath].filter(([, s]) => s !== null).map(([p]) => p)
      );
      const found = neighbors(index, query, allowed, 20);
      setResults(found);
      setReference(selected.name);
      onNeighborPaths(found.map((n) => n.row.path));
      setStatus(
        found.length
          ? 'Référence SHA-256 vérifiée. Candidats à vérifier individuellement.'
          : 'Référence vérifiée ; aucun voisin distinct dans ce filtre.'
      );
    } catch (e) {
      if (request === epoch.current)
        setStatus(e instanceof Error ? e.message : 'Recherche impossible.');
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  };
  const activate = async (n: Neighbor, action: 'select' | 'play') => {
    const sample = byPath.get(n.row.path);
    if (!sample || busy) return;
    setBusy(true);
    setStatus('');
    try {
      await onVerify(sample, n.row, action);
      setStatus(
        'Fichier vérifié au SHA-256 avant ' + (action === 'play' ? 'écoute.' : 'sélection.')
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Source indisponible.');
    } finally {
      setBusy(false);
    }
  };
  const matched = useMemo(
    () => (index ? [...index.rows.keys()].filter((p) => byPath.get(p)).length : 0),
    [index, byPath]
  );
  return (
    <section
      className="border-t border-(--line) bg-(--panel) p-2 text-xs space-y-2 max-h-[45%] overflow-y-auto"
      aria-label="Sons similaires"
    >
      <div className="flex items-center justify-between">
        <b>Sons similaires · pilote embeddings</b>
        <button
          aria-label="Fermer les sons similaires"
          className={button}
          disabled={busy}
          onClick={() => {
            ++epoch.current;
            onNeighborPaths([]);
            onClose();
          }}
        >
          <X size={14} />
        </button>
      </div>
      <p>
        CLAP2 non qualifié : aucune génération automatique. Importez un échange local de vecteurs,
        pas un cache interne. Les axes physiques de la carte restent inchangés.
      </p>
      <label className="block">
        Index JSON pilote{' '}
        <input
          type="file"
          aria-label="Index JSON pilote"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void load(file);
          }}
        />
      </label>
      {index && (
        <div className="font-mono break-words">
          <span>
            {index.provenance === 'synthetic' ? 'FIXTURE SYNTHÉTIQUE' : 'SOURCE NON QUALIFIÉE'} ·{' '}
            {index.rows.size} entrées · {matched} chemins dans ce filtre
          </span>
          <br />
          {index.identity.model} · {index.identity.dimension} dimensions · {index.identity.taxonomy}
          <br />
          Révision {index.identity.revision} · {index.identity.preprocessing}
        </div>
      )}
      <div className="flex flex-wrap gap-2 items-center">
        <span>Référence : {selected?.name ?? 'choisir dans la bibliothèque ou sur la carte'}</span>
        <button className={button} disabled={!query || busy} onClick={() => void search()}>
          <Search size={12} className="inline" /> Chercher les voisins
        </button>
      </div>
      {index && selected && !query && (
        <p>Référence absente de l’index, sans chemin disque unique ou hors filtre.</p>
      )}
      {status && <p role="status">{status}</p>}
      {reference && (
        <p>
          Voisins de « {reference} » · cosinus signé [−1, +1], pas une confiance. Anneaux pointillés
          : seuls les candidats déjà mesurés et affichés sur la carte physique.
        </p>
      )}
      {results.length > 0 && (
        <ol className="space-y-1">
          {results.map((n) => {
            const sample = byPath.get(n.row.path);
            return (
              <li
                key={n.row.path}
                className="flex flex-wrap items-center gap-2 border-b border-(--line) py-1"
              >
                <span className="flex-1 min-w-0 break-all" title={n.row.path}>
                  {sample?.name ?? n.row.path}
                  <span className="ml-1 text-(--text-2)">
                    · {n.cosine.toFixed(4)} · SHA à vérifier
                  </span>
                </span>
                <button
                  className={button}
                  disabled={!sample || busy}
                  onClick={() => void activate(n, 'select')}
                >
                  Sélectionner
                </button>
                <button
                  className={button}
                  disabled={!sample || busy}
                  onClick={() => void activate(n, 'play')}
                >
                  <Play size={12} className="inline" /> Écouter
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
