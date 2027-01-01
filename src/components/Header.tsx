import React from 'react';
import { useUiStore } from '../stores/uiStore';
import { Op1StorageReserve } from './Op1StorageReserve';
import { useOp1Store } from '../stores/op1Store';
import { Search, FolderOpen, Play, Pause, SkipBack, SkipForward, Plus, Wand2, Drum, Waves, Usb } from 'lucide-react';
import { useAuditionLabel } from '../stores/transportStore';
import { ToolsMenu } from './ToolsMenu';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  /** Opens the system file picker; chosen files go through the curator. */
  onImportFiles: () => void;
  onReactivateWorkFolder?: () => void;
  workFolderName?: string | null;
  workFolderStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
  incomingCount?: number;
  /** More files wait behind `incomingCount` (the scan is bounded). */
  incomingIsPartial?: boolean;
  failedIncomingCount?: number;
  isPlaying?: boolean;
  onTogglePlayPause?: () => void;
  onPlayNext?: () => void;
  onPlayPrev?: () => void;
  currentSampleName?: string;
  samplesCount: number;
}

/**
 * Une seule ligne, lue de gauche à droite : écouter, chercher, le dossier
 * ouvert, ajouter et ranger des sons, puis tout ce qui concerne l'OP-1.
 * Le reste vit dans la barre de menus au-dessus.
 */
export const Header: React.FC<HeaderProps> = ({
  searchQuery,
  onSearchChange,
  onImportFiles,
  onReactivateWorkFolder,
  workFolderName,
  workFolderStatus = 'disconnected',
  incomingCount = 0,
  incomingIsPartial = false,
  failedIncomingCount = 0,
  isPlaying = false,
  onTogglePlayPause,
  onPlayNext,
  onPlayPrev,
  currentSampleName,
  samplesCount,
}) => {
  const openModal = useUiStore((state) => state.openModal);
  // What the space bar would play right now (the page's own audition).
  const auditionLabel = useAuditionLabel();
  // OP-1 hardware presence, polled by the store.
  const op1Status = useOp1Store((s) => s.status);
  const op1Root = useOp1Store((s) => s.root);
  const op1Packs = useOp1Store((s) => s.packs);

  const folderLabel =
    workFolderStatus === 'connecting' ? 'Connexion…'
    : workFolderStatus === 'connected' ? workFolderName || 'Dossier ouvert'
    : workFolderStatus === 'error' ? 'Dossier illisible'
    : 'Choisir un dossier';
  const action = 'flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold transition';
  const neutral = `${action} border-(--control) bg-(--panel) text-(--ink) hover:bg-(--hover)`;

  return (
    <header id="app-header" className="z-30 flex h-12 select-none items-center gap-2 border-b border-(--line) bg-(--paper) px-3">
      {/* Chemin relatif : le paquet charge dist/index.html en file://, où un
          « /resonance-logo.png » absolu irait chercher C:\resonance-logo.png. */}
      <div className="flex shrink-0 items-center gap-2" title={`Resonance — ${samplesCount.toLocaleString('fr-FR')} sons`}>
        <img src="./resonance-logo.png" alt="" className="h-8 w-8 rounded object-cover" />
        <h1 className="sr-only text-sm font-bold text-(--ink) xl:not-sr-only">Resonance</h1>
      </div>

      {/* Écouter : les mêmes commandes sur tous les écrans */}
      <div className="flex shrink-0 items-center rounded border border-(--control) bg-(--panel)">
        {onPlayPrev && (
          <button id="global-prev-sample-btn" onClick={onPlayPrev} className="flex h-8 w-7 items-center justify-center text-(--text-2) hover:text-(--ink)" title="Son précédent (flèche haut)" aria-label="Son précédent">
            <SkipBack className="h-3.5 w-3.5" />
          </button>
        )}
        {onTogglePlayPause && (
          <button
            id="global-play-pause-btn"
            onClick={onTogglePlayPause}
            className="flex h-8 items-center gap-1.5 bg-(--focus) px-3 text-xs font-semibold text-(--text-inv) hover:opacity-90"
            title={`${isPlaying ? 'Pause' : 'Écouter'} (barre d'espace) — ${auditionLabel ?? currentSampleName ?? 'son sélectionné'}`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
            <span>{isPlaying ? 'Pause' : 'Écouter'}</span>
          </button>
        )}
        {onPlayNext && (
          <button id="global-next-sample-btn" onClick={onPlayNext} className="flex h-8 w-7 items-center justify-center text-(--text-2) hover:text-(--ink)" title="Son suivant (flèche bas)" aria-label="Son suivant">
            <SkipForward className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="relative min-w-[120px] flex-1">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--text-2)" />
        <input
          id="global-search-input"
          type="text"
          aria-label="Rechercher un son"
          placeholder="Rechercher un son, un tempo, une note…"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className="h-8 w-full rounded border border-(--control) bg-(--panel) pl-8 pr-2 text-xs text-(--ink) placeholder-(--text-2) transition focus:border-(--focus) focus:outline-none focus:ring-1 focus:ring-(--focus)"
        />
      </div>

      {onReactivateWorkFolder && (
        <button
          id="reactivate-work-folder-btn"
          onClick={onReactivateWorkFolder}
          className={`${action} shrink-0 ${
            workFolderStatus === 'connected'
              ? 'border-(--success) bg-(--success-surface) text-(--success)'
              : workFolderStatus === 'error'
                ? 'border-(--error) bg-(--error-surface) text-(--error)'
                : 'border-(--warning) bg-(--warning-surface) text-(--warning)'
          }`}
          title={workFolderStatus === 'connected' ? `Dossier de travail : ${workFolderName || 'sans nom'}. Cliquer pour relire son contenu.` : 'Connecter le dossier de travail'}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[130px] truncate">{folderLabel}</span>
          {incomingCount > 0 && (
            <span
              className="rounded bg-(--warning-surface) px-1 text-(--warning)"
              title={`${incomingCount}${incomingIsPartial ? ' au moins' : ''} son(s) en attente de tri`}
            >
              {incomingCount}
              {incomingIsPartial ? '+' : ''}
            </span>
          )}
          {failedIncomingCount > 0 && (
            <span className="rounded bg-(--error) px-1 text-(--text-inv)" title={`${failedIncomingCount} son(s) n'ont pas pu être lus`}>!{failedIncomingCount}</span>
          )}
        </button>
      )}

      <div className="flex shrink-0 items-center gap-1">
        <button id="main-import-btn" onClick={onImportFiles} className={`${action} border-(--ink) bg-(--ink) text-(--text-inv) hover:bg-(--ink-hover)`} title="Ajouter des sons : ils sont analysés, renommés et rangés">
          <Plus className="h-3.5 w-3.5" />
          <span>Importer</span>
        </button>
        <button id="main-curate-btn" onClick={() => openModal('autoCurator')} className={neutral} title="Ranger la bibliothèque : analyse, noms et dossiers">
          <Wand2 className="h-3.5 w-3.5" />
          <span>Ranger</span>
        </button>
      </div>

      {/* Tout ce qui concerne l'OP-1 au même endroit */}
      <div role="group" aria-label="OP-1" className="flex shrink-0 items-center divide-x divide-(--hw)/40 overflow-hidden rounded border border-(--hw)">
        <button
          id="op1-machine-chip"
          onClick={() => void useOp1Store.getState().refresh()}
          className={`flex h-8 items-center gap-1 px-2 text-xs font-semibold ${
            op1Status === 'connected' ? 'bg-(--success-surface) text-(--success)' : 'bg-(--panel) text-(--text-2) hover:text-(--ink)'
          }`}
          title={
            op1Status === 'connected'
              ? `OP-1 branché : ${op1Root} — ${op1Packs.length} kit(s) dans drum/user. Cliquer pour vérifier à nouveau.`
              : op1Status === 'ambiguous'
                ? 'Plusieurs volumes ressemblent à un OP-1 : ne garder que le bon, puis cliquer.'
                : 'OP-1 non branché. Le brancher en mode disque (SHIFT+COM → DISK), puis cliquer.'
          }
        >
          <Usb className="h-3.5 w-3.5" />
          <span>{op1Status === 'connected' ? `OP-1 ${op1Root ?? ''}` : op1Status === 'ambiguous' ? 'OP-1 ?' : 'OP-1'}</span>
          <Op1StorageReserve compact />
        </button>
        <button id="main-pack-batterie-btn" onClick={() => openModal('op1Studio')} className="flex h-8 items-center gap-1.5 bg-(--hw-surface) px-2.5 text-xs font-semibold text-(--hw-ink) hover:bg-(--hw) hover:text-(--text-inv)" title="Créer un kit de batterie OP-1 (24 touches)">
          <Drum className="h-3.5 w-3.5" />
          <span>Batterie</span>
        </button>
        <button id="main-pack-synthese-btn" onClick={() => openModal('op1Synth')} className="flex h-8 items-center gap-1.5 bg-(--hw-surface) px-2.5 text-xs font-semibold text-(--hw-ink) hover:bg-(--hw) hover:text-(--text-inv)" title="Créer un son de synthèse OP-1 à partir d'une note">
          <Waves className="h-3.5 w-3.5" />
          <span>Synthèse</span>
        </button>
      </div>

      <ToolsMenu />
    </header>
  );
};
