/** Les trois onglets secondaires du studio batterie (D03) : lots, packs, guide. */
import React from 'react';
import { Activity, Download, FileCode2, HardDrive, ImagePlus, Layers, Play, RefreshCw, Send, Square } from 'lucide-react';
import type { SliceRegion } from '../types/sample';
import { MiniWaveform } from './MiniWaveform';

export const KitBatchTab: React.FC<{
  sampleCount: number;
  exporting: boolean;
  progress: number;
  onExport: () => void;
}> = ({ sampleCount, exporting, progress, onExport }) => (
    <div className="flex-1 overflow-y-auto p-6 space-y-6">
      <div className="bg-(--paper) p-6 rounded-2xl border border-(--line) space-y-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-(--hw)/15 rounded-xl border border-(--hw)/30 text-(--hw)">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-(--ink)">Générateur Automatique de Banques OP-1 (Multi-Kits)</h3>
            <p className="text-xs text-(--text-2) font-mono">
              Transforme automatiquement l'intégralité de vos {sampleCount} samples en kits OP-1 prêts à l'emploi.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-(--line)">
          <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
            <span className="text-xs font-mono text-(--text-2) block">Samples Détectés :</span>
            <span className="text-2xl font-bold font-mono text-(--ink) mt-1 block">
              {sampleCount}
            </span>
          </div>

          <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
            <span className="text-xs font-mono text-(--text-2) block">Kits OP-1 Générés (24 pads/kit) :</span>
            <span className="text-2xl font-bold font-mono text-(--focus) mt-1 block">
              {Math.max(1, Math.ceil(sampleCount / 24))} Kits
            </span>
          </div>

          <div className="bg-(--panel) p-4 rounded-xl border border-(--line)">
            <span className="text-xs font-mono text-(--text-2) block">Format de Sortie :</span>
            <span className="text-xs font-mono text-emerald-400 mt-2 block">
              AIFF 16-bit 44.1kHz + APPL Chunk
            </span>
          </div>
        </div>

        {exporting && (
          <div className="space-y-2 py-4">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-(--text-2)">Progression de l'export :</span>
              <span className="text-(--focus)">{progress}%</span>
            </div>
            <div className="w-full bg-(--panel) h-2 rounded-full overflow-hidden border border-(--line)">
              <div
                className="bg-gradient-to-r from-(--hw) to-(--focus) h-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        <div className="pt-4 flex justify-end">
          <button
            disabled={exporting || sampleCount === 0}
            onClick={onExport}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-(--hw) to-(--hw) hover:from-(--hw) hover:to-(--hw) text-(--text-inv) font-mono font-bold text-sm flex items-center gap-2 shadow-lg transition-all disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Génération en cours...' : 'Générer & Télécharger le Pack OP-1 (.ZIP)'}
          </button>
        </div>
      </div>
    </div>
);

export const KitPacksTab: React.FC<{
  packFiles: string[];
  coverUrls: Record<string, string>;
  /** Ce que contient chaque pack, en une phrase. */
  contents: Record<string, string>;
  previewWave: { name: string; buffer: AudioBuffer; slices: SliceRegion[] } | null;
  previewingPack: string | null;
  sendingPack: string | null;
  connected: boolean;
  machineRoot: string | null;
  machinePacks: number;
  onReload: () => void;
  onCover: (rel: string) => void;
  onPreview: (rel: string) => void;
  onSend: (rel: string) => void;
}> = ({ packFiles, coverUrls, contents, previewWave, previewingPack, sendingPack, connected, machineRoot, machinePacks, onReload, onCover, onPreview, onSend }) => (
    <div className="flex-1 overflow-y-auto p-6 space-y-4">
      <div className="bg-(--paper) p-4 rounded-2xl border border-(--line) space-y-2">
        <h3 className="text-sm font-bold text-(--ink) flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-(--focus)" />
          Packs de données — fichiers .pack.json, pas du son
        </h3>
        <p className="text-xs text-(--text-2) font-mono">
          Un pack ne référence que des sons de la bibliothèque (quelques ko). Le .aif est fabriqué
          au moment de l&apos;envoi sur l&apos;OP-1, puis copié dans <code className="text-(--focus)">drum/user</code> avec sa
          table de convention dans <code className="text-(--focus)">conventions/</code>.
        </p>
        <div className="flex items-center gap-2 pt-1">
          <span className={`text-[10px] font-mono ${connected ? 'text-(--focus)' : 'text-(--text-2)'}`}>
            {connected ? `OP-1 connectée : ${machineRoot} (${machinePacks} pack(s) dans drum/user)` : 'OP-1 non détectée — SHIFT+COM → DISK sur la machine'}
          </span>
          <button
            onClick={() => onReload()}
            className="ml-auto px-2 py-1 rounded bg-(--rail) hover:bg-(--rail) border border-(--line) text-[10px] font-mono text-(--text-2) hover:text-(--ink)"
            title="Recharger la liste des packs"
          >
            <RefreshCw className="w-3 h-3 inline mr-1" />Recharger
          </button>
        </div>
      </div>

      {previewWave && (
        <div className="bg-(--paper) p-4 rounded-2xl border border-(--focus)/30 space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-(--focus) flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              Onde du pack « {previewWave.name} » — exactement ce qui sera envoyé (.aif, 12 s)
            </span>
            <span className="text-(--text-2)">{previewWave.buffer.duration.toFixed(2)} s / 12.00 s</span>
          </div>
          <div className="rounded-lg overflow-hidden border border-(--line)">
            <MiniWaveform
              audioBuffer={previewWave.buffer}
              sampleId={`preview-${previewWave.name}`}
              width={920}
              height={56}
              slices={previewWave.slices}
              color='var(--focus)'
            />
          </div>
        </div>
      )}

      {packFiles.length === 0 ? (
        <div className="text-xs font-mono text-(--text-2) bg-(--paper) border border-(--line) rounded-2xl p-6">
          Aucun pack de données. Assemblez un kit dans l&apos;onglet Éditeur, puis « Bibliothèque » dans le pied de page.
        </div>
      ) : (
        <div className="grid gap-2">
          {packFiles.map((rel) => {
            const name = rel.split('/').pop()!.replace(/\.pack\.json$/, '');
            return (
              <div key={rel} className="flex items-center gap-3 bg-(--paper) border border-(--line) rounded-xl px-4 py-3">
                <FileCode2 className="w-4 h-4 text-(--focus) shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-mono text-(--ink) truncate">{name}</div>
                  <div className="text-xs text-(--text-2)" title={rel}>{contents[rel] ?? rel}</div>
                </div>
                {coverUrls[rel] && (
                  <img src={coverUrls[rel]} alt={`pochette ${name}`} className="w-9 h-9 rounded-lg object-cover border border-(--line) shrink-0" />
                )}
                <button
                  disabled={sendingPack !== null || previewingPack !== null}
                  onClick={() => onCover(rel)}
                  className="shrink-0 p-1.5 rounded-lg bg-(--rail) hover:bg-(--rail) text-(--text-2) hover:text-(--focus) border border-(--line) transition-all"
                  title={coverUrls[rel] ? 'Changer la pochette du kit (format vendeur, covers/)' : 'Ajouter une pochette au kit (format vendeur, covers/)'}
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
                <button
                  disabled={sendingPack !== null || previewingPack !== null}
                  onClick={() => onPreview(rel)}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-(--sel)/10 hover:bg-(--sel)/25 text-(--focus) border border-(--focus)/30 font-mono font-bold text-[10px] flex items-center gap-1.5 transition-all disabled:opacity-50"
                  title="Matérialiser ce pack en mémoire et l'écouter ici, avant l'envoi (même son que le .aif)"
                >
                  {previewingPack === rel ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
                  {previewingPack === rel ? 'Stop' : 'Écouter'}
                </button>
                <button
                  disabled={sendingPack !== null || !connected}
                  onClick={() => onSend(rel)}
                  className="ml-auto shrink-0 px-3 py-1.5 rounded-lg bg-(--focus)/20 hover:bg-(--focus)/40 text-(--success) border border-(--focus)/40 font-mono font-bold text-[10px] flex items-center gap-1.5 transition-all disabled:opacity-50"
                  title={connected ? "Matérialiser ce pack (.aif) et l'envoyer sur la machine OP-1" : 'OP-1 non détectée'}
                >
                  <Send className="w-3 h-3" />
                  {sendingPack === rel ? 'Envoi…' : 'Envoyer sur la machine'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
);

export const KitHelpTab: React.FC = () => (
    <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm text-(--text-2)">
      <div className="bg-(--paper) p-6 rounded-2xl border border-(--line) space-y-4">
        <h3 className="text-base font-bold text-(--ink)">Fabriquer ou modifier un kit</h3>
        <ul className="space-y-2 text-xs text-(--ink) list-disc list-inside">
          <li><strong>Écouter un son :</strong> cliquez dessus dans la liste. Le kit ne change pas.</li>
          <li><strong>Placer un son :</strong> glissez-le sur une touche, ou utilisez son bouton + pour la touche sélectionnée.</li>
          <li><strong>Échanger deux touches :</strong> glissez l&apos;une sur l&apos;autre.</li>
          <li><strong>Modifier un kit :</strong> cliquez sur son crayon, à droite. Un son introuvable laisse une touche vide.</li>
          <li><strong>Enregistrer :</strong> bouton « Bibliothèque ». Un kit incomplet est gardé en brouillon ; l&apos;ancienne version va dans « anciens ».</li>
        </ul>
      </div>
      <div className="bg-(--paper) p-6 rounded-2xl border border-(--line) space-y-4">
        <h3 className="text-base font-bold text-(--ink) flex items-center gap-2">
          <HardDrive className="w-5 h-5 text-(--focus)" />
          Comment transférer vos patchs sur le Teenage Engineering OP-1 ?
        </h3>

        <ol className="space-y-3 font-mono text-xs text-(--ink) list-decimal list-inside">
          <li>
            Allumez votre <strong>OP-1</strong> et connectez-le à votre ordinateur avec le câble USB.
          </li>
          <li>
            Sur l'OP-1, appuyez sur <kbd className="px-2 py-0.5 bg-(--rail) rounded">Shift + COM</kbd>, puis appuyez sur la touche <kbd className="px-2 py-0.5 bg-(--rail) rounded">3</kbd> pour passer en <strong>Disk Mode</strong>.
          </li>
          <li>
            Le disque de stockage <strong>OP-1</strong> apparaît sur votre ordinateur.
          </li>
          <li>
            Ouvrez le dossier <code className="text-(--focus)">/drum/user/</code> et déposez simplement vos fichiers <code className="text-(--focus)">.aif</code> créés ici.
          </li>
          <li>
            Éjectez le disque OP-1 en toute sécurité, puis appuyez sur la touche <kbd className="px-2 py-0.5 bg-(--rail) rounded">DRUM</kbd> de la machine.
          </li>
          <li>
            Sélectionnez votre kit dans le sous-dossier <em>user</em> : toutes les 24 touches sont instantanément calées et balisées sans découpe manuelle nécessaire !
          </li>
        </ol>
      </div>
    </div>
);
