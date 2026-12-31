import React from 'react';
import { Activity, Waves, Layers, BarChart2, Radio, Info, Sliders, Play } from 'lucide-react';
import { Modal } from './Modal';

interface AudioVisualizationGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AudioVisualizationGuideModal: React.FC<AudioVisualizationGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="md"
      icon={<Info className="h-5 w-5" />}
      title="Signal Lab"
      subtitle="Le laboratoire du signal : visualisations, modes de lecture, réglages et raccourcis de l'onde"
    >
        {/* Content Guide Cards */}
        <div className="space-y-3 text-xs">
          {/* 1. Forme d'onde HD */}
          <div className="p-3 bg-[#07070B] border border-[#00F0FF]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#00F0FF] font-pixel font-bold">
              <Waves className="w-4 h-4" />
              <span>1. FORME D'ONDE HD (WAVEFORM AMPLITUDE)</span>
            </div>
            <p className="text-[#C0C0D0] leading-relaxed text-[11px]">
              La forme d'onde classique représente les vibrations d'air et la <strong>pression acoustique au cours du temps</strong>.
              La hauteur verticale indique l'<strong>amplitude (volume)</strong>. Le cœur dense interne montre l'énergie moyenne (RMS / punch perçu), tandis que les pointes extérieures révèlent les <strong>transitoires</strong> (l'attaque d'une frappe de batterie ou d'un médiator).
            </p>
          </div>

          {/* 2. Spectrogramme FFT */}
          <div className="p-3 bg-[#07070B] border border-[#A855F7]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#A855F7] font-pixel font-bold">
              <Activity className="w-4 h-4" />
              <span>2. SPECTROGRAMME 2D (CASCADE FRÉQUENTIELLE FFT)</span>
            </div>
            <p className="text-[#C0C0D0] leading-relaxed text-[11px]">
              C'est la « radiographie » du son ! Alors que la forme d'onde ne montre que le volume global, le spectrogramme découpe le son en <strong>fréquences (de 20 Hz en bas à 20 000 Hz en haut)</strong>.
            </p>
            <div className="flex items-center gap-2 text-[10px] font-mono pt-1 text-[#8A8A9C]">
              <span className="text-[#3B82F6] font-bold">■ Bleu/Violet : Graves</span>
              <span className="text-[#10B981] font-bold">■ Vert/Cyan : Médiums</span>
              <span className="text-[#FFE600] font-bold">■ Jaune/Rouge : Aigus & Énergie max</span>
            </div>
          </div>

          {/* 3. Multi-Bandes Couleurs */}
          <div className="p-3 bg-[#07070B] border border-[#FFE600]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#FFE600] font-pixel font-bold">
              <Layers className="w-4 h-4" />
              <span>3. COLORATION MULTI-BANDES (SPECTRAL WAVEFORM)</span>
            </div>
            <p className="text-[#C0C0D0] leading-relaxed text-[11px]">
              Technologie utilisée par les logiciels DJ et de mixage pro (iZotope, Serato, Rekordbox).
              L'onde elle-même est teintée selon le timbre dominant à chaque milliseconde :
            </p>
            <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] font-mono">
              <div className="p-1 bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#EF4444]">
                <strong>🔴 ROUGE :</strong> Sub & Basses (&lt; 250 Hz, 808, kicks)
              </div>
              <div className="p-1 bg-[#06B6D4]/15 border border-[#06B6D4]/40 text-[#06B6D4]">
                <strong>🟢 CYAN :</strong> Médiums (corps de caisse claire, voix, synthé)
              </div>
              <div className="p-1 bg-[#FBBF24]/15 border border-[#FBBF24]/40 text-[#FBBF24]">
                <strong>🟡 JAUNE :</strong> Aigus & Air (&gt; 4 kHz, charlestons, clics)
              </div>
            </div>
          </div>

          {/* 4. Pitch Tracker F0 */}
          <div className="p-3 bg-[#07070B] border border-[#10B981]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#10B981] font-pixel font-bold">
              <Radio className="w-4 h-4" />
              <span>4. PITCH TRACKER (LIGNE DE HAUTEUR F0)</span>
            </div>
            <p className="text-[#C0C0D0] leading-relaxed text-[11px]">
              Trace la trajectoire de la <strong>note musicale fondamentale</strong> en temps réel.
              Idéal pour observer la chute de fréquence d'un kick (qui glisse de 180 Hz à 45 Hz en 50ms) ou la note tenue d'une basse 808.
            </p>
          </div>

          {/* 5. VU-Mètre Stéréo & Goniomètre */}
          <div className="p-3 bg-[#07070B] border border-[#EC4899]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#EC4899] font-pixel font-bold">
              <BarChart2 className="w-4 h-4" />
              <span>5. VU-MÈTRES STÉRÉO & CORRÉLATEUR DE PHASE</span>
            </div>
            <p className="text-[#C0C0D0] leading-relaxed text-[11px]">
              Mesure les niveaux de sortie <strong>Peak (crête)</strong> et <strong>RMS (puissance continue)</strong> sur les canaux Gauche (L) et Droite (R).
              Le corrélomètre de phase vérifie la compatibilité mono (+1 = mono parfait, 0 = stéréo large équilibrée, -1 = problème d'annulation de phase).
            </p>
          </div>

          {/* 6. Modes d'affichage */}
          <div className="p-3 bg-[#07070B] border border-[#00F0FF]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#00F0FF] font-pixel font-bold">
              <Sliders className="w-4 h-4" />
              <span>6. MODES D'AFFICHAGE (BOUTON AFFICHAGE)</span>
            </div>
            <ul className="text-[#C0C0D0] text-[11px] space-y-1 list-none">
              <li><strong className="text-[#00F0FF]">✨ Onde HD Lisse</strong> : lecture simple, la forme d'onde seule, claire et nette.</li>
              <li><strong className="text-[#FFE600]">🌈 Multi-Bandes DJ</strong> : l'onde teintée par le timbre (graves/médiums/aigus), comme Serato ou Rekordbox.</li>
              <li><strong className="text-[#A855F7]">🌌 Onde + Spectrogramme</strong> : radiographie des fréquences, idéale pour identifier la zone d'énergie d'un son.</li>
              <li><strong className="text-[#10B981]">🔬 Laboratoire Complet</strong> : tout à la fois — onde, spectrogramme, 3 bandes et trajectoire de pitch.</li>
            </ul>
            <p className="text-[#8A8A9C] text-[10px] pt-1">
              Chaque couche s'allume ou s'éteint à la carte (ONDE, SPECTRO, 3-BANDES, PITCH, VU-MÈTRE) et cinq palettes
              (Cyber Neon, Amber Sunset, Matrix Emerald, Magma Fire, Arctic Ice) changent toute l'esthétique.
            </p>
          </div>

          {/* 7. Contrôles de lecture */}
          <div className="p-3 bg-[#07070B] border border-[#FFE600]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#FFE600] font-pixel font-bold">
              <Play className="w-4 h-4" />
              <span>7. CONTRÔLES DE LECTURE</span>
            </div>
            <ul className="text-[#C0C0D0] text-[11px] space-y-1 list-none">
              <li><strong className="text-[#00F0FF]">PLAY</strong> (ou barre d'espace) : lecture / pause du sample sélectionné.</li>
              <li><strong className="text-[#00F0FF]">LOOP</strong> : répète en boucle la zone affichée · <strong className="text-[#00F0FF]">REV</strong> : lit à l'envers.</li>
              <li><strong className="text-[#00F0FF]">SNAP</strong> : aimante les découpes aux passages à zéro — coupe sans clic parasite.</li>
              <li><strong className="text-[#00F0FF]">VOLUME</strong> : dessine une règle de volume directement sur l'onde (points déplaçables).</li>
              <li><strong className="text-[#00F0FF]">FD IN / FD OUT</strong> : fondu d'ouverture et de fermeture d'une zone (millisecondes).</li>
            </ul>
          </div>

          {/* 8. Raccourcis de l'onde */}
          <div className="p-3 bg-[#07070B] border border-[#10B981]/30 space-y-1">
            <div className="flex items-center gap-2 text-[#10B981] font-pixel font-bold">
              <Info className="w-4 h-4" />
              <span>8. RACCOURCIS DE L'ONDE</span>
            </div>
            <ul className="text-[#C0C0D0] text-[11px] space-y-1 list-none">
              <li><strong className="text-[#00F0FF]">ALT-GLISSER</strong> : sélectionner une zone (écoute, copie en nouveau sample)</li>
              <li><strong className="text-[#00F0FF]">DOUBLE-CLIC</strong> : découper au point cliqué</li>
              <li><strong className="text-[#00F0FF]">CARRÉS DU HAUT</strong> : déplacer la tête de lecture et les bornes de zone</li>
              <li><strong className="text-[#00F0FF]">VOLUME (bouton)</strong> : clic sur la ligne = point, glisser = règle, Suppr = effacer</li>
              <li><strong className="text-[#00F0FF]">CTRL+MOLETTE</strong> : zoom · <strong className="text-[#00F0FF]">MAJ+MOLETTE</strong> : défiler</li>
            </ul>
          </div>
        </div>

        <p className="mt-4 border-t border-[#1E1E2C] pt-3 text-[10px] text-[#8A8A9C]">
          Astuce : les modes et couches se règlent derrière le bouton AFFICHAGE, à droite de l'onde.
        </p>
    </Modal>
  );
};

