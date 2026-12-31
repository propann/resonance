import React, { useState } from 'react';
import { Sparkles, Zap, CheckCircle2, Layers, Volume2, Radio, Music, Cpu, ShieldCheck, Disc } from 'lucide-react';
import { Modal } from './Modal';

interface MarketBenchmarkModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MarketBenchmarkModal: React.FC<MarketBenchmarkModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'comparison' | 'ep133' | 'dsp'>('comparison');

  const competitors = [
    {
      name: 'XLN Audio XO',
      type: 'Commercial VST ($179)',
      features: ['Space map visualization', 'Pattern sequencer', 'Sample hot-swapping'],
      limitations: ['Desktop VST only (heavy install)', 'Pas d’export direct EP-133 slot-numbered', 'Pas de détection automatique complète One-Shot vs Loop'],
      ourAdvantage: 'Ingestion dossier magique, calcul LUFS intégré, export direct EP-133 K.O. II sans installation',
    },
    {
      name: 'Algonaut Atlas 2',
      type: 'Commercial Plugin ($99)',
      features: ['Drum maps IA', 'MIDI generation', 'Kit randomizer'],
      limitations: ['Spécifique aux drum hits uniquement', 'Pas de support de découpe automatique multi-sound', 'Pas de normalisation de volume multi-styles'],
      ourAdvantage: 'Gère loops, one-shots, multi-sons, égalisation intelligente de volume et formats hardware',
    },
    {
      name: 'Sononym',
      type: 'Desktop App ($99)',
      features: ['Recherche par similarité spectrale', 'Extraction de métadonnées', 'Analyse du pitch'],
      limitations: ['Interface complexe et austère', 'Pas de lecteur Web instantané', 'Processus de batch conversion lourd'],
      ourAdvantage: 'Lecteur ultra-rapide 0-latence, découpage automatique de stems, design épuré Geometric Balance',
    },
    {
      name: 'Mixed In Key 11',
      type: 'Desktop App ($58)',
      features: ['Détection de tonalité Camelot Wheel', 'Détection BPM & Energy Level', 'Cue points'],
      limitations: ['Focalisé uniquement sur les tracks DJ', 'Inadapté aux banques de samples & sound designers', 'Pas de conversion de formats d’échantillonneurs'],
      ourAdvantage: 'Algorithme Chromagram PCP adapté aux one-shots courts (808, kicks, stabs) et boucles',
    },
    {
      name: 'Soundly / Soundminer',
      type: 'Pro SFX Manager (Sub / $199+)',
      features: ['Glisser-déposer vers DAW', 'Cloud library', 'Pitch & reverse preview'],
      limitations: ['Abonnement coûteux', 'Centré sur le bruitage cinéma / TV, pas la production musicale électronique'],
      ourAdvantage: '100% gratuit dans le navigateur, optimisé pour beatmakers et sampleurs hardware',
    },
    {
      name: 'Teenage Engineering Sample Tool',
      type: 'Web Utility (Official)',
      features: ['Transfert USB vers EP-133', 'Glisser-déposer dans les slots 001-999'],
      limitations: ['Aucune analyse automatique de tempo/clé', 'Pas d’égalisation de volume', 'Pas de détection loop/one-shot'],
      ourAdvantage: 'Le compagnon parfait : pré-analyse, normalise, découpe et génère le pack de dossiers pré-numérotés prêt à glisser !',
    },
  ];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      icon={<Sparkles className="h-5 w-5" />}
      title="Étude comparative & benchmark"
      subtitle="XO, Atlas, Sononym, Mixed In Key… et ce que Resonance apporte"
      bodyClassName="flex flex-col overflow-hidden"
    >
        {/* Tab Navigation */}
        <div className="flex items-center gap-2 px-6 pt-3 border-b border-(--line) bg-(--paper)">
          <button
            onClick={() => setActiveTab('comparison')}
            className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 ${
              activeTab === 'comparison'
                ? 'border-(--focus) text-(--focus) bg-(--panel)'
                : 'border-transparent text-(--text-2) hover:text-(--ink)'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Comparatif Marché vs Resonance
          </button>
          <button
            onClick={() => setActiveTab('ep133')}
            className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 ${
              activeTab === 'ep133'
                ? 'border-(--focus) text-(--focus) bg-(--panel)'
                : 'border-transparent text-(--text-2) hover:text-(--ink)'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            Spécifications EP-133 K.O. II
          </button>
          <button
            onClick={() => setActiveTab('dsp')}
            className={`px-4 py-2.5 text-xs font-medium rounded-t-lg transition-colors flex items-center gap-2 border-b-2 ${
              activeTab === 'dsp'
                ? 'border-(--focus) text-(--focus) bg-(--panel)'
                : 'border-transparent text-(--text-2) hover:text-(--ink)'
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            Algorithmes DSP & Égaliseur LUFS
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'comparison' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-(--sel)/5 border border-(--focus)/20 text-xs text-(--ink) flex items-start gap-3">
                <Zap className="w-4 h-4 text-(--focus) shrink-0 mt-0.5" />
                <div>
                  <strong className="text-(--focus) font-semibold">Notre engagement &laquo; On Fait Mieux &raquo; :</strong>
                  <p className="text-(--text-2) mt-1 leading-relaxed">
                    Au lieu d'obliger l'utilisateur à installer 3 logiciels différents (un pour le pitch/BPM, un pour la découpe, un pour convertir vers son sampleur), Resonance Studio combine l'analyse acoustique complète, l'égalisation automatique du volume pour éviter les écarts d'intensité sonore, la distinction One-Shot / Loop et l'export direct formaté pour l'EP-133.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {competitors.map((tool, i) => (
                  <div
                    key={i}
                    className="p-4 rounded-xl bg-(--panel) border border-(--line) hover:border-(--line) transition-all flex flex-col justify-between space-y-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-(--ink) flex items-center gap-2">
                          {tool.name}
                        </h3>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-(--rail) text-(--text-2) border border-(--line)">
                          {tool.type}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1">
                        <div className="text-[11px] text-(--text-2) font-medium">Ce qu'il fait :</div>
                        <ul className="text-[11px] text-(--text-2) list-disc list-inside space-y-0.5">
                          {tool.features.map((f, idx) => (
                            <li key={idx}>{f}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="mt-2 text-[11px] text-(--error)/90 bg-(--error)/10 p-2 rounded border border-(--error)/20">
                        <span className="font-semibold">Limite :</span> {tool.limitations.join(' • ')}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-(--sel)/10 border border-(--focus)/30 text-[11px] text-(--ink)">
                      <div className="text-(--focus) font-semibold flex items-center gap-1.5 mb-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Comment Resonance Studio fait mieux :
                      </div>
                      <p className="text-(--focus) leading-snug">{tool.ourAdvantage}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'ep133' && (
            <div className="space-y-6">
              <div className="p-4 rounded-xl bg-(--panel) border border-(--line) space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-(--focus)">
                  <Disc className="w-4 h-4" /> Spécifications Hardware Teenage Engineering EP-133 K.O. II
                </div>
                <p className="text-xs text-(--text-2) leading-relaxed">
                  L'EP-133 K.O. II dispose d'une mémoire interne de 64 Mo partagée entre 999 slots d'échantillons et 9 groupes de pads. Pour tirer le maximum de dynamisme et de clarté de son convertisseur DAC :
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div className="p-3 rounded-lg bg-(--paper) border border-(--line)">
                    <div className="text-[11px] text-(--text-2)">Fréquence d'Échantillonnage</div>
                    <div className="text-sm font-bold text-(--ink) mt-0.5">44.1 kHz / 16-bit</div>
                    <div className="text-[10px] text-(--focus) mt-1">Fréquence native DAC K.O. II</div>
                  </div>
                  <div className="p-3 rounded-lg bg-(--paper) border border-(--line)">
                    <div className="text-[11px] text-(--text-2)">Format & Résolution</div>
                    <div className="text-sm font-bold text-(--ink) mt-0.5">16-bit PCM Linear WAV</div>
                    <div className="text-[10px] text-(--focus) mt-1">Option Mono (-50% RAM)</div>
                  </div>
                  <div className="p-3 rounded-lg bg-(--paper) border border-(--line)">
                    <div className="text-[11px] text-(--text-2)">Attribution des Pads</div>
                    <div className="text-sm font-bold text-(--ink) mt-0.5">Slots 001 à 999</div>
                    <div className="text-[10px] text-(--hw) mt-1">Numérotation pré-indexée</div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-(--panel) border border-(--line) space-y-3">
                <h4 className="text-xs font-semibold text-(--ink) uppercase tracking-wider">
                  Structure de Dossiers Générée pour le Sample Tool
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">01_KICKS</span> (Slots 001-099)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">02_SNARES</span> (Slots 100-199)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">03_HATS</span> (Slots 200-299)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">04_PERCS</span> (Slots 300-399)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">05_BASS_808</span> (Slots 400-499)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">06_LEADS</span> (Slots 500-599)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">07_PADS</span> (Slots 600-699)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">08_VOCALS</span> (Slots 700-799)
                  </div>
                  <div className="p-2.5 rounded bg-(--paper) border border-(--line) text-(--ink)">
                    <span className="text-(--focus) font-mono font-bold">00_LOOPS</span> (Slots 900-999)
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'dsp' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-(--panel) border border-(--line) space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-(--focus)">
                  <Volume2 className="w-4 h-4" /> Égaliseur de Volume Intelligent (Loudness Matching & Auto-Gain)
                </div>
                <p className="text-xs text-(--text-2) leading-relaxed">
                  Le plus grand défi des producteurs est la disparité de volume : un sample provient d'un vieux vinyl enregistré à -18 dB, un autre d'un pack moderne saturé à 0 dBFS avec de la distorsion.
                </p>
                <div className="p-3 rounded-lg bg-(--paper) border border-(--line) space-y-2 text-xs">
                  <div className="text-(--ink) font-semibold">Comment Resonance Studio résout ce problème :</div>
                  <ul className="list-disc list-inside text-(--text-2) space-y-1">
                    <li><strong className="text-(--ink)">Filtre K-Weighting (EBU R128) :</strong> Mesure la sonie perçue par l'oreille humaine (LUFS) et non juste le simple pic numérique.</li>
                    <li><strong className="text-(--ink)">Cible adaptative par type :</strong> -14 LUFS pour les boucles mélodiques/drum loops, -0.2 dB True-Peak pour les One-Shots de kicks et snares.</li>
                    <li><strong className="text-(--ink)">Soft-Knee Saturation Limiter :</strong> Évite toute distorsion ou écrêtage numérique lors des augmentations de gain.</li>
                    <li><strong className="text-(--ink)">Pré-écoute instantanée égalisée :</strong> Les sons sont pré-écoutés à niveau uniforme en direct dans l'application.</li>
                  </ul>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-(--panel) border border-(--line) space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-(--focus)">
                  <Music className="w-4 h-4" /> Détection de Clé Harmonique (Chromagram PCP) & Tempo / Mesures
                </div>
                <p className="text-xs text-(--text-2) leading-relaxed">
                  L'analyseur utilise le profil chromatique de Krumhansl-Schmuckler avec transformée de Fourier discrète pour déterminer la note fondamentale et le mode (Majeur / Mineur). Pour les boucles, il calcule automatiquement le nombre de mesures (1 bar, 2 bars, 4 bars, 8 bars) en fonction du tempo détecté.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center gap-1.5 border-t border-(--line) bg-(--panel) px-6 py-2.5 text-xs text-(--text-2)">
          <ShieldCheck className="h-4 w-4 text-(--focus)" /> DSP WebAudio & Wasm haute fidélité
        </div>
    </Modal>
  );
};
