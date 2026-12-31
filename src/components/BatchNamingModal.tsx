import React, { useState, useMemo } from 'react';
import { toast } from '../stores/toastStore';
import { Sparkles, Sliders, FolderTree, CheckCircle2, Download, ArrowRight } from 'lucide-react';
import { Modal } from './Modal';
import { SampleItem } from '../types/sample';
import {
  NamingConventionConfig,
  NamingConventionPreset,
  DEFAULT_NAMING_CONFIG,
  batchRenameSamples,
} from '../services/sampleNamingConvention';
import { exportMultipleWavsAsZip, triggerFileDownload } from '../services/audioConverter';

interface BatchNamingModalProps {
  isOpen: boolean;
  onClose: () => void;
  samples: SampleItem[];
  onApplyRename: (updatedSamples: SampleItem[]) => void;
}

export const BatchNamingModal: React.FC<BatchNamingModalProps> = ({
  isOpen,
  onClose,
  samples,
  onApplyRename,
}) => {
  const [config, setConfig] = useState<NamingConventionConfig>({
    ...DEFAULT_NAMING_CONFIG,
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);

  // Compute live diff list
  const { updatedSamples, diffList } = useMemo(() => {
    return batchRenameSamples(samples, config);
  }, [samples, config]);

  const changedCount = diffList.filter((d) => d.changed).length;

  const handleApplyChanges = () => {
    onApplyRename(updatedSamples);
    setStatusMessage(`${samples.length} samples renommés et réorganisés selon la convention !`);
    setTimeout(() => {
      setStatusMessage(null);
      onClose();
    }, 1500);
  };

  const handleExportZip = async () => {
    setIsExportingZip(true);
    setStatusMessage('Génération du pack ZIP structuré et renommé...');
    try {
      const itemsToExport = updatedSamples.map((s) => ({
        sample: s,
        destinationPath: s.path || `${s.folderId || 'samples'}/${s.name}`,
      }));

      const zipBlob = await exportMultipleWavsAsZip(itemsToExport, {
        onProgress: (current, total) => {
          setStatusMessage(`Export ZIP en cours (${current}/${total})...`);
        },
      });

      triggerFileDownload(zipBlob, `Resonance_Studio_Pack_${new Date().toISOString().slice(0, 10)}.zip`);
      setStatusMessage('Pack ZIP téléchargé avec succès !');
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err) {
      console.error('Erreur export ZIP', err);
      toast.error('Erreur lors de la génération du ZIP.');
    } finally {
      setIsExportingZip(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="full"
      icon={<FolderTree className="h-5 w-5" />}
      title="Convention de nommage & rangement standard studio"
      subtitle="Standardisation des tags, tonalités, BPM, catégories et arborescence de dossiers"
      bodyClassName="flex flex-col overflow-hidden"
      headerRight={
        <>
          <button
            onClick={handleApplyChanges}
            className="px-3.5 py-1.5 rounded-lg bg-(--focus) hover:opacity-90 text-(--text-inv) font-mono text-xs font-bold flex items-center gap-1.5 transition-all shadow"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Appliquer ({changedCount})
          </button>

          <button
            onClick={handleExportZip}
            disabled={isExportingZip}
            className="px-3 py-1.5 rounded-lg bg-(--rail) hover:bg-(--rail) border border-(--line) text-xs font-mono text-(--ink) flex items-center gap-1.5 transition-all"
          >
            <Download className="w-3.5 h-3.5 text-(--hw)" />
            Exporter ZIP
          </button>

        </>
      }
    >
        {/* Status banner */}
        {statusMessage && (
          <div className="bg-(--sel)/15 border-b border-(--focus)/30 px-5 py-1.5 text-xs font-mono text-(--focus) flex items-center gap-2 animate-in fade-in">
            <Sparkles className="w-3.5 h-3.5" />
            {statusMessage}
          </div>
        )}

        {/* Configuration Controls Bar */}
        <div className="p-4 bg-(--paper) border-b border-(--line) space-y-3">
          {/* Preset Buttons */}
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-mono text-(--text-2) uppercase tracking-wider flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-(--focus)" />
              Modèle de Convention :
            </span>

            <div className="flex flex-wrap gap-1.5 text-xs font-mono">
              {[
                { id: 'industry_pro', label: 'Industry Pro (Master)', example: 'DRUM_KICK_F#m_140BPM_Punchy_24b44ks' },
                { id: 'splice_pro', label: 'Splice / Commercial Pro', example: 'AZ_Kick_Punchy_F#m_140' },
                { id: 'teenage_eng', label: 'Teenage Eng. (Hardware)', example: '001_KCK_Punchy' },
                { id: 'daw_clean', label: 'DAW Clean', example: 'Kick Punchy F#m 140bpm' },
                { id: 'minimal_type', label: 'Minimaliste (KCK_Nom)', example: 'KCK_Punchy' },
                { id: 'custom', label: 'Motif Personnalisé', example: '{category}_{name}_{key}' },
              ].map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => setConfig((prev) => ({ ...prev, preset: preset.id as NamingConventionPreset }))}
                  className={`px-3 py-1 rounded-lg border transition-all ${
                    config.preset === preset.id
                      ? 'bg-(--sel)/15 border-(--focus) text-(--focus) font-bold shadow'
                      : 'bg-(--panel) border-(--line) text-(--text-2) hover:text-(--ink) hover:bg-(--rail)'
                  }`}
                  title={preset.example}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Options Toggles */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 pt-1 text-xs font-mono">
            {/* Prefix */}
            <div className="bg-(--panel) p-2 rounded-lg border border-(--line) space-y-1">
              <span className="text-[10px] text-(--text-2) block">Préfixe :</span>
              <input
                type="text"
                value={config.prefix}
                onChange={(e) => setConfig((prev) => ({ ...prev, prefix: e.target.value }))}
                className="w-full bg-(--rail) border border-(--line) rounded px-2 py-0.5 text-xs text-(--ink) focus:outline-none focus:border-(--focus)"
                placeholder="AZ"
              />
            </div>

            {/* Separator */}
            <div className="bg-(--panel) p-2 rounded-lg border border-(--line) space-y-1">
              <span className="text-[10px] text-(--text-2) block">Séparateur :</span>
              <select
                value={config.separator}
                onChange={(e) => setConfig((prev) => ({ ...prev, separator: e.target.value as any }))}
                className="w-full bg-(--rail) border border-(--line) rounded px-2 py-0.5 text-xs text-(--ink) focus:outline-none focus:border-(--focus)"
              >
                <option value="_">Tiret bas ( _ )</option>
                <option value="-">Tiret ( - )</option>
                <option value=" ">Espace (   )</option>
                <option value=".">Point ( . )</option>
              </select>
            </div>

            {/* Include Key */}
            <label className="bg-(--panel) p-2 rounded-lg border border-(--line) flex items-center justify-between cursor-pointer">
              <span className="text-[11px] text-(--ink)">Inclure Tonalité</span>
              <input
                type="checkbox"
                checked={config.includeKey}
                onChange={(e) => setConfig((prev) => ({ ...prev, includeKey: e.target.checked }))}
                className="rounded bg-(--rail) border-(--line) text-(--focus) focus:ring-0"
              />
            </label>

            {/* Include BPM */}
            <label className="bg-(--panel) p-2 rounded-lg border border-(--line) flex items-center justify-between cursor-pointer">
              <span className="text-[11px] text-(--ink)">Inclure BPM</span>
              <input
                type="checkbox"
                checked={config.includeBpm}
                onChange={(e) => setConfig((prev) => ({ ...prev, includeBpm: e.target.checked }))}
                className="rounded bg-(--rail) border-(--line) text-(--focus) focus:ring-0"
              />
            </label>

            {/* Include Audio Specs */}
            <label className="bg-(--panel) p-2 rounded-lg border border-(--line) flex items-center justify-between cursor-pointer">
              <span className="text-[11px] text-(--ink)">Specs (24b44k)</span>
              <input
                type="checkbox"
                checked={config.includeSpecs}
                onChange={(e) => setConfig((prev) => ({ ...prev, includeSpecs: e.target.checked }))}
                className="rounded bg-(--rail) border-(--line) text-(--focus) focus:ring-0"
              />
            </label>

            {/* Auto Organize Folders */}
            <label className="bg-(--panel) p-2 rounded-lg border border-(--line) flex items-center justify-between cursor-pointer">
              <span className="text-[11px] text-(--focus) font-semibold">Dossiers Auto</span>
              <input
                type="checkbox"
                checked={config.autoOrganizeFolders}
                onChange={(e) => setConfig((prev) => ({ ...prev, autoOrganizeFolders: e.target.checked }))}
                className="rounded bg-(--rail) border-(--line) text-(--focus) focus:ring-0"
              />
            </label>
          </div>

          {/* Custom Pattern string input if preset is custom */}
          {config.preset === 'custom' && (
            <div className="bg-(--panel) p-2.5 rounded-lg border border-(--focus)/30 space-y-1.5 text-xs font-mono">
              <div className="flex justify-between items-center text-(--text-2)">
                <span>Motif personnalisable (Tokens disponibles : {'{category}'}, {'{type}'}, {'{type_code}'}, {'{name}'}, {'{key}'}, {'{bpm}'}, {'{specs}'}, {'{slot}'}, {'{genre}'})</span>
              </div>
              <input
                type="text"
                value={config.customPattern}
                onChange={(e) => setConfig((prev) => ({ ...prev, customPattern: e.target.value }))}
                className="w-full bg-(--rail) border border-(--line) rounded-lg px-3 py-1 text-xs font-mono text-(--focus) focus:outline-none focus:border-(--focus)"
              />
            </div>
          )}
        </div>

        {/* Live Diff Table */}
        <div className="flex-1 overflow-y-auto divide-y divide-(--line)">
          <div className="bg-(--panel) border-b border-(--line) text-(--text-2) text-[10px] font-mono uppercase tracking-wider grid grid-cols-12 px-4 py-2 sticky top-0 z-10">
            <div className="col-span-1">Statut</div>
            <div className="col-span-4">Nom Original</div>
            <div className="col-span-1 text-center">→</div>
            <div className="col-span-4">Nouveau Nom Standardisé</div>
            <div className="col-span-2">Dossier Cible</div>
          </div>

          {/* 73 000 lignes rendues d'un coup montaient la modale pendant de
              longues secondes : la table n'affiche que les premières — le
              compte complet et l'application des changements restent
              intacts, la recherche se fait au-dessus. */}
          {diffList.slice(0, 100).map((item) => (
            <div
              key={item.id}
              className={`grid grid-cols-12 px-4 py-2 items-center text-xs font-mono transition select-none ${
                item.changed ? 'bg-(--sel)/5 hover:bg-(--sel)/10' : 'hover:bg-(--panel)'
              }`}
            >
              <div className="col-span-1 flex items-center gap-1.5">
                {item.changed ? (
                  <span className="w-2 h-2 rounded-full bg-(--focus)" title="Modifié" />
                ) : (
                  <span className="w-2 h-2 rounded-full bg-(--line)" title="Identique" />
                )}
                <span className="text-[10px] text-(--text-2)">{item.changed ? 'DIFF' : 'OK'}</span>
              </div>

              <div className="col-span-4 truncate text-(--text-2)" title={item.oldName}>
                {item.oldName}
              </div>

              <div className="col-span-1 text-center text-(--focus)">
                <ArrowRight className="w-3.5 h-3.5 inline" />
              </div>

              <div className="col-span-4 truncate text-(--ink) font-semibold" title={item.newName}>
                {item.newName}
              </div>

              <div className="col-span-2 truncate text-[11px] text-(--focus)" title={item.newPath}>
                {item.newPath}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-(--line) bg-(--paper) flex items-center justify-between text-xs font-mono">
          <span className="text-(--text-2)">
            {samples.length} samples dans la base • <b className="text-(--ink)">{changedCount}</b> à standardiser
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-(--rail) hover:bg-(--rail) text-(--ink) transition-all"
            >
              Annuler
            </button>
            <button
              onClick={handleApplyChanges}
              className="px-4 py-1.5 rounded-lg bg-(--focus) hover:opacity-90 text-(--text-inv) font-bold flex items-center gap-1.5 transition-all shadow"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Appliquer la Convention
            </button>
          </div>
        </div>
    </Modal>
  );
};
