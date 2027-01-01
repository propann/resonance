import React, { useState } from 'react';
import { Modal } from './Modal';
import {
  BookOpen,
  FileCode,
  FolderTree,
  Activity,
  Cpu,
  Keyboard,
  CheckCircle2,
  Copy,
  Sparkles,
  Sliders,
  Layers,
} from 'lucide-react';
import { soundConvention } from '../services/soundConvention';

interface DocumentationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenAutoCurator?: () => void;
}

type TabType = 'overview' | 'naming' | 'folders' | 'dsp' | 'hardware' | 'shortcuts';

const CONVENTION = soundConvention();
const FOLDER_LABELS: Record<string, string> = {
  kick: 'Grosse caisse', snare: 'Caisse claire', hihat: 'Charleston', clap: 'Clap', cymbal: 'Cymbale', percussion: 'Percussion, tom',
  '808': '808', bass: 'Basse', lead: 'Lead, synthé', pad: 'Nappe', vocal: 'Voix', fx: 'Effet', 'multi-sound': 'Plusieurs sons dans un fichier', other: 'Autre',
  drumLoop: 'Boucle de batterie', melodicLoop: 'Boucle mélodique', vocalLoop: 'Boucle de voix', textureLoop: 'Boucle de texture',
};

export const DocumentationModal: React.FC<DocumentationModalProps> = ({
  isOpen,
  onClose,
  onOpenAutoCurator,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(id);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const navTabs: Array<{ id: TabType; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Vue Studio & Guide', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'naming', label: 'Convention de Nommage', icon: <FileCode className="w-3.5 h-3.5" /> },
    { id: 'folders', label: 'Dossiers', icon: <FolderTree className="w-3.5 h-3.5" /> },
    { id: 'dsp', label: 'Normes DSP & LUFS', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'hardware', label: 'OP-1 & EP-133 Kits', icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'shortcuts', label: 'Raccourcis Clavier', icon: <Keyboard className="w-3.5 h-3.5" /> },
  ];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      accent='var(--focus)'
      icon={<BookOpen className="h-5 w-5" />}
      title="Documentation officielle & conventions studio"
      subtitle="Nommage, dossiers, laboratoire DSP et conventions matériel"
      bodyClassName="flex flex-col overflow-hidden"
    >
        {/* Tab Navigation */}
        <div className="bg-(--panel) border-b border-gray-800 px-4 flex items-center gap-1 overflow-x-auto py-1.5 scrollbar-none">
          {navTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded transition whitespace-nowrap ${
                  isActive
                    ? 'bg-(--focus) text-(--text-inv) font-bold shadow-sm'
                    : 'text-gray-400 hover:text-(--ink) hover:bg-gray-800/60'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-gray-200 text-sm font-sans leading-relaxed">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Hero Banner */}
              <div className="bg-(--rail) border border-(--line) p-4 rounded-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-(--focus)" />
                    <h3 className="font-pixel text-sm text-(--focus)">ENGINEERING STUDIO & RESONANCE</h3>
                  </div>
                  <p className="text-xs text-gray-300">
                    Station de travail audio numérique dédiée au tri instantané, à l'analyse spectrale DSP, au formatage
                    acoustique de précision et à la publication Git.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenAutoCurator && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenAutoCurator();
                      }}
                      className="px-3 py-1.5 bg-(--focus) text-(--text-inv) font-pixel text-[10px] font-bold rounded hover:bg-(--sel)/80 transition flex items-center gap-1.5 shadow"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      LANCER LE CURATEUR
                    </button>
                  )}
                </div>
              </div>

              {/* 5-Step Workflow */}
              <div>
                <h4 className="font-pixel text-xs text-gray-300 mb-3 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-(--bas)" />
                  FLUX DE TRAVAIL RAPIDE EN 5 ÉTAPES
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                  {[
                    {
                      step: '1',
                      title: 'Import Brut',
                      desc: 'Glisser-déposer de fichiers audio ou scan d\'un dossier complet.',
                      color: 'border-blue-500/40 text-blue-400',
                    },
                    {
                      step: '2',
                      title: 'Analyse DSP',
                      desc: 'Détection auto de la clé (f0), tempo (BPM), LUFS et transitoires.',
                      color: 'border-(--focus)/40 text-(--focus)',
                    },
                    {
                      step: '3',
                      title: 'Curateur Pro',
                      desc: 'Formatage WAV 24b48k, suppression DC offset et renommage standardisé.',
                      color: 'border-purple-500/40 text-purple-400',
                    },
                    {
                      step: '4',
                      title: 'Dossiers',
                      desc: 'Rangement immédiat sans arborescence tentaculaire.',
                      color: 'border-emerald-500/40 text-emerald-400',
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className={`bg-(--panel) border ${item.color} p-3 rounded flex flex-col justify-between`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-pixel text-xs text-(--ink)">ÉTAPE {item.step}</span>
                        <span className={`w-2 h-2 rounded-full bg-current ${item.color}`} />
                      </div>
                      <div className="font-bold text-xs text-(--ink) mb-1">{item.title}</div>
                      <p className="text-[11px] text-gray-400 leading-snug">{item.desc}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: NAMING CONVENTION */}
          {activeTab === 'naming' && (
            <div className="space-y-4 text-xs text-(--text-2)">
              <h3 className="text-sm font-bold text-(--ink)">Nommer un son</h3>
              <div className="flex items-center justify-between gap-3 rounded border border-(--control) bg-(--display-bg) p-3">
                <code className="font-mono text-sm text-(--display-text)">{CONVENTION.fileName}</code>
                <button onClick={() => handleCopy(CONVENTION.fileName, 'template')} className="flex items-center gap-1 rounded border border-(--control) bg-(--panel) px-2 py-1 text-(--ink) hover:bg-(--hover)">
                  {copiedCode === 'template' ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedCode === 'template' ? 'Copié' : 'Copier'}
                </button>
              </div>
              <ul className="list-disc space-y-1 pl-5">
                <li><b className="text-(--ink)">Type</b> en toutes lettres : Kick, Snare, Hihat, Clap, Cymbal, Percussion, 808, Bass, Lead, Pad, Vocal, Fx, Loop.</li>
                <li><b className="text-(--ink)">Note</b> : seulement pour un son accordé, si elle a été mesurée.</li>
                <li><b className="text-(--ink)">BPM</b> : seulement pour une boucle, si le tempo a été mesuré.</li>
                <li>64 caractères au plus.</li>
              </ul>
              <p>Exemples : <code>AZ_Kick_SubPunch_01.wav</code>, <code>AZ_808_DeepRumble_Cm.wav</code>, <code>AZ_Loop_AfroGroove_105.wav</code></p>
            </div>
          )}

          {/* TAB 3: FOLDERS */}
          {activeTab === 'folders' && (
            <div className="space-y-4 text-xs text-(--text-2)">
              <h3 className="text-sm font-bold text-(--ink)">Où se range chaque son</h3>
              <p>Deux grandes familles : les sons seuls et les boucles.</p>
              <table className="w-full border border-(--line) text-left">
                <thead className="bg-(--rail) text-(--ink)"><tr><th className="p-2">Type</th><th className="p-2">Dossier</th></tr></thead>
                <tbody className="divide-y divide-(--line) bg-(--panel)">
                  {Object.entries(CONVENTION.folders).map(([type, folder]) => (
                    <tr key={type}><td className="p-2 font-semibold text-(--ink)">{FOLDER_LABELS[type] ?? type}</td><td className="p-2 font-mono">{folder}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 4: DSP & LUFS */}
          {activeTab === 'dsp' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-pixel text-sm text-(--focus) mb-1">NORMES ACOUSTIQUES DSP & LOUDNESS (LUFS)</h3>
                <p className="text-xs text-gray-400 font-mono">
                  Garantie d'une qualité sonore de niveau Broadcast et protection auditive des musiciens.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
                <div className="bg-(--panel) border border-(--focus)/40 p-4 rounded space-y-2">
                  <div className="text-xs text-(--focus) font-bold">LOUDNESS INTÉGRÉ</div>
                  <div className="text-2xl font-pixel text-(--ink)">-14.0 LUFS</div>
                  <p className="text-xs text-gray-400">
                    Cible choisie par Resonance pour les boucles, -18 LUFS pour les sons seuls. Mesure selon la norme ITU-R BS.1770.
                  </p>
                </div>

                <div className="bg-(--panel) border border-purple-500/40 p-4 rounded space-y-2">
                  <div className="text-xs text-purple-400 font-bold">PLAFOND TRUE PEAK</div>
                  <div className="text-2xl font-pixel text-(--ink)">-0.5 dBFS</div>
                  <p className="text-xs text-gray-400">
                    Marge de sécurité stricte éliminant les risques de distorsion inter-échantillons (True Peak Clipping).
                  </p>
                </div>

                <div className="bg-(--panel) border border-emerald-500/40 p-4 rounded space-y-2">
                  <div className="text-xs text-emerald-400 font-bold">DC OFFSET FILTER</div>
                  <div className="text-2xl font-pixel text-(--ink)">0.00% DC</div>
                  <p className="text-xs text-gray-400">
                    Suppression intégrale du courant continu via filtre passe-haut de précision (15 Hz à 48dB/oct).
                  </p>
                </div>
              </div>

              {/* Timbral Tags Ontology */}
              <div>
                <h4 className="font-pixel text-xs text-gray-300 mb-2">ONTOLOGIE DES DESCRIPTEURS TIMBRAUX</h4>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-mono">
                  {[
                    { tag: 'punchy', rule: 'Attaque ≤ 10ms & Dynamique ≥ 7dB' },
                    { tag: 'warm', rule: 'Centroïde Spectral < 1200 Hz' },
                    { tag: 'bright', rule: 'Centroïde Spectral > 3600 Hz' },
                    { tag: 'sub-heavy', rule: 'Énergie < 80 Hz > 45%' },
                    { tag: 'crisp', rule: 'ZCR élevé & Haute énergie > 40%' },
                    { tag: 'saturated', rule: 'Dynamique < 6.5dB & RMS > -13dB' },
                    { tag: 'tight', rule: 'Déclin rapide (< 180ms)' },
                    { tag: 'sustained', rule: 'Déclin long (> 550ms) ou sustain' },
                  ].map((t) => (
                    <div key={t.tag} className="bg-(--panel) border border-gray-800 p-2.5 rounded">
                      <div className="text-(--focus) font-bold">#{t.tag}</div>
                      <div className="text-[10px] text-gray-400">{t.rule}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: HARDWARE */}
          {activeTab === 'hardware' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-pixel text-sm text-(--focus) mb-1">INTÉGRATION HARDWARE TEENAGE ENGINEERING</h3>
                <p className="text-xs text-gray-400 font-mono">
                  Spécifications d'exportation pour l'OP-1 original et l'EP-133 K.O. II. Les patchs OP-1 Field sont seulement listés et écoutés.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* OP-1 Builder */}
                <div className="bg-(--panel) border border-(--focus)/40 p-4 rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-(--sel)/20 text-(--focus) rounded font-pixel text-xs">OP-1</div>
                    <h4 className="font-pixel text-sm text-(--ink)">OP-1 DRUM PATCH BUILDER (.aif)</h4>
                  </div>
                  <ul className="text-xs text-gray-300 space-y-1.5 font-mono">
                    <li>• <b className="text-(--ink)">Format :</b> AIFF mono, 16 bits, 44,1 kHz.</li>
                    <li>• <b className="text-(--ink)">Plafond Mémoire :</b> 12.0 secondes cumulées.</li>
                    <li>• <b className="text-(--ink)">Chunk Métadonnées :</b> <code className="text-(--focus)">op-1 drum snapshot</code> JSON intégré (début et fin de chaque pad).</li>
                    <li>• <b className="text-(--ink)">Pads :</b> 24 tranches pré-assignées pour le clavier OP-1.</li>
                  </ul>
                  <div className="text-[11px] text-gray-400 bg-black/40 p-2.5 rounded border border-gray-800">
                    Déposez le fichier généré dans votre dossier <code className="text-(--focus)">drum/user/</code> en mode Disk USB.
                  </div>
                </div>

                {/* OP-1 Synth Builder */}
                <div className="bg-(--panel) border border-(--hw)/40 p-4 rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-(--hw)/20 text-(--hw) rounded font-pixel text-xs">OP-1</div>
                    <h4 className="font-pixel text-sm text-(--ink)">OP-1 SYNTH PATCH BUILDER (.aif)</h4>
                  </div>
                  <ul className="text-xs text-gray-300 space-y-1.5 font-mono">
                    <li>• <b className="text-(--ink)">Format :</b> AIFF mono, 16 bits, 44,1 kHz.</li>
                    <li>• <b className="text-(--ink)">Budget :</b> 6 secondes au plus.</li>
                    <li>• <b className="text-(--ink)">Chunk Métadonnées :</b> <code className="text-(--hw)">APPL « op-1 »</code> + JSON (note mesurée en base_freq, adsr, knobs 0..32767).</li>
                    <li>• <b className="text-(--ink)">Mesure :</b> la note du son choisi est détectée automatiquement (D3 147 Hz dans l'exemple du guide).</li>
                    <li>• <b className="text-(--ink)">Fenêtre :</b> « Pack synthèse » — trois colonnes, même esprit que le Studio Kits.</li>
                  </ul>
                  <div className="text-[11px] text-gray-400 bg-black/40 p-2.5 rounded border border-gray-800">
                    Bouton « Envoyer sur la machine » : le patch part directement dans <code className="text-(--hw)">synth/</code> en mode Disk USB.
                  </div>
                </div>

                {/* EP-133 KO II */}
                <div className="bg-(--panel) border border-amber-500/40 p-4 rounded-lg space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-amber-500/20 text-amber-400 rounded font-pixel text-xs">EP-133</div>
                    <h4 className="font-pixel text-sm text-(--ink)">EP-133 K.O. II SOUND BANK</h4>
                  </div>
                  <ul className="text-xs text-gray-300 space-y-1.5 font-mono">
                    <li>• <b className="text-(--ink)">Numérotation :</b> <code className="text-amber-400">sound_001.wav</code> à <code className="text-amber-400">sound_099.wav</code>.</li>
                    <li>• <b className="text-(--ink)">Résolution :</b> 16-bit 44.1 kHz PCM (conversion aval).</li>
                    <li>• <b className="text-(--ink)">Canaux :</b> Mono sommé pour préserver la mémoire Flash du K.O. II.</li>
                    <li>• <b className="text-(--ink)">Loudness :</b> -14.0 LUFS harmonisé.</li>
                  </ul>
                  <div className="text-[11px] text-gray-400 bg-black/40 p-2.5 rounded border border-gray-800">
                    Importation directe via le Teenage Engineering Sample Tool officiel.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: SHORTCUTS */}
          {activeTab === 'shortcuts' && (
            <div className="space-y-6">
              <div>
                <h3 className="font-pixel text-sm text-(--focus) mb-1">RACCOURCIS CLAVIER & COMMANDES EXPRESS</h3>
                <p className="text-xs text-gray-400 font-mono">
                  Gagnez du temps en pilotant Resonance au clavier comme un DAW professionnel.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
                {[
                  { key: 'Espace', action: 'Lecture / Pause du sample actif' },
                  { key: '↑ / ↓', action: 'Naviguer dans la liste des sons' },
                  { key: 'Ctrl + O', action: 'Importer des fichiers audio' },
                  { key: 'Ctrl + Shift + O', action: 'Importer un dossier complet récursivement' },
                  { key: 'Ctrl + K', action: 'Ouvrir le Studio Auto-Curateur & Rangement DSP' },
                  { key: 'Ctrl + S', action: 'Ouvrir le Découpeur de Transitoires (Slicer)' },
                  { key: '1 à 8', action: 'Déclencher les tranches dans le Slicer' },
                  { key: '+ / -', action: 'Transposer le pitch (-12 à +12 demi-tons)' },
                  { key: 'F', action: 'Ajouter / Retirer des favoris' },
                  { key: 'Suppr', action: 'Supprimer le sample de la bibliothèque' },
                  { key: 'Échap', action: 'Fermer la boîte de dialogue active' },
                ].map((s) => (
                  <div
                    key={s.key}
                    className="flex items-center justify-between bg-(--panel) border border-gray-800 px-3.5 py-2.5 rounded hover:border-gray-700 transition"
                  >
                    <span className="text-gray-300">{s.action}</span>
                    <kbd className="px-2 py-1 bg-black/60 border border-(--focus)/30 text-(--focus) rounded font-pixel text-[10px]">
                      {s.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-(--panel) border-t border-gray-800 px-5 py-3 flex items-center justify-between text-xs text-gray-400 font-mono">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-(--focus) animate-pulse" />
            <span>Resonance Audio Engine • Engineering Studio</span>
          </div>
          <button
            onClick={onClose}
            className="rounded border border-(--control) bg-(--panel) px-4 py-1.5 text-xs font-semibold text-(--ink) hover:bg-(--hover)"
          >
            FERMER
          </button>
        </div>
    </Modal>
  );
};
