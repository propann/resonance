# Resonance — état et feuille de route

> **Qualification du 01/01/2027** : voir le [registre maître des anomalies](REGISTRE-ANOMALIES.md). Les affirmations historiques ci-dessous ne certifient pas la dernière version. La PR #4 n'est pas fusionnée ; les P0 de conservation/écriture et l'installation réelle restent à lever avant usage sur la bibliothèque maître.

> Dernière revue : **2026-12-31**. État détaillé et journal des sessions :
> `docs/CONTINUATION.md`. Audit complet de l'interface :
> `docs/AUDIT-2026-12-31.md`. Historique complet : `git log`.

## Ce que fait l'application

Une station de gestion de samples en Electron : on lui donne deux dossiers
(là où les sons arrivent, là où ils sont rangés), elle analyse ce qu'on lui
donne, le renomme selon la convention, le range toute seule, l'édite, et
fabrique des packs prêts pour OP-1 et EP-133. Les sons ne quittent pas la
machine.

Portes de vérification à chaque commit :
`tsc --noEmit` · `eslint .` (0 erreur) · `vitest run` (**347 tests**) · `vite build`.

## État réel

### Interface — simplifiée le 2026-12-31

- [x] Fenêtre principale conservée : arborescence + onde/métriques + table.
- [x] Une seule porte d'entrée pour la bibliothèque : le curateur (bouton
      IMPORTER, dépôt dans `00_RECEPTION`, slicer — tous passent par lui).
- [x] Fenêtres fantômes retirées (DSP Lab, Étalon LUFS, Creator), 6 900
      lignes de code mort purgées au total — détail dans
      `docs/AUDIT-2026-12-31.md`.
- [x] Pilotage honnête : l'arpégiateur et le séquenceur entraînent le rack,
      le VU montre la vraie sortie, la suppression supprime, les étiquettes
      de raccourcis correspondent aux gestionnaires réels.
- [x] Découpes sûres : `AppModals`, `AppMenuBar` data-driven,
      `sampleFilter` (service pur), `libraryManifest`, `Splitter`.

### Interface — SIGNAL LAB appliqué le 2026-12-31 (soir)

- [x] Charte DA-01 fusionnée (PR #1) : `DIRECTION-ARTISTIQUE.md`,
      `DESIGN-SYSTEM-SIGNAL-LAB.md`, `DA-POCHETTES-AZ.md`.
- [x] Tokens centralisés dans `src/index.css` (`:root`) — plus aucun hex
      dispersé dans le chrome ; typographie IBM Plex embarquée (OFL).
- [x] Coque ivoire/graphite + écran de mesure sombre ; familles de données
      DS §2.3 ; halos et dégradés décoratits supprimés ; plancher 10 px.
- [x] **0 contraste sous WCAG AA** (audit-visuel), inventaire resserré
      (15 couleurs texte, toutes à rôle) ; suite 39/39 sur l'app installée.
- [x] Fenêtres drumkit et moteurs en trois colonnes (sons / éditeur / kits
      avec pochettes et tri) — `KitBrowserColumn` partagé.
- [x] Vue stockage de la machine (pont IPC `op1:storage`, jauge + poids
      des packs) ; clavier MIDI de l'OP-1 → pads du studio kits (C1..B2).

### Bibliothèque et rangement — solide

- [x] Dossier de travail persistant, arborescence créée au démarrage.
- [x] Ingestion depuis `00_RECEPTION`, sous-dossiers compris, par lots.
- [x] Analyse : type, BPM, tonalité, LUFS, transitoires, timbre.
- [x] Nommage normalisé, manifeste journalisé, dé-duplication par hash.
- [x] **Tri par déplacement** (`librarySorter`) : range toute la bibliothèque
      sans re-décoder un octet. Vérifié sur 252 564 fichiers.
- [x] Une source n'est supprimée qu'après écriture **et** manifeste confirmés.

### Édition — fonctionnelle, mais sans filet

- [x] Onde avec zoom, spectre, zones, ligne de volume, fondus, poignées.
- [x] Découpe par transitoires, calage sur les passages à zéro.
- [x] Conversion, normalisation EBU R128, presets DSP.
- [x] Dessin de l'onde sorti du composant, en deux calques testés (`waveform/drawWaveform.ts`).
- [ ] Gestes souris encore dans `WaveformCanvas` (1 427 l). Voir les urgences.

### Atelier — refondu le 2026-09-04

- [x] Colonne unique à droite de l'onde, en arborescence : MOTEURS / EFFETS /
      PATCHES / ARPÉGIATEUR / SÉQUENCEUR. Elle remplace trois fenêtres qui se
      recouvraient.
- [x] Rack modulaire **temps réel** monté en permanence : un paramètre modifié
      s'entend au bloc suivant, sans reconstruire la chaîne.
- [x] 28 modules DSP, 10 chaînes toutes faites, banc de test des effets.
- [x] Moteurs **jouables** au clavier PC et au MIDI, un bouton pour basculer.
- [x] Arpégiateur (5 modes, 1–4 octaves) et séquenceur 16 pas, calés sur
      l'horloge audio.

### Moteurs natifs — débloqués le 2026-09-04, vérifiés dans le build le 2026-12-31

Le blocage ne venait pas d'Emscripten mais de `stmlib`, sous-module git vide.

| Moteur | Taille | Modèles | Type |
|---|---|---|---|
| Plaits | 296 ko | 16 | voix |
| Rings | 104 ko | 6 | résonateur |
| Clouds | 156 ko | 3 (sur 4) | processeur |
| Elements | 556 ko | 4 | modélisation physique |

29 modèles, aucun dans le bundle : chacun est chargé à la première ouverture
de son dossier. Ajouter un moteur : un shim C, un `case` dans
`tools/build-engine.sh`, un `bridge.js`, une ligne dans `NATIVE_ENGINES`.

**Vérifié le 2026-12-31 sur le build de production** (avant le correctif
`engineBridge`, ils ne chargeaient qu'en dev) : les 4 moteurs chargent
— Plaits 16, Rings 6, Clouds 3, Elements 4 modèles, zéro erreur console —
et un rendu réel de Plaits aboutit de bout en bout : sample sur l'onde,
`PLAITS_*.wav` écrit et classé dans `01_ONE_SHOTS/05_FX_TEXTURES`,
manifeste mis à jour, table +1. **Confirmé le 2026-12-31 dans l'app installée**
(asar) : `tools/tester-app-installee.mjs` passe — page moteurs par clic réel,
bridge Plaits `v1.0.0 · 16 modèles` depuis l'asar, clavier joué, zéro erreur.

### Hardware

- [x] Encodeur OP-1 OG (drum + sampler), 14 tests.
- [x] **Kit OP-1 en un clic** depuis un moteur : composite 12 s, 24 pads,
      marqueurs déplaçables sur l'onde, `.aif` écrit dans
      `03_HARDWARE/OP-1_DRUM_PATCHES`.
- [x] **Placement des sons mesuré** (2026-12-31) : portage de la convention du
      dépôt `Az-OP-1-firmware-` (`tools/op1drumstudy.py`,
      `tools/op1padconvention.py`). Le rangement automatique mesure chaque son
      (fréquence dominante, durée, part de bruit — FFT maison, mêmes seuils)
      et pose les six rôles sur des pads documentés : kick 1, snare 4, clap 6,
      charleston fermé 8, ouvert 10, tom 12 ; le reste coule du grave à
      l'aigu. Chaque kit embarque sa table `une ligne du séquenceur = un pad`
      (affichée dans le studio, exportable en `convention-pads.json`, dans le
      manifest du pack). **Le portage rend les 114 lignes des 19 kits réels**
      (`tools/check-convention-port.ts` contre les mesures de l'appareil).
- [x] Réenregistrement du patch après déplacement des marqueurs.
- [x] Studio OP-1 manuel : glisser-déposer sur les pads, réordonnancement,
      pitch / reverse / playmode / volume par pad.
- [x] Export EP-133 K.O. II.
- [ ] **Jamais vérifié sur la machine.** Voir les urgences.

## Urgences, par ordre

### 1. Vérifier un patch sur l'OP-1 réel

Tout l'édifice OP-1 repose sur un encodeur dont les constantes n'ont jamais
été confirmées sur l'appareil (`reverse: 19968`, `playmode: 20480`,
`drum_version: 2`). C'est le seul endroit où l'on peut avoir entièrement tort
sans le savoir : les tests vérifient qu'on écrit ce qu'on croit devoir écrire,
pas que la machine le lise. `03_HARDWARE` contient **0 fichier** — la chaîne
n'a jamais servi pour de vrai.

Coût : écrire un kit, le copier sur l'OP-1, écouter. Une heure.

### 2. Mettre `WaveformCanvas` sous test

Fait le 2027-01-01 : le dessin vit dans `waveform/drawWaveform.ts`, en deux
calques testés. Le fond (grille, spectrogramme, onde) n'est refait que si le
son ou l'affichage change ; pendant la lecture, seul le dessus bouge. Une zone
ou une tranche exportée est exactement ce qu'on a écouté (24 bits, aucun
traitement ajouté). Reste : sortir les gestes souris dans un hook, puis
`WaveformToolbar`/`WaveformVu`/`SlicePads` en composants.

### 3. Finir le ménage de l'atelier

Le chantier interface a sorti les services purs et les montages de modales ;
reste le même travail dans les gros composants, par ordre d'urgence (détails
et chiffrage dans `docs/AUDIT-2026-12-31.md` §9). Fait le 2026-12-31
(chantier atelier) : patches rack ×3, `ColumnHeader`, `makeRackSample`,
dry/wet ×9 (`rack/modules/_shared.ts`). Reste :

- **`services/curatorPipeline.ts`** (fait le 2027-01-01) : préparation et
  rangement sans interface, testés sur faux disque. Reste : une commande en
  ligne qui s'en sert, et un bouton d'annulation.
- **`Op1KitBuilder`** : onglets sortis dans `Op1KitTabs.tsx`. Reste : table des
  pads, jauge, compression.
- **`services/importedSample.ts`** : une seule fiche pour un son enregistré au
  micro ou déposé dans le studio.

### 4. Relier le kit rapide au studio OP-1

Ils s'ignorent. Le kit rapide pose 24 pads dans l'ordre avec des réglages par
défaut ; le studio sait glisser, réordonner et régler chaque pad — mais on ne
peut pas passer de l'un à l'autre. C'est la moitié manquante de « on déplace
simplement le patch pour superposer ».

### 5. Paralléliser l'ingestion

~51 fichiers/min, mono-thread dans le rendu. Des Web Workers diviseraient le
temps par 4 à 8. Reporté volontairement le 2026-09-04 : la justesse du tri
d'abord.

## Défauts connus, assumés

- **Clouds, mode « étirement temporel »** : rend du silence. Retiré de la
  liste plutôt qu'exposé muet. Deux hypothèses écartées avec mesures (voir
  `CONTINUATION.md`) ; piste restante : la taille du tampon.
- **Elements, « voix ominous » + archet** : muet, et c'est correct — cette
  synthèse n'utilise pas cet exciteur. Le modèle sonne à la frappe.
- **Programme principal 324 ko** (564 ko avant le 2027-01-01) : React est à part,
  la carte, « Ranger » et le guide de l'onde se chargent à la demande.
- **Dexed** : pas compilé. JUCE est une autre affaire que Plaits. Le contrat
  `EngineBridge` le nomme déjà, la place est prête.
- **Moteurs natifs dans l'app installée** : chargement réparé, vérifié dans le
  build de production **puis dans l'app packagée** le 2026-12-31 (réinstall
  fraîche, `tools/tester-app-installee.mjs` vert : les 4 moteurs dans
  l'asar, Plaits chargé et joué au clic réel depuis l'exe installé).
- **60 avertissements eslint**, 0 erreur : surtout des types `any` dans
  `synthRackEngine` et des dépendances de hooks.

## Roadmap produit

- **VST** : permettre aux musiciens d'utiliser leurs instruments virtuels
  (plugins VST) pour créer de nouveaux sons destinés à la OP-1. Décision du
  2026-12-31 : roadmap, pas le chantier en cours. Les moteurs natifs
  (`EngineBridge`) et le rack temps réel sont le point d'entrée naturel.
- **Agents IA** : les services (analyse, rangement, fabrication de packs)
  sont des modules purs pilotables headless — un agent IA futur a de quoi
  travailler facilement avec l'outil sans toucher à l'interface. Garder
  cette propriété : toute nouvelle logique va dans un service, pas dans un
  composant.
- **Moteur Dexed** : contrat prêt, compilation JUCE restante.

## Règle produit

Le dossier de travail est la source de vérité. Resonance lit, traite et écrit
dedans ; une source n'est supprimée qu'après écriture et manifeste confirmés.
