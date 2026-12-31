import React from 'react';
import { useUiStore } from '../stores/uiStore';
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
  Usb,
} from 'lucide-react';
import { useAuditionLabel } from '../stores/transportStore';
import { ToolsMenu } from './ToolsMenu';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onImportFiles?: (files: FileList | File[]) => void;
  onReactivateWorkFolder?: () => void;
  workFolderName?: string | null;
  workFolderStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
  incomingCount?: number;
  /** More files wait behind `incomingCount` (the scan is bounded). */
  incomingIsPartial?: boolean;
  failedIncomingCount?: number;
  onOpenDspAnalyzer?: () => void;
  onAutoOrganizeLibrary?: () => void;
  isPlaying?: boolean;
  onTogglePlayPause?: () => void;
  onPlayNext?: () => void;
  onPlayPrev?: () => void;
  currentSampleName?: string;
  autoLoudnessLeveling: boolean;
  onToggleAutoLoudness: () => void;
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
    <header id="app-header" className="min-h-14 bg-[#0E0E14] border-b-2 border-[#1E1E26] px-3 sm:px-4 flex items-center justify-between select-none z-30 pixel-box gap-2">
      {/* Brand & Logo */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="w-8 h-8 bg-[#060609] flex items-center justify-center border border-[#00C8D6] rounded pixel-btn overflow-hidden" title="Resonance">
          {/* Chemin relatif : le paquet charge dist/index.html en file://, où un
              « /resonance-logo.png » absolu irait chercher C:\resonance-logo.png. */}
          <img src="./resonance-logo.png" alt="Resonance" className="w-full h-full object-cover" />
        </div>
        <div className="hidden sm:block">
          <div className="flex items-center gap-1.5">
            <h1 className="text-sm font-pixel font-bold tracking-wider text-[#EDEDEE] uppercase">
              RESONANCE
            </h1>
            <span className="px-1.5 py-0.5 text-[9px] font-pixel bg-[#00F0FF]/20 text-[#00F0FF] border border-[#00F0FF]/40">
              DSP PRO
            </span>
          </div>
          <p className="text-[10px] font-pixel text-[#A9A9B2]">
            {samplesCount} SAMPLES • 48kHz
          </p>
        </div>
      </div>

      {/* MASTER PLAYBACK TRANSPORT CONTROLS (Always Accessible Anywhere) */}
      <div className="flex items-center gap-1 bg-[#08080C] px-2 py-1 border-2 border-[#242432] shrink-0">
        {onPlayPrev && (
          <button
            id="global-prev-sample-btn"
            onClick={onPlayPrev}
            className="p-1 text-[#8E8E93] hover:text-white hover:bg-[#181824] transition rounded"
            title="Sample Précédent (Flèche Haut)"
          >
            <SkipBack className="w-3 h-3" />
          </button>
        )}

        {onTogglePlayPause && (
          <button
            id="global-play-pause-btn"
            onClick={onTogglePlayPause}
            className={`flex items-center gap-1 px-2.5 py-0.5 font-pixel text-[9px] font-bold transition pixel-btn ${
              isPlaying
                ? 'bg-[#FF3366] text-white border border-[#FF6688] shadow-sm animate-pulse'
                : 'bg-[#00F0FF] text-black border border-[#00C8D6] hover:bg-[#38BDF8]'
            }`}
            title={`Lecture / Pause (barre d'espace) — ${auditionLabel ?? 'sample sélectionné'}`}
          >
            {isPlaying ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
            <span className="hidden md:inline">{isPlaying ? 'PAUSE' : 'LECTURE'}</span>
            <span className="text-[7px] opacity-70 hidden lg:inline">[ESPACE]</span>
          </button>
        )}

        {onPlayNext && (
          <button
            id="global-next-sample-btn"
            onClick={onPlayNext}
            className="p-1 text-[#8E8E93] hover:text-white hover:bg-[#181824] transition rounded"
            title="Sample Suivant (Flèche Bas)"
          >
            <SkipForward className="w-3 h-3" />
          </button>
        )}

        {/* Current sample label preview */}
        {currentSampleName && (
          <div className="hidden xl:flex items-center gap-1 max-w-[130px] truncate pl-1 text-[9px] font-mono text-[#00F0FF] border-l border-[#222230]">
            <span className="truncate">{currentSampleName}</span>
          </div>
        )}
      </div>

      {/* Center Live Search Bar */}
      <div className="flex-1 max-w-xs min-w-[120px]">
        <div className="relative">
          <Search className="w-3 h-3 text-[#8E8E93] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            id="global-search-input"
            type="text"
            placeholder="Rechercher un sample, BPM, tonalité…"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-[#060609] border-2 border-[#242432] pl-7 pr-2 py-1.5 text-xs font-medium text-[#EDEDEE] placeholder-[#9696A2] focus:outline-none focus:border-[#00F0FF] transition"
          />
        </div>
      </div>

      {/* Right side: work folder, OP-1 machine, and the three main actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* OP-1 machine presence chip (click = rescan) */}
        <button
          id="op1-machine-chip"
          onClick={() => void useOp1Store.getState().refresh()}
          className={`flex items-center gap-1 px-2 py-1 border-2 text-[9px] font-pixel pixel-btn ${
            op1Status === 'connected'
              ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/50 hover:bg-[#10B981]/30'
              : 'bg-[#14141C] text-[#8E8E93] border-[#242432]'
          }`}
          title={
            op1Status === 'connected'
              ? `OP-1 détectée : ${op1Root} — ${op1Packs.length} pack(s) dans drum/user. Cliquer pour re-scanner.`
              : 'Aucune OP-1 détectée. Brancher la machine en mode disque (SHIFT+COM → DISK), puis cliquer pour re-scanner.'
          }
        >
          <Usb className="w-3 h-3" />
          <span className="hidden md:inline">{op1Status === 'connected' ? `OP-1 ${op1Root ?? ''}` : 'OP-1 —'}</span>
          {op1Status === 'connected' && op1Packs.length > 0 && (
            <span className="min-w-4 px-1 bg-black/20 text-[8px] text-current">{op1Packs.length}</span>
          )}
        </button>

        {onReactivateWorkFolder && (
          <button
            id="reactivate-work-folder-btn"
            onClick={onReactivateWorkFolder}
            className="flex items-center gap-1 px-2 py-1 bg-[#FFE600]/15 hover:bg-[#FFE600] text-[#FFE600] hover:text-black border-2 border-[#FFE600]/50 text-[9px] font-pixel font-bold pixel-btn"
            title={workFolderStatus === 'connected' ? `Dossier actif : ${workFolderName || 'sans nom'}. Cliquer pour vérifier l'autorisation.` : 'Connecter ou réactiver le dossier de travail'}
          >
            <FolderOpen className="w-3 h-3" />
            <span className="hidden sm:inline">{workFolderStatus === 'connecting' ? 'CONNEXION…' : workFolderStatus === 'connected' ? 'DOSSIER ACTIF' : 'CONNECTER DOSSIER'}</span>
            {incomingCount > 0 && (
              <span
                className="min-w-4 px-1 bg-black/20 text-[8px] text-current"
                title={`${incomingCount}${incomingIsPartial ? ' au moins' : ''} son(s) en attente de tri dans le dossier de travail`}
              >
                {incomingCount}
                {incomingIsPartial ? '+' : ''}
              </span>
            )}
            {failedIncomingCount > 0 && <span className="min-w-4 px-1 bg-[#FF3366] text-[8px] text-white">!{failedIncomingCount}</span>}
          </button>
        )}

        {/* The three main actions */}
        <button
          id="main-import-btn"
          onClick={() => openModal('smartIngest')}
          className="flex items-center gap-1 px-2.5 py-1 bg-[#00F0FF] text-black font-bold text-[9px] font-pixel hover:bg-[#38BDF8] border-2 border-[#00C8D6] pixel-btn"
          title="Importer des sons : analyse, renommage et rangement automatiques (Ctrl+K)"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>IMPORTER</span>
        </button>

        <button
          id="main-curate-btn"
          onClick={() => openModal('autoCurator')}
          className="flex items-center gap-1 px-2.5 py-1 bg-gradient-to-r from-[#00F0FF] to-[#A855F7] text-black font-extrabold text-[9px] font-pixel hover:opacity-90 border-2 border-[#00C8D6] pixel-btn shadow-md"
          title="Ranger la bibliothèque : analyse DSP, convention de nommage, dossiers (Ctrl+Shift+O)"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>RANGER</span>
        </button>

        <button
          id="main-pack-batterie-btn"
          onClick={() => openModal('op1Studio')}
          className="flex items-center gap-1 px-2.5 py-1 bg-[#FF7A00] text-black font-extrabold text-[9px] font-pixel hover:bg-[#FF9A3C] border-2 border-[#CC6200] pixel-btn shadow-md"
          title="Fabriquer un pack batterie OP-1 : 24 pads mesurés, .aif + convention, envoi sur la machine (Ctrl+G)"
        >
          <Drum className="w-3.5 h-3.5" />
          <span>PACK BATTERIE</span>
        </button>

        {/* Offline tools (tri, vérif, fabrique, analyse OP-1) — one entry point */}
        <ToolsMenu />
      </div>
    </header>
  );
};
