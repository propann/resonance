# 📘 Resonance Studio — Guide Utilisateur & Documentation Technique

> **Plateforme :** Engineering Studio — Station de Curation Audio, Laboratoire DSP & Fabrication de Kits Hardware  
> **Dépôt Git :** [`propann/resonance`](https://github.com/propann/resonance)  
> **Version :** `1.0.0`

---

## 📑 Table des Matières

1. [Vue d'Ensemble de l'Interface](#-1-vue-densemble-de-linterface)
2. [Flux de Travail Rapide](#-2-flux-de-travail-rapide)
3. [Curateur Automatique & Pipeline DSP](#-3-curateur-automatique--pipeline-dsp)
4. [Mesures Acoustiques & Atelier](#-4-mesures-acoustiques--atelier)
5. [Découpeur de Transitoires & Slicer Intelligent](#-5-découpeur-de-transitoires--slicer-intelligent)
6. [Fabrication de Kits Hardware (OP-1 & EP-133 K.O. II)](#-6-fabrication-de-kits-hardware-op-1--ep-133-ko-ii)
7. [Renommage en Masse & Convention Standard](#-7-renommage-en-masse--convention-standard)
8. [Outils Sonores : Rack, Patches & Enregistreur](#-8-outils-sonores--rack-patches--enregistreur)
9. [Raccourcis Clavier & Productivité](#-9-raccourcis-clavier--productivité)

---

## 🖥️ 1. Vue d'Ensemble de l'Interface

Voici l'architecture globale de l'interface **Resonance Studio** affichée à l'écran :

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ 🎛️ RESONANCE STUDIO   │  Fichier  Édition  Audio/DSP  Hardware  Vue  Aide  │  [● RECORD LIVE]│
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ 🔍 [Rechercher sample, note, bpm...] │ [✨ IMPORTER]  [🪄 RANGER]  [🥁 PACK BATTERIE]       │
├──────────────────────────┬──────────────────────────────────────────────────────────────────┤
│ 📂 ARBORESCENCE STUDIO   │ 📊 SAMPLE MASTER : AZ_KCK_PunchyHard_F#m_140BPM_01.wav           │
│ ├─ 00_RECEPTION          │ ┌──────────────────────────────────────────────────────────────┐ │
│ ├─ 01_ONE_SHOTS          │ │  /\_/\    /\  /\_/\    /\  /\_/\    /\  /\_/\                │ │
│ │  ├─ 01_DRUMS           │ │ /    \  /  \/    \  /  \/    \  /  \/    \   [ 00:00.428s ]  │ │
│ │  └─ 02_BASS_808 …      │ └──────────────────────────────────────────────────────────────┘ │
│ ├─ 02_LOOPS              │ ▶ [PLAY/SPACE]  [PITCH: -12..+12]  [GAIN]  [LOOP: OFF]            │
│ └─ 03_HARDWARE          ├──────────────────────────────────────────────────────────────────┤
├──────────────────────────┤ 🔬 MÉTRIQUES DSP EN DIRECT                                       │
│ 🏷️ FILTRES               │ │ • Clé : F#min (f0: 92.5 Hz)    • Loudness : -13.8 LUFS (OK)    │
│ Tonalités, types,        │ │ • Peak : -0.2 dBFS             • Centroïde : 1150 Hz (Warm)    │
│ dossiers, pads machine   │ │ • BPM : 140                    • DC Offset : 0.00% (Clean)     │
└──────────────────────────┴──────────────────────────────────────────────────────────────────┘
```

La fenêtre principale fait tout : à gauche l'arborescence et les filtres, au centre la forme d'onde et les métriques du son sélectionné, en dessous la table de la bibliothèque. Toutes les fenêtres secondaires (curateur, slicer, packs OP-1, renommage…) s'ouvrent par-dessus.

L'ensemble suit la direction artistique **SIGNAL LAB** — coque ivoire/graphite, écran de mesure sombre pour l'onde, accents à rôle fixe (bleu sélection, vert réussi, orange machine, rouge erreur). Les couleurs sont centralisées dans `src/index.css` (voir [`docs/STYLE.md`](docs/STYLE.md)) et les contrastes sont vérifiés WCAG AA.

---

## ⚡ 2. Flux de Travail Rapide

Deux dossiers, et l'outil se débrouille : `00_RECEPTION` est la porte d'entrée, le reste du dossier de travail est la bibliothèque rangée.

```
 ┌──────────────────────┐
 │ 1. LES SONS ARRIVENT │ ➔ Déposez des fichiers dans 00_RECEPTION, utilisez IMPORTER
 └──────────┬───────────┘    ou glissez-déposez sur la fenêtre
            ▼
 ┌──────────────────────┐
 │ 2. LE CURATEUR TRIE   │ ➔ Analyse spectrale, tonalité, BPM, trim, normalisation LUFS,
 └──────────┬───────────┘    renommage selon la convention, rangement automatique
            ▼
 ┌──────────────────────┐
 │ 3. ÉCOUTER & TRIER    │ ➔ Lecteur au clavier (Espace, ↑/↓), métriques en direct,
 └──────────┬───────────┘    filtres par tonalité/type/dossier, suppression réelle
            ▼
 ┌──────────────────────┐
 │ 4. DÉCOUPE (SLICER)  │ ➔ Isoler les transitoires, extraire les tranches vers
 └──────────┬───────────┘    la bibliothèque (elles repassent par le curateur)
            ▼
 ┌──────────────────────┐
 │ 5. FABRIQUER UN PACK │ ➔ PACK BATTERIE : 24 pads mesurés, budget 12 s, option mono,
 └──────────────────────┘    réglages de compression, .aif + convention-pads, envoi machine
```

---

## 🪄 3. Curateur Automatique & Pipeline DSP

Accessible via le bouton **`RANGER`**, le menu **`Fichier > Ranger la bibliothèque`**, ou automatiquement quand des fichiers arrivent dans `00_RECEPTION`.

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ 🪄 CURATEUR AUTOMATIQUE & RANGEMENT INTELLIGENT (DSP Pipeline)                                │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Source : [● Dossier/Disque Externe] [Bibliothèque Actuelle]   Format : [24-bit 48kHz WAV ▾] │
│ Convention : [Splice Pro ▾]   Dossiers : [Arborescence d'or ▾]  Normalisation : [-14 LUFS ▾]│
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ [▶] │ STATUT │ NOM BRUT ORIGINAL        │ → │ NOUVEAU NOM PRO          │ CLÉ/BPM │ DOSSIER   │
├─────┼────────┼──────────────────────────┼───┼──────────────────────────┼─────────┼───────────┤
│ [▶] │  PRÊT  │ kick_heavy_dist (2).wav  │ → │ AZ_KCK_HeavyDist_F#m_01  │ F#m/140 │ 01_DRUMS  │
│ [▶] │  PRÊT  │ trap_808_long_c.wav      │ → │ AZ_808_LongSub_Cmin_01   │ Cmin    │ 02_BASS   │
│ [▶] │  PRÊT  │ rhodes chord fmaj9.wav   │ → │ AZ_PAD_RhodesChord_Fmaj  │ Fmaj    │ 03_MELODIC│
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ [🎵 + Fichiers] [📁 + Dossier]            │ [📦 Exporter Pack ZIP]  [✅ VALIDER & RANGER (3)]  │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### Options Clés :
- **Format Cible :** 24-bit 48kHz (Master Studio), 16-bit 46.8k (EP-133) ou 16-bit 44.1k (DAW).
- **Gain EBU R128 :** Égalise le niveau moyen d'écoute pour éviter tout choc de volume entre kicks et percussions.
- **Trim Silence :** Supprime les millisecondes de silence et le courant continu (DC Offset) en entrée de fichier.

Le curateur est la **seule porte d'entrée** de la bibliothèque : tout fichier importé, déposé dans `00_RECEPTION` ou extrait du slicer passe par lui, ce qui garantit que la convention et l'arborescence sont toujours respectées.

---

## 🔬 4. Mesures Acoustiques & Atelier

Les mesures sont affichées en direct dans la fenêtre principale pour le son sélectionné :

```
┌─ LOUDNESS & ÉNERGIE ──────────────────┐ ┌─ SPECTRE & TIMBRE ────────────────────────────┐
│ • Intégré (LUFS) : -13.8 LUFS          │ │ • Centroïde Spectral : 1 240 Hz (Warm/Mid)    │
│ • True Peak      : -0.2 dBFS           │ │ • Zero-Crossing Rate : 0.042 (Tonal Low)      │
│ • Facteur Crête  : 11.2 dB             │ │ • Harmonies Clés    : 92 Hz, 185 Hz, 277 Hz   │
└────────────────────────────────────────┘ └────────────────────────────────────────────────┘
┌─ TONALITÉ & PITCH ────────────────────┐ ┌─ DIAGNOSTIC SANTÉ AUDIO ──────────────────────┐
│ • Clé Estimée    : Fa# Mineur (F#min)  │ │ • DC Offset         : 0.00% (Parfait)          │
│ • Note Fondam.   : F#1 (92.48 Hz)      │ │ • Écrêtage (Clip)   : Aucun                    │
│ • Précision      : 96% Confiance       │ │ • Rumble Sub (<20Hz): 0.1% (Filtré)            │
└────────────────────────────────────────┘ └────────────────────────────────────────────────┘
```

L'**atelier** (colonne de droite) complète les mesures :
- **Gain & normalisation** avant rendu d'un nouveau sample.
- **Chaîne d'effets** (rack de modules) avec **signal étalon** : rend un signal de référence à travers chaque effet et mesure ce qu'il change.
- **Rendu** : la chaîne est rendue dans un nouveau son, enregistré sur disque et rangé dans la bibliothèque.

---

## ✂️ 5. Découpeur de Transitoires & Slicer Intelligent

Accessible depuis la table des samples ou la forme d'onde :

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ ✂️ DÉCOUPEUR DE TRANSITOIRES (Transient Slicer)                                              │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Sensibilité : [───●────────] 65%   Snap Zero-Crossing : [V]   Tranches Détectées : 8         │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│  |1       |2       |3       |4       |5       |6       |7       |8                          │
│ ┌┴────────┴────────┴────────┴────────┴────────┴────────┴────────┴─────────────────────────┐ │
│ │/ \  /\  / \  /\  / \  /\  / \  /\  / \  /\  / \  /\  / \  /\  / \  /\                   │ │
│ │   \/  \/   \/  \/   \/  \/   \/  \/   \/  \/   \/  \/   \/  \/   \/  \                    │ │
│ └─────────────────────────────────────────────────────────────────────────────────────────┘ │
│ [Touche 1-8 pour auditionner chaque tranche]                                                │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│ [💾 Extraire vers la bibliothèque]   [🎛️ Convertir en Kit OP-1 (24 Pads)]                    │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Détection automatique** de transitoires (analyse d'énergie spectrale, sensibilité réglable).
- **Snap au passage à zéro** : élimine les clics et artéfacts au point de coupe.
- **Audition au clavier** : touches `1` à `8`.
- Les tranches extraites deviennent des samples à part entière, renommés et rangés par le curateur.

---

## 🥁 6. Fabrication de Kits Hardware (OP-1 & EP-133 K.O. II)

### OP-1 OG & Field Drum Patch Builder :
- **Budget Hardware Strict :** 12.0 secondes cumulées.
- **Économie de place :** mesure de la taille de chaque pad, option **mono**, réglages de compression avant création.
- **Balisage Binaire :** Génération instantanée du fichier `.aif` avec le chunk `op-1 drum snapshot`.
- **Assignation 24 touches :** Clavier virtuel pour tester les déclenchements avant transfert USB.
- **Trois colonnes, comme la fenêtre moteurs :** les sons à gauche (recherche, lecture rapide, glisser vers les pads), l'éditeur 24 pads au centre, les **kits de sons** à droite — pochette en miniature, recherche, tri A→Z/Z→A, écoute du composite 12 s, envoi machine d'un geste quand l'OP-1 est connectée.
- **Vue stockage de la machine :** dès que l'OP-1 est montée en mode disque (SHIFT+COM → DISK), l'onglet packs affiche la jauge utilisés/libres et le poids des packs dans `drum/user` (libre < 50 Mo en ambre) ; le pied de fenêtre rappelle l'espace libre.
- **Clavier MIDI de la machine :** branchée en USB MIDI, l'OP-1 déclenche les 24 pads (C1 → pad 01 … B2 → pad 24) — la ligne d'état au-dessus des pads nomme l'entrée détectée.
- **Placement mesuré :** Le rangement automatique mesure chaque son (fréquence dominante, durée, part de bruit) et pose les six rôles de la convention sur des pads documentés — kick 1, snare 4, clap 6, charleston fermé 8, ouvert 10, tom 12 — le reste coule du grave à l'aigu. La mesure et les seuils sont le portage de l'étude des kits réels du dépôt `Az-OP-1-firmware-`.
- **Convention du kit :** une ligne du séquenceur = un pad, par kit. Le studio affiche la table (avec la preuve de mesure de chaque ligne) et l'exporte en `convention-pads.json` ; le pack batch l'embarque dans son manifeste. Une ligne sans candidat reste à 0 et se signale — jamais de son placé au hasard.
- **Envoi sur la machine :** le pack est copié directement vers la OP-1 connectée.

### Teenage Engineering EP-133 K.O. II :
- Numérotation séquentielle des pads (`sound_001.wav` à `sound_099.wav`).
- Conversion automatique 16-bit 46.875 kHz / 44.1 kHz.

---

## 🏷️ 7. Renommage en Masse & Convention Standard

La convention officielle est accessible dans le modal **`Renommage en masse`** (menu `Édition` ou <kbd>Ctrl</kbd>+<kbd>N</kbd>) ou dans le fichier [`CONVENTION.md`](./CONVENTION.md).

### Syntaxe Standard :
`AZ_[TYPE]_[NomDescriptif]_[Key]_[BPM]_[Index].wav`

Exemples :
- `AZ_KCK_SubPunch_F#m_140BPM_01.wav`
- `AZ_SNR_LayeredCrack_01.wav`
- `AZ_808_DistortedSlide_Cmin_142BPM_01.wav`
- `AZ_DLP_BoomBapSoul_092BPM_4Bars_01.wav`

Un module de **déduplication** (menu `Édition`) détecte les doublons dans la bibliothèque (même empreinte) et propose leur suppression ; un **benchmark de packs du marché** (menu `Aide`) compare la production locale aux packs vendus (budget, place, couverture).

---

## 🔊 8. Outils Sonores : Moteurs, Rack, Patches & Enregistreur

- **Page Moteurs** *(bouton PAGE MOTEURS dans l'atelier)* : chaque instrument natif a son panneau, présenté comme un plugin — colonne de **sons** à gauche (rechercher, écouter, prendre un son comme entrée des moteurs de transformation), liste des moteurs et panneau modèles/réglages au centre, **clavier jouable** en bas dessiné aux proportions d'un vrai piano (noire = 58 % de la largeur d'une blanche, 63 % de sa longueur, feutre bordeaux derrière les touches), et **kits de sons** à droite (pochettes, tri, écoute). Le clavier de la machine branchée en USB MIDI joue aussi, comme sur le studio kits.
  - Trois façons de le jouer : la souris, le clavier PC (rangée du bas = touches blanches, celle du dessus = noires, pareil sur AZERTY et QWERTY), **ou un contrôleur MIDI** — l'OP-1 sur son câble USB : la ligne au-dessus des touches dit ce qui a été détecté (« MIDI : OP-1 »). L'OP-1 envoie son MIDI quand elle n'est **pas** en mode disque : démonter le disque, rouvrir la page.
  - Plaits (16 modèles), Rings (6), Clouds (3, transforme le sample chargé), Elements (4) — et Dexed, dont l'emplacement est déclaré mais le moteur pas encore compilé.
  - Un modèle s'envoie sur l'onde d'un clic (rendu 2 s, nommé, classé dans la bibliothèque) ; le bouton **→ Kit OP-1** pose les 16 modèles sur les 24 pads en un patch.
  - **Ajouter un moteur** (un VST passerait par là) : un bridge dans `public/engines/<id>/` + une ligne dans le registre (`src/services/engineRegistry.ts`) — la page, l'atelier et le kit builder le prennent en compte sans rien savoir de lui.
- **Rack de modules** : filtres, compresseur et autres effets branchés en chaîne dans l'atelier. Chaque module expose ses réglages dry/wet et ses mesures.
- **Patches** : des chaînes d'effets prédéfinies, sauvegardées et rechargeables — l'atelier, le menu PATCHS et la fenêtre partagent la même liste ; le pilotage clavier joue les notes à travers la chaîne, l'arpégiateur et le séquenceur entraînent aussi le rack.
- **Enregistreur** : capture micro depuis la fenêtre principale, la prise est sauvegardée sur disque et rangée dans la bibliothèque via le chemin de rendu standard.
- **VU-mètre honnête** : l'affichage montre ce qui sort réellement de la chaîne (mono = canal unique).

---

## ⌨️ 9. Raccourcis Clavier & Productivité

| Raccourci | Action |
| :--- | :--- |
| <kbd>Espace</kbd> | Lecture / Pause du sample sélectionné |
| <kbd>↑</kbd> / <kbd>↓</kbd> ou <kbd>J</kbd> / <kbd>K</kbd> | Naviguer et pré-écouter dans la liste |
| <kbd>L</kbd> | Lecture en boucle (Loop) |
| <kbd>Ctrl</kbd> + <kbd>N</kbd> | Renommage en masse |
| <kbd>Ctrl</kbd> + <kbd>I</kbd> | Reconnecter le dossier de travail |
| <kbd>F1</kbd> | Documentation |
| <kbd>F2</kbd> | Basculer Bibliothèque / Carte Timbrale 2D |
| <kbd>1</kbd> à <kbd>8</kbd> | Déclencher les tranches dans le Slicer |
| <kbd>Échap</kbd> | Fermer la fenêtre active |

La liste complète et à jour est visible dans l'application : **Aide → Raccourcis clavier**.

---
*Engineering Studio — Conçu pour une exécution sans compromis, une fidélité acoustique totale et une organisation sans faille.*
