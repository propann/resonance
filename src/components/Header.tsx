import React from 'react';
import { useUiStore } from '../stores/uiStore';
import { Op1StorageReserve } from './Op1StorageReserve';
import { useOp1Store } from '../stores/op1Store';
import {
  Search,
  FolderOpen,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Sparkles,
  Wand2,
  Drum,
  Waves,
  Usb,
} from 'lucide-react';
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
 * The header keeps only the main actions of the studio — IMPORTER,
 * RANGER, PACK BATTERIE, OUTILS — plus the work folder and the transport.
 * Everything else (convertisseur, slicer, analyseur DSP, enregistrement,
 * EP-133, aide…) lives in the application menu bar above, grouped by theme.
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

  return (
    <header id="app-header" className="min-h-14 bg-(--paper) border-b-2 border-(--line) px-3 sm:px-4 flex items-center justify-between flex-wrap select-none z-30 pixel-box gap-2">
      {/* Brand & Logo */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="w-8 h-8 bg-(--paper) flex items-center justify-center border border-(--focus) rounded pixel-btn overflow-hidden" title="Resonance">
          {/* Chemin relatif : le paquet charge dist/index.html en file://, où un
              « /resonance-logo.png » absolu irait chercher C:\resonance-logo.png. */}
          <img src="./resonance-logo.png" alt="Resonance" className="w-full h-full object-cover" />
        </div>
        <div className="hidden xl:block">
          <div className="flex items-center gap-1.5">
            <h1 className="text-sm font-pixel font-bold tracking-wider text-(--ink) uppercase">
              RESONANCE
            </h1>
            <span className="px-1.5 py-0.5 hidden 2xl:inline text-[10px] font-pixel bg-(--sel)/20 text-(--focus) border border-(--focus)/40">
              DSP PRO
            </span>
          </div>
          <p className="text-[10px] font-pixel text-(--text-2)">
            {samplesCount} SAMPLES
          </p>
        </div>
      </div>

      {/* MASTER PLAYBACK TRANSPORT CONTROLS (Always Accessible Anywhere) */}
      <div className="flex items-center gap-1 bg-(--paper) px-2 py-1 border-2 border-(--line) shrink-0">
        {onPlayPrev && (
          <button
            id="global-prev-sample-btn"
            onClick={onPlayPrev}
            className="p-1 text-(--text-2) hover:text-(--ink) hover:bg-(--panel) transition rounded"
            title="Sample Précédent (Flèche Haut)"
          >
            <SkipBack className="w-3 h-3" />
          </button>
        )}

        {onTogglePlayPause && (
          <button
            id="global-play-pause-btn"
            onClick={onTogglePlayPause}
            className={`flex items-center gap-1 px-2.5 py-0.5 font-pixel text-[10px] font-bold transition pixel-btn ${
              isPlaying
                ? 'bg-(--focus) text-(--text-inv) border border-(--focus)'
                : 'bg-(--focus) text-(--text-inv) border border-(--focus) hover:opacity-90'
            }`}
            title={`Lecture / Pause (barre d'espace) — ${auditionLabel ?? 'sample sélectionné'}`}
          >
            {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
            <span className="hidden md:inline">{isPlaying ? 'PAUSE' : 'LECTURE'}</span>
            <span className="text-[10px] opacity-70 hidden lg:inline">[ESPACE]</span>
          </button>
        )}

        {onPlayNext && (
          <button
            id="global-next-sample-btn"
            onClick={onPlayNext}
            className="p-1 text-(--text-2) hover:text-(--ink) hover:bg-(--panel) transition rounded"
            title="Sample Suivant (Flèche Bas)"
          >
            <SkipForward className="w-3 h-3" />
          </button>
        )}

        {/* Current sample label preview */}
        {currentSampleName && (
          <div className="hidden xl:flex items-center gap-1 max-w-[130px] truncate pl-1 text-[10px] font-mono text-(--focus) border-l border-(--line)">
            <span className="truncate">{currentSampleName}</span>
          </div>
        )}
      </div>

      {/* Center Live Search Bar */}
      <div className="flex-1 max-w-xs min-w-[120px]">
        <div className="relative">
          <Search className="w-3 h-3 text-(--text-2) absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            id="global-search-input"
            type="text"
            placeholder="Rechercher un sample, BPM, tonalité…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-(--paper) border-2 border-(--line) pl-7 pr-2 py-1.5 text-xs font-medium text-(--ink) placeholder-(--text-2) focus:outline-none focus:border-(--focus) transition"
          />
        </div>
      </div>

      {/* Right side: work folder, OP-1 machine, and the three main actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* OP-1 machine presence chip (click = rescan) */}
        <button
          id="op1-machine-chip"
          onClick={() => void useOp1Store.getState().refresh()}
          className={`flex items-center gap-1 px-2 py-1 border-2 text-[10px] font-pixel pixel-btn ${
            op1Status === 'connected'
              ? 'bg-(--focus)/15 text-(--focus) border-(--focus)/50 hover:bg-(--focus)/30'
              : 'bg-(--panel) text-(--text-2) border-(--line)'
          }`}
          title={
            op1Status === 'connected'
              ? `OP-1 détectée : ${op1Root} — ${op1Packs.length} pack(s) dans drum/user. Cliquer pour re-scanner.`
              : op1Status === 'ambiguous' ? 'Plusieurs volumes correspondent à un OP-1 : ne conserver que le bon volume, puis rescanner.' : 'Aucune OP-1 détectée. Brancher la machine en mode disque (SHIFT+COM → DISK), puis cliquer pour re-scanner.'
          }
        >
          <Usb className="w-3 h-3" />
          <span className="hidden md:inline">{op1Status === 'connected' ? `OP-1 ${op1Root ?? ''}` : op1Status === 'ambiguous' ? 'OP-1 ambiguë' : 'OP-1 —'}</span>
          <Op1StorageReserve compact />
          {op1Status === 'connected' && op1Packs.length > 0 && (
            <span className="min-w-4 px-1 bg-black/20 text-[10px] text-current">{op1Packs.length}</span>
          )}
        </button>

        {onReactivateWorkFolder && (
          <button
            id="reactivate-work-folder-btn"
            onClick={onReactivateWorkFolder}
            className="flex items-center gap-1 px-2 py-1 bg-(--warning-surface)/15 hover:bg-(--warning-surface) text-(--warning) hover:text-(--ink) border-2 border-(--warning)/50 text-[10px] font-pixel font-bold pixel-btn"
            title={workFolderStatus === 'connected' ? `Dossier actif : ${workFolderName || 'sans nom'}. Cliquer pour vérifier l'autorisation.` : 'Connecter ou réactiver le dossier de travail'}
          >
            <FolderOpen className="w-3 h-3" />
            <span className="hidden sm:inline">{workFolderStatus === 'connecting' ? 'CONNEXION…' : workFolderStatus === 'connected' ? 'DOSSIER ACTIF' : 'CONNECTER DOSSIER'}</span>
            {incomingCount > 0 && (
              <span
                className="min-w-4 px-1 bg-black/20 text-[10px] text-current"
                title={`${incomingCount}${incomingIsPartial ? ' au moins' : ''} son(s) en attente de tri dans le dossier de travail`}
              >
                {incomingCount}
                {incomingIsPartial ? '+' : ''}
              </span>
            )}
            {failedIncomingCount > 0 && <span className="min-w-4 px-1 bg-(--error) text-[10px] text-(--text-inv)">!{failedIncomingCount}</span>}
          </button>
        )}

        {/* The three main actions */}
        <button
          id="main-import-btn"
          onClick={onImportFiles}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-(--ink) text-(--text-inv) font-semibold text-xs hover:bg-(--ink-hover) border border-(--ink-pressed) rounded"
          title="Importer des sons : analyse, renommage et rangement automatiques par le curateur"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Importer</span>
        </button>

        <button
          id="main-curate-btn"
          onClick={() => openModal('autoCurator')}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-(--panel) text-(--ink) font-semibold text-xs hover:bg-(--hover) border border-(--control) rounded"
          title="Ranger la bibliothèque : analyse DSP, convention de nommage, dossiers"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>Ranger</span>
        </button>

        <button
          id="main-pack-batterie-btn"
          onClick={() => openModal('op1Studio')}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-(--hw) text-(--text-inv) font-semibold text-xs hover:opacity-90 border border-(--hw-ink) rounded"
          title="Fabriquer un pack batterie OP-1 : 24 pads mesurés, .aif + convention, envoi sur la machine"
        >
          <Drum className="w-3.5 h-3.5" />
          <span>Pack batterie</span>
        </button>

        <button
          id="main-pack-synthese-btn"
          onClick={() => openModal('op1Synth')}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-(--hw) text-(--text-inv) font-semibold text-xs hover:opacity-90 border border-(--hw-ink) rounded"
          title="Fabriquer un patch synthèse OP-1 : mesure de la note, 6 s stéréo au format aeoner, envoi sur la machine"
        >
          <Waves className="w-3.5 h-3.5" />
          <span>Pack synthèse</span>
        </button>

        {/* Offline tools (tri, vérif, fabrique, analyse OP-1) — one entry point */}
        <ToolsMenu />
      </div>
    </header>
  );
};
