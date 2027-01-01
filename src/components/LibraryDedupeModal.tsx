import React, { useState } from 'react';
import { Copy, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import { Modal } from './Modal';
import { toast } from '../stores/toastStore';
import {
  removeDuplicateGroups,
  scanLibraryDuplicates,
  type DedupeScan,
} from '../services/libraryDedupe';
import { previewManifestRebuild, rebuildManifestFromDisk } from '../services/manifestRebuilder';
import type { DirectoryHandle } from '../services/localLibrary';

interface LibraryDedupeModalProps {
  isOpen: boolean;
  onClose: () => void;
  libraryRoot: DirectoryHandle | null;
  /** Re-read the library after files were removed. */
  onLibraryChanged: () => void;
}

const formatMb = (bytes: number): string => `${(bytes / 1048576).toFixed(1)} Mo`;

/**
 * Finds files with identical content in the library and, on demand, removes
 * the extra copies. The scan never deletes anything: removal is a second,
 * explicit click, and the surviving copy is the one whose name was not pushed
 * aside by a `_2` collision suffix.
 */
export const LibraryDedupeModal: React.FC<LibraryDedupeModalProps> = ({
  isOpen,
  onClose,
  libraryRoot,
  onLibraryChanged,
}) => {
  const [scan, setScan] = useState<DedupeScan | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isRebuilding, setIsRebuilding] = useState(false);

  const duplicateCount = scan?.groups.reduce((n, g) => n + g.duplicates.length, 0) ?? 0;

  const handleScan = async () => {
    if (!libraryRoot) return;
    setScan(null);
    setProgress({ done: 0, total: 0 });
    try {
      const result = await scanLibraryDuplicates(libraryRoot, (done, total) =>
        setProgress({ done, total })
      );
      setScan(result);
    } catch (error) {
      console.error('Analyse des doublons impossible', error);
      toast.error("L'analyse des doublons a échoué. Reconnectez le dossier de travail.");
    } finally {
      setProgress(null);
    }
  };

  /**
   * Re-registers every file found in the library folders. Used when the
   * manifest has fallen behind what is on disk — the sounds are there, the app
   * just no longer lists them.
   */
  const handleRebuild = async () => {
    if (!libraryRoot) return;
    setIsRebuilding(true);
    try {
      const plan = await previewManifestRebuild(libraryRoot);
      if (!plan.added && !plan.missing && !plan.damaged) {
        toast.info(`Le catalogue correspond déjà aux ${plan.onDisk} sons du disque.`);
        return;
      }
      const lines = [
        `${plan.added} son(s) à ajouter au catalogue`,
        `${plan.missing} ligne(s) sans fichier à retirer`,
        ...(plan.damaged ? [`${plan.damaged} ligne(s) illisible(s) à mettre de côté`] : []),
      ];
      if (!window.confirm(`Remettre le catalogue à jour ?\n\n${lines.join('\n')}\n\nAucun son n’est touché. L’ancien catalogue est sauvegardé.`)) return;
      const done = await rebuildManifestFromDisk(libraryRoot);
      toast.success(
        `Catalogue à jour : ${done.after} sons (${done.added} ajoutés, ${done.missing} retirés).${done.backup ? ` Sauvegarde : ${done.backup}` : ''}`
      );
      onLibraryChanged();
    } catch (error) {
      console.error('Reconstruction du manifeste impossible', error);
      toast.error('Impossible de reconstruire le manifeste.');
    } finally {
      setIsRebuilding(false);
    }
  };

  const handleRemove = async () => {
    if (!libraryRoot || !scan || duplicateCount === 0) return;
    setIsRemoving(true);
    try {
      const { removedFiles, prunedEntries } = await removeDuplicateGroups(libraryRoot, scan.groups);
      toast.success(
        `${removedFiles} doublon(s) supprimé(s), ${prunedEntries} entrée(s) retirée(s) du manifeste.`
      );
      setScan(null);
      onLibraryChanged();
    } catch (error) {
      console.error('Suppression des doublons impossible', error);
      toast.error('Impossible de supprimer les doublons.');
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      accent='var(--hw)'
      icon={<Copy className="h-4 w-4" />}
      title="Dédoublonner la bibliothèque"
      subtitle="Repère les fichiers au contenu identique et retire les copies en trop"
    >
      <div className="space-y-4 font-mono text-xs">
        <div className="flex items-center gap-3 border border-(--hw)/40 bg-(--hw)/10 p-3">
          <button
            onClick={() => void handleScan()}
            disabled={!libraryRoot || progress !== null || isRemoving}
            className="flex items-center gap-2 border border-(--hw) bg-(--hw) px-3 py-1.5 font-bold text-(--text-inv) transition hover:bg-(--warning-surface) disabled:opacity-40"
          >
            {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>{progress ? 'Analyse...' : 'Analyser la bibliothèque'}</span>
          </button>
          <button
            onClick={() => void handleRebuild()}
            disabled={!libraryRoot || isRebuilding || progress !== null}
            className="flex items-center gap-2 border border-(--hw)/60 px-3 py-1.5 font-bold text-(--warning) transition hover:bg-(--hw)/20 disabled:opacity-40"
            title="Ré-enregistrer dans le manifeste tous les fichiers présents dans les dossiers de la bibliothèque"
          >
            {isRebuilding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            <span>{isRebuilding ? 'Reconstruction...' : 'Reconstruire le manifeste'}</span>
          </button>
          <p className="text-[10px] text-(--warning)">
            {progress
              ? `Comparaison octet par octet : ${progress.done} / ${progress.total} fichier(s) de même taille`
              : 'Seuls les fichiers de taille identique sont lus — l’analyse ne supprime rien.'}
          </p>
        </div>

        {scan && (
          <>
            <div className="flex flex-wrap items-center gap-4 border border-(--line) bg-(--panel) px-3 py-2 text-[10px]">
              <span className="text-(--text-2)">
                {scan.scanned} fichier(s) en bibliothèque, {scan.hashed} comparé(s)
              </span>
              <span className={duplicateCount > 0 ? 'font-bold text-(--hw)' : 'text-(--success)'}>
                {duplicateCount > 0
                  ? `${duplicateCount} doublon(s) dans ${scan.groups.length} groupe(s) — ${formatMb(scan.reclaimedBytes)} à récupérer`
                  : 'Aucun doublon : la bibliothèque est propre.'}
              </span>
              {duplicateCount > 0 && (
                <button
                  onClick={() => void handleRemove()}
                  disabled={isRemoving}
                  className="ml-auto flex items-center gap-1.5 border border-(--error) bg-(--error)/15 px-3 py-1.5 font-bold text-(--error) transition hover:bg-(--error) hover:text-(--text-inv) disabled:opacity-40"
                  title="Supprime les copies en trop, garde un exemplaire de chaque son"
                >
                  {isRemoving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  <span>Supprimer les {duplicateCount} doublon(s)</span>
                </button>
              )}
            </div>

            {scan.groups.length > 0 && (
              <ul className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                {scan.groups.map((group) => (
                  <li key={group.hash} className="border border-(--line) bg-(--panel) p-2">
                    <div className="flex items-center gap-2 text-(--success)">
                      <span className="text-[10px] font-bold uppercase">Gardé</span>
                      <span className="truncate">{group.keep.relPath}</span>
                    </div>
                    {group.duplicates.map((dup) => (
                      <div key={dup.relPath} className="flex items-center gap-2 text-(--error)">
                        <span className="text-[10px] font-bold uppercase">Doublon</span>
                        <span className="truncate">{dup.relPath}</span>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
