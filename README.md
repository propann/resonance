<p align="center">
  <img src="assets/banniere.svg" alt="Resonance — ranger, mesurer et préparer ses sons pour OP-1 et EP-133" width="100%">
</p>

# 🎛️ Resonance — ranger, mesurer et préparer ses sons

Quand on fait de la musique avec des samples, on finit vite avec des milliers de fichiers aux noms illisibles, à des volumes tous différents. Resonance est l'outil que je me suis fait pour y mettre de l'ordre : on lui donne **deux dossiers** — là où les sons arrivent, là où ils sont rangés — et il se débrouille. Il **analyse chaque son** (note, tempo, volume perçu), **le renomme selon une convention**, **le range tout seul**, et fabrique des **packs prêts à charger** dans mes machines OP-1 et EP-133.

C'est une application de bureau (Electron) qui marche sous Windows, macOS et Linux. Les sons ne quittent jamais la machine : tout se passe en local, aucune synchronisation en ligne.

### 🧰 Ce que j'y ai pratiqué

| | |
|---|---|
| 🗂️ **Organiser des données en masse** | Une convention de nommage unique ([CONVENTION.md](CONVENTION.md)) et une arborescence de dossiers fixe, appliquées automatiquement |
| 🖥️ **Scripter pour trois systèmes** | Un lanceur par système (`.cmd` et `.ps1` pour Windows, `.sh` pour Linux et macOS) qui vérifie les prérequis, installe ce qui manque et démarre l'application |
| 🔐 **Sécurité des fichiers** | L'application refuse tout chemin en dehors du dossier de travail choisi ; un auto-test le vérifie (`npm run test:desktop`) |
| 📏 **Mesurer** | Volume perçu selon la norme **EBU R128** (-14 LUFS), crêtes, détection des défauts (courant continu, saturation) |
| ✅ **Tester** | Tests automatiques (Vitest, 338 tests) et audits du code ([2026-09](docs/AUDIT-2026-09.md), [2026-12](docs/AUDIT-2026-12-31.md)) suivis d'une [feuille de route](docs/ROADMAP.md) |

<div align="center">

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19.0-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.2-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-4.1-38B2AC?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Web Audio API](https://img.shields.io/badge/Web%20Audio-Hardware%20DSP-FF7A00)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
[![EBU R128](https://img.shields.io/badge/Loudness-EBU%20R128%20(-14%20LUFS)-00F0FF)](https://tech.ebu.ch/loudness)

**La station de curation, d'analyse acoustique DSP et de fabrication de kits hardware pour sound designers & beatmakers exigeants.**

[📖 Guide Utilisateur (DOCS.md)](./DOCS.md) • [🏷️ Convention de Nommage (CONVENTION.md)](./CONVENTION.md)

[🔎 Audit du code (31/12/2026)](./docs/AUDIT-2026-12-31.md) • [🗺️ Feuille de route](./docs/ROADMAP.md)

</div>

---

## 📸 Aperçu de l'Interface Studio

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ 🎛️ RESONANCE STUDIO   │  Fichier  Édition  Audio/DSP  Hardware  Vue  Aide  │  [● RECORD LIVE]│
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 [Rechercher sample, note, bpm...] │ [✨ Importer]  [🪄 Ranger]  [🥁 Pack batterie]       │
├──────────────────────────┬──────────────────────────────────────────────────────────────────┤
│ 📂 ARBORESCENCE STUDIO   │ 📊 SAMPLE MASTER : AZ_KCK_PunchyHard_F#m_140BPM_01.wav           │
│ ├─ 00_RECEPTION          │ ┌──────────────────────────────────────────────────────────────┐ │
│ ├─ 01_ONE_SHOTS          │ │  /\_/\    /\  /\_/\    /\  /\_/\    /\  /\_/\                │ │
│ │  ├─ 01_DRUMS           │ │ /    \  /  \/    \  /  \/    \  /  \/    \   [ 00:00.428s ]  │ │
│ │  └─ 02_BASS_808 …      │ └──────────────────────────────────────────────────────────────┘ │
│ ├─ 02_LOOPS              │ ▶ [PLAY/SPACE]  [PITCH: -12..+12]  [GAIN]  [LOOP: OFF]            │
│ └─ 03_HARDWARE          ├──────────────────────────────────────────────────────────────────┤
├──────────────────────────┤ 🔬 MÉTRIQUES DSP EN DIRECT                                       │
│ 🏷️ TAGS RAPIDES          │ │ • Clé : F#min (f0: 92.5 Hz)    • Loudness : -13.8 LUFS (OK)    │
│ [punchy] [warm] [bright] │ │ • Peak : -0.2 dBFS             • Centroïde : 1150 Hz (Warm)    │
│ [sub-heavy] [tight]      │ │ • BPM : 140                    • DC Offset : 0.00% (Clean)     │
└──────────────────────────┴──────────────────────────────────────────────────────────────────┘
```

L'interface suit la direction artistique **SIGNAL LAB** (charte dans
[`docs/DIRECTION-ARTISTIQUE.md`](docs/DIRECTION-ARTISTIQUE.md)) : coque
ivoire/graphite claire, écran de mesure sombre pour l'onde, accents à rôle
fixe — bleu sélection, vert réussi, orange machine. Typographie IBM Plex
embarquée, contrastes vérifiés WCAG AA.

---

## ⚡ Fonctionnalités Majeures

### 1. 🪄 Curateur automatique — une seule porte d'entrée
- **Deux dossiers, rien à faire :** les sons arrivent dans `00_RECEPTION` (ou via le bouton IMPORTER / glisser-déposer), le curateur les analyse, les renomme et les range dans l'arborescence de la bibliothèque. Plus de boutons intermédiaires : une seule porte d'entrée.
- **Analyse Spectrale & Tonalité :** algorithmes d'autocorrélation et de centroïde spectral pour identifier automatiquement la note fondamentale ($f_0$), la gamme (Majeur/Mineur), le tempo en BPM et les tranches de transitoires.
- **Enrichissement de Tags Timbraux :** génération de métadonnées sémantiques précises (`punchy`, `warm`, `bright`, `sub-heavy`, `crisp`, `saturated`, `tight`, `sustained`).
- **Formatage Audio Conforme :** conversion et encodage automatique en **WAV 24-bit 48kHz** (Master Studio) ou **16-bit** (Hardware).

### 2. 🔬 Mesure acoustique DSP
- **Mesure de Loudness EBU R128 :** calcul intégré LUFS, True Peak (dBFS), RMS et Facteur de Crête (Crest Factor).
- **Diagnostic de Santé Audio :** détection automatique du DC Offset (courant continu), risque d'écrêtage (clipping) et rumble sub-harmonique (< 20 Hz).
- **Lecteur rapide :** lecture instantanée au clavier depuis la liste, forme d'onde interactive, pitch, gain, boucle, VU — pour trier une bibliothèque à l'oreille sans quitter la fenêtre.

### 3. ✂️ Découpeur de Transitoires & Slicer Intelligent
- **Détection Automatique de Transitoires :** Analyse d'énergie spectrale avec sensibilité réglable.
- **Snap au Passage à Zéro (Zero-Crossing) :** Élimination des clics et artéfacts audio lors du découpage.
- **Audition au Clavier :** Déclenchement instantané des tranches via les touches numériques 1 à 8.
- **Export :** tranches renommées et rangées dans la bibliothèque, ou conversion directe en kit de 24 pads OP-1.

### 4. 🥁 Fabrication de packs OP-1 & EP-133
- **OP-1 Drum Kit Builder :**
  - Assemblage de 24 pads avec jauge budgétaire de 12.0 secondes maximum (limite mémoire hardware OP-1 OG).
  - Mesure de la taille de chaque pad, option **mono (économie de place)**, réglages de compression avant création.
  - Génération conforme du conteneur **AIFF** intégrant le chunk JSON propriétaire `op-1 drum snapshot` (positions `0..4095`, pitch, playmode, revers, etc.).
  - Compatible **OP-1 OG** et **OP-1 Field**, envoi du pack vers la machine connectée.
  - **Trois colonnes** : sons à gauche (recherche, lecture rapide, glisser-déposer), l'éditeur 24 pads au centre, les kits de sons à droite (pochette, tri A→Z, écoute) — même esprit que la fenêtre moteurs.
  - **Vue stockage de la machine** : jauge utilisés/libres et poids des packs dans `drum/user` dès que l'OP-1 est montée en mode disque.
  - **Clavier MIDI de la machine** : branchée en USB, l'OP-1 joue les 24 pads (première touche, un fa → pad 01), les moteurs et le rack.
- **EP-133 K.O. II Exporter :**
  - Numérotation séquentielle standardisée `sound_001.wav` à `sound_099.wav`.
  - Format 44.1 kHz / 16-bit ou 24-bit optimisé pour le transfert via le TE Sample Tool.

### 5. 🏷️ Convention de Nommage Pro Standardisée
- Gabarit officiel : `AZ_[TYPE]_[NomDescriptif]_[Key]_[BPM]_[Index].wav`
- Voir le guide complet des codes et des règles : [CONVENTION.md](./CONVENTION.md)

### 6. 🔊 Outils & moteurs sonores
- **Page moteurs** : chaque instrument natif (Plaits, Rings, Clouds, Elements) a son panneau façon plugin — colonne de sons à gauche (recherche, écoute, entrée des moteurs de transformation), panneau et clavier au centre, kits de sons à droite.
- **Rack de modules** (filtres, compresseur, etc.) avec patches sauvegardables, jouables depuis le clavier ou pilotés par l'arpégiateur/séquenceur.
- **Enregistreur** : capture micro et sauvegarde directe dans la bibliothèque via le chemin de rendu standard.
- **Atelier** : préparation des sons (normalisation, gain, réduction) avant rangement ou fabrication de kit.

---

## 📂 Arborescence du Dossier de Travail

Le dossier de travail contient tout : la réception, la bibliothèque rangée et les packs hardware. Le curateur crée et maintient cette structure :

```
dossier-de-travail/
├── 00_RECEPTION/               # Les sons arrivent ici — le curateur les trie et les range
├── 01_ONE_SHOTS/
│   ├── 01_DRUMS/               # 01_KICKS, 02_SNARES, 03_HATS, 04_CLAPS, 05_CYMBALS, 06_PERCS
│   ├── 02_BASS_808/            # Basses analogiques, 808 subs accordés
│   ├── 03_MELODIC/             # Synthés, Leads, Pads, Chords, Plucks
│   ├── 04_VOCALS/              # Vocal chops, Hooks, One-shots de voix
│   ├── 05_FX_TEXTURES/        # Risers, Impacts, Textures ambiantes, Foley
│   └── 06_KITS_MULTI/         # Kits multi-sons
├── 02_LOOPS/                   # 01_DRUM_LOOPS, 02_MELODIC_LOOPS, 03_VOCAL_LOOPS, 04_TEXTURES
├── 03_HARDWARE/
│   └── OP-1_DRUM_PATCHES/     # Kits OP-1 générés (.aif avec métadonnées 24 pads)
└── _MANIFEST/                  # manifest.json — métadonnées audio (BPM, Key, LUFS, Tags)
```

---

## 🚀 Démarrage & Installation

### Pré-requis
- **Node.js** >= 18.0.0
- **npm**

### Installation des dépendances
```bash
npm install
```

### Lancement en mode Développement (Port 3000)
```bash
npm run dev
```
L'application démarre sur `http://localhost:3000`.

### Compilation de Production
```bash
npm run build
```
Les fichiers statiques optimisés sont générés dans le dossier `dist/`.

### Shell desktop (Windows / macOS / Linux)
Après installation complète des scripts Electron :
```bash
npm run build
npm run desktop:start
```
En développement, lancer Vite puis `npm run desktop:dev`. Le shell garde le traitement audio côté application et prépare le point d'entrée des moteurs natifs.

### Validation TypeScript & Linting
```bash
npm run lint
npm run typecheck
npm test
```

---

## ⌨️ Raccourcis Clavier Principaux

| Raccourci | Action |
| :--- | :--- |
| <kbd>Espace</kbd> | Lecture / Pause du sample actif |
| <kbd>↑</kbd> / <kbd>↓</kbd> ou <kbd>J</kbd> / <kbd>K</kbd> | Naviguer et pré-écouter dans la liste |
| <kbd>L</kbd> | Lecture en boucle (Loop) |
| <kbd>Ctrl</kbd> + <kbd>N</kbd> | Renommage en masse |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | Reconnecter le dossier de travail |
| <kbd>F1</kbd> | Documentation |
| <kbd>F2</kbd> | Basculer Bibliothèque / Carte Timbrale 2D |
| <kbd>1</kbd> à <kbd>8</kbd> | Déclencher les tranches dans le Slicer |
| <kbd>Échap</kbd> | Fermer la fenêtre active |

La liste complète et à jour est visible dans l'application : Aide → Raccourcis clavier.

---

## 🔒 Confidentialité & Sécurité

- **Traitement 100% local :** tout le traitement de signal numérique (DSP), la découpe et l'encodage binaire AIFF/WAV se déroulent dans l'application, sans serveur tiers ni envoi réseau.
- **Fichiers confinés :** le shell desktop refuse tout accès en dehors du dossier de travail choisi ; un auto-test (`npm run test:desktop`) le vérifie à chaque lancement.
- **Pas de synchronisation en ligne :** la synchronisation Git d'une ancienne version a été retirée — les sons ne quittent pas la machine.

---

## 📜 Documentation Complémentaire

- [📘 Manuel Utilisateur & Guides Visuels (DOCS.md)](./DOCS.md)
- [🏷️ Convention de Nommage & Standards Audio (CONVENTION.md)](./CONVENTION.md)
- [🔎 Audit du code (31/12/2026)](./docs/AUDIT-2026-12-31.md)
- [🗺️ Feuille de route](./docs/ROADMAP.md)
- [🎛️ Direction artistique — SIGNAL LAB (proposition DA-01)](./docs/DIRECTION-ARTISTIQUE.md)

---
*Développé avec précision technique par **Engineering Studio**.*
