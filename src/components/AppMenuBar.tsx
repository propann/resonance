import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Bookmark,
  CheckSquare,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  FolderTree,
  HelpCircle,
  Layers,
  Mic,
  ArrowDownUp,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { useUiStore } from '../stores/uiStore';
import { usePatchStore } from '../stores/patchStore';

export interface AppMenuBarProps {
  onChooseLibrary?: () => void;
  onProcessReception?: () => void;
  onRefreshLibrary?: () => void;
  onCleanEmptyFolders?: () => void;
  /** Auto-classer selon l'arborescence d'or — vit ici depuis la simplification. */
  onAutoOrganizeLibrary?: () => void;
  isBackgroundProcessing?: boolean;
  libraryName?: string | null;
  onOpenEp133Export: () => void;
  onSelectAll?: () => void;
  onDeselectAll?: () => void;
  onDeleteSelected?: () => void;
  onExportZip?: () => void;
  autoLoudnessLeveling: boolean;
  onToggleAutoLoudness: () => void;
  activeView: 'library' | 'timbre';
  onViewChange: (view: 'library' | 'timbre') => void;
  /** Load a saved rack patch, then show the rack. */
  onLoadPatch?: (patchId: string) => void;
}

/** One row of a dropdown menu. */
interface MenuItemSpec {
  label: string;
  onClick: () => void;
  icon?: LucideIcon;
  iconClass?: string;
  /** Small right-aligned hint — only for shortcuts that really exist. */
  hint?: string;
  hintClass?: string;
  danger?: boolean;
  /** Emphasized rows: the library pick and the curator. */
  emphasis?: 'purple' | 'cyan';
  /** Marks the view that is currently on screen. */
  active?: boolean;
  title?: string;
}

const MenuSeparator = () => <div className="h-px bg-(--rail) my-1" />;

const MenuItem: React.FC<{ item: MenuItemSpec; close: () => void }> = ({ item, close }) => {
  const Icon = item.icon;
  const base = 'w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left transition';
  const cls = item.danger
    ? `${base} text-(--error) hover:bg-(--error) hover:text-(--text-inv)`
    : item.emphasis === 'purple'
      ? `${base} bg-(--bas)/15 text-(--bas) hover:bg-(--bas) hover:text-(--text-inv) font-bold`
      : item.emphasis === 'cyan'
        ? `${base} text-(--focus) hover:bg-(--focus) hover:text-(--ink) font-bold`
        : item.active
          ? `${base} bg-(--sel)/20 text-(--focus) font-bold`
          : `${base} text-(--ink) hover:bg-(--focus) hover:text-(--ink)`;
  return (
    <button
      onClick={() => {
        item.onClick();
        close();
      }}
      title={item.title}
      className={cls}
    >
      <span className="flex items-center gap-2 min-w-0">
        {Icon && <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${item.iconClass ?? ''}`} />}
        <span className="truncate">{item.label}</span>
      </span>
      {item.hint && (
        <span className={`text-[10px] flex-shrink-0 ${item.hintClass ?? 'opacity-60'}`}>{item.hint}</span>
      )}
    </button>
  );
};

/** A dropdown with its trigger button; open state lives in the parent. */
const Menu: React.FC<{
  menuKey: string;
  label: string;
  buttonId: string;
  widthClass: string;
  activeMenu: string | null;
  onTrigger: (key: string) => void;
  onHover: (key: string) => void;
  onClose: () => void;
  items: Array<MenuItemSpec | 'separator'>;
  extra?: React.ReactNode;
}> = ({ menuKey, label, buttonId, widthClass, activeMenu, onTrigger, onHover, onClose, items, extra }) => {
  const open = activeMenu === menuKey;
  return (
    <div className="relative">
      <button
        id={buttonId}
        onClick={() => onTrigger(menuKey)}
        onMouseEnter={() => onHover(menuKey)}
        className={`px-2 py-1 transition ${
          open ? 'bg-(--focus) text-(--text-inv) font-bold' : 'text-(--text-2) hover:bg-(--panel) hover:text-(--ink)'
        }`}
      >
        {label}
      </button>
      {open && (
        <div className={`absolute left-0 top-full mt-0.5 ${widthClass} bg-(--paper) border-2 border-(--line) shadow-2xl p-1 space-y-0.5 pixel-box`}>
          {items.map((item, idx) =>
            item === 'separator' ? (
              <MenuSeparator key={`sep-${idx}`} />
            ) : (
              <MenuItem key={item.label} item={item} close={onClose} />
            )
          )}
          {extra}
        </div>
      )}
    </div>
  );
};

export const AppMenuBar: React.FC<AppMenuBarProps> = ({
  onChooseLibrary,
  onProcessReception,
  onRefreshLibrary,
  onCleanEmptyFolders,
  onAutoOrganizeLibrary,
  isBackgroundProcessing = false,
  libraryName,
  onOpenEp133Export,
  onSelectAll,
  onDeselectAll,
  onDeleteSelected,
  onExportZip,
  autoLoudnessLeveling,
  onToggleAutoLoudness,
  activeView,
  onViewChange,
  onLoadPatch,
}) => {
  const openModal = useUiStore((state) => state.openModal);
  const patches = usePatchStore((state) => state.patches);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);

  // Close menus on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMenuTrigger = (menuKey: string) => {
    setActiveMenu((prev) => (prev === menuKey ? null : menuKey));
  };

  const handleMenuHover = (menuKey: string) => {
    if (activeMenu !== null && activeMenu !== menuKey) {
      setActiveMenu(menuKey);
    }
  };

  const closeMenus = () => setActiveMenu(null);

  const fileItems: Array<MenuItemSpec | 'separator'> = [
    ...(onChooseLibrary
      ? [{
          label: libraryName ? 'Changer le dossier de travail...' : 'Choisir le dossier de travail...',
          icon: FolderOpen,
          emphasis: 'purple' as const,
          onClick: onChooseLibrary,
        }]
      : []),
    ...(onProcessReception
      ? [{ label: 'Analyser les nouveaux sons de réception', icon: RefreshCw, onClick: onProcessReception }]
      : []),
    ...(onRefreshLibrary
      ? [{ label: 'Rafraîchir la bibliothèque', icon: RefreshCw, onClick: onRefreshLibrary }]
      : []),
    ...(onCleanEmptyFolders
      ? [{ label: 'Supprimer les dossiers vides', icon: Trash2, onClick: onCleanEmptyFolders }]
      : []),
    ...(onAutoOrganizeLibrary
      ? [{ label: 'Auto-classer selon l\'arborescence d\'or...', icon: ArrowDownUp, onClick: onAutoOrganizeLibrary }]
      : []),
    ...(libraryName
      ? [{ label: 'Dédoublonner la bibliothèque...', icon: Copy, onClick: () => openModal('dedupe') }]
      : []),
    'separator',
    {
      label: 'Studio Auto-Curateur & Rangement...',
      icon: Sparkles,
      iconClass: 'text-(--focus)',
      emphasis: 'cyan',
      hint: 'DSP TRI',
      hintClass: 'bg-(--sel)/20 px-1 text-(--focus)',
      onClick: () => openModal('autoCurator'),
    },
    'separator',
    ...(onExportZip
      ? [{ label: 'Exporter la Sélection en ZIP...', icon: Download, onClick: onExportZip }]
      : []),
    {
      label: 'Exporter Pack EP-133 K.O. II...',
      icon: Cpu,
      iconClass: 'text-(--warning)',
      hint: 'EP-133',
      hintClass: 'text-(--warning)',
      onClick: onOpenEp133Export,
    },
    {
      label: 'Studio Kit OP-1 (.aif APPL)...',
      icon: Layers,
      iconClass: 'text-(--hw)',
      hint: 'OP-1',
      hintClass: 'text-(--hw)',
      onClick: () => openModal('op1Studio'),
    },
  ];

  const editItems: Array<MenuItemSpec | 'separator'> = [
    ...(onSelectAll ? [{ label: 'Tout Sélectionner', icon: CheckSquare, onClick: onSelectAll }] : []),
    ...(onDeselectAll ? [{ label: 'Désélectionner Tout', icon: Square, onClick: onDeselectAll }] : []),
    'separator',
    {
      label: 'Convention de Nommage Pro...',
      icon: FolderTree,
      iconClass: 'text-(--bas)',
      hint: 'Ctrl+N',
      onClick: () => openModal('batchNaming'),
    },
    ...(onDeleteSelected ? ['separator' as const, { label: 'Supprimer la sélection', icon: Trash2, danger: true, onClick: onDeleteSelected }] : []),
  ];

  const viewItems: Array<MenuItemSpec | 'separator'> = [
    { label: 'Vue Bibliothèque & Onde', onClick: () => onViewChange('library'), active: activeView === 'library' },
    { label: 'Carte Timbrale 2D (Atlas/XO)', onClick: () => onViewChange('timbre'), active: activeView === 'timbre' },
  ];

  const audioItems: Array<MenuItemSpec | 'separator'> = [
    {
      label: `Auto-Gain EBU R128 (-14 LUFS) — ${autoLoudnessLeveling ? 'ACTIF' : 'OFF'}`,
      icon: Volume2,
      onClick: onToggleAutoLoudness,
    },
    {
      label: 'Convertisseur de Formats par Lot...',
      icon: FileCode2,
      onClick: () => openModal('batchConverter'),
    },
    'separator',
    { label: 'Enregistreur Audio Studio...', icon: Mic, iconClass: 'text-(--error)', onClick: () => openModal('recorder') },
  ];

  const patchItems: Array<MenuItemSpec | 'separator'> = [
    {
      label: 'Enregistrer / nommer le patch en cours...',
      icon: Save,
      emphasis: 'purple',
      onClick: () => openModal('patches'),
    },
    'separator',
  ];

  const hardwareItems: Array<MenuItemSpec | 'separator'> = [
    {
      label: 'Teenage Engineering OP-1 (24 Pads)',
      icon: Layers,
      iconClass: 'text-(--hw)',
      hint: '.AIF',
      hintClass: 'text-(--hw)',
      onClick: () => openModal('op1Studio'),
    },
    {
      label: 'Teenage Engineering EP-133 K.O. II',
      icon: Cpu,
      iconClass: 'text-(--warning)',
      hint: '001-999',
      hintClass: 'text-(--warning)',
      onClick: onOpenEp133Export,
    },
  ];

  const helpItems: Array<MenuItemSpec | 'separator'> = [
    {
      label: 'Documentation & Conventions...',
      icon: BookOpen,
      iconClass: 'text-(--focus)',
      emphasis: 'cyan',
      hint: 'F1',
      hintClass: 'bg-(--sel)/20 px-1 text-(--focus)',
      onClick: () => openModal('doc'),
    },
    { label: 'Raccourcis Clavier Pro...', icon: HelpCircle, iconClass: 'text-(--focus)', onClick: () => openModal('shortcuts') },
    { label: 'Étude Comparative Outils Pro...', icon: Activity, onClick: () => openModal('benchmark') },
  ];

  return (
    <div
      ref={menuBarRef}
      id="app-menu-bar"
      className="relative z-50 bg-(--paper) border-b border-(--line) px-2 py-0.5 flex items-center justify-between text-[10px] font-pixel select-none"
    >
      {/* Top Level Menu Items */}
      <div className="flex items-center gap-1">
        {/* Brand Chip */}
        <div className="flex items-center gap-1.5 px-2 py-0.5 bg-(--sel)/15 border border-(--focus)/30 text-(--focus) mr-2">
          <span className="w-1.5 h-1.5 bg-(--focus) animate-pulse" />
          <span className="font-bold tracking-wider">RESONANCE DSP</span>
        </div>
        {isBackgroundProcessing && (
          <button
            onClick={() => openModal('autoCurator')}
            className="flex items-center gap-1 px-2 py-1 bg-(--error) text-(--text-inv) font-bold animate-pulse hover:opacity-90 transition"
            title="Tri en cours : ouvrir le détail"
          >
            <Activity className="w-3 h-3" />
            <span>TRI EN COURS</span>
          </button>
        )}

        <Menu
          menuKey="file" label="FICHIER" buttonId="menu-file-btn" widthClass="w-64"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={fileItems}
          extra={libraryName ? (
            <div className="px-2 py-1 text-[10px] text-(--bas) truncate" title={libraryName}>
              Bibliothèque active : {libraryName}
            </div>
          ) : undefined}
        />
        <Menu
          menuKey="edit" label="ÉDITION" buttonId="menu-edit-btn" widthClass="w-60"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={editItems}
        />
        <Menu
          menuKey="view" label="AFFICHAGE" buttonId="menu-view-btn" widthClass="w-60"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={viewItems}
        />
        <Menu
          menuKey="audio" label="AUDIO / DSP" buttonId="menu-audio-btn" widthClass="w-64"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={audioItems}
        />
        <Menu
          menuKey="patches" label="PATCHS" buttonId="menu-patches-btn" widthClass="w-72"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={patchItems}
          extra={
            <>
              {patches.length === 0 ? (
                <div className="px-2 py-2 text-[10px] text-(--text-2)">
                  Aucun patch enregistré pour l&apos;instant.
                </div>
              ) : (
                patches.slice(0, 12).map((patch) => (
                  <button
                    key={patch.id}
                    onClick={() => {
                      onLoadPatch?.(patch.id);
                      closeMenus();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left text-(--ink) hover:bg-(--focus) hover:text-(--ink) transition"
                    title={`Charger « ${patch.name} » dans le rack`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Bookmark className="w-3.5 h-3.5 flex-shrink-0" />
                      <span className="truncate">{patch.name}</span>
                    </div>
                    <span className="text-[10px] opacity-60 flex-shrink-0">
                      {patch.state.modules.length} mod.
                    </span>
                  </button>
                ))
              )}
              <div className="h-px bg-(--rail) my-1" />
              <button
                onClick={() => {
                  openModal('patches');
                  closeMenus();
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-(--ink) hover:bg-(--focus) hover:text-(--ink) transition"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Gérer les patchs (renommer, supprimer)...</span>
              </button>
            </>
          }
        />
        <Menu
          menuKey="hardware" label="HARDWARE" buttonId="menu-hardware-btn" widthClass="w-64"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={hardwareItems}
          extra={
            <>
              <div className="h-px bg-(--rail) my-1" />
              <div className="px-2 py-1 text-[10px] text-(--text-2) uppercase">
                Égalisation de Fréquence & Mapping :
              </div>
              <div className="px-2 py-1 text-[10px] text-(--text-2)">
                ✓ AIFF Extended 80-Bit Float COMM
                <br />
                ✓ Balises temporelles JSON APPL &apos;op-1&apos;
                <br />
                ✓ Micro-fades 5ms anti-clics
              </div>
            </>
          }
        />
        <Menu
          menuKey="help" label="AIDE" buttonId="menu-help-btn" widthClass="w-64"
          activeMenu={activeMenu} onTrigger={handleMenuTrigger} onHover={handleMenuHover} onClose={closeMenus}
          items={helpItems}
          extra={
            <>
              <div className="h-px bg-(--rail) my-1" />
              <div className="px-2 py-1 text-[10px] text-(--text-2)">
                Resonance — convention de nommage & arborescence
              </div>
            </>
          }
        />
      </div>
    </div>
  );
};
