# Reprise du travail — Resonance

Dernière mise à jour : **2027-01-02**

**Kits batterie, version 1.5.0** : l'ordre des touches est celui des kits d'usine de l'OP-1 (kick 1, caisse claire 3, clap 6, tom 8, charlestons 9 et 11). `CONVENTION.md` version 4 fait foi ; les ordres cités plus bas sont de l'historique.

Ce fichier est le point de reprise versionné : lu depuis le dépôt, il survit à
tout redémarrage de console (et à un changement de modèle). Vue d'ensemble et
urgences : `docs/ROADMAP.md`. Historique détaillé : `git log`. Mémoire longue
durée : `resonance-refonte.md` + `resonance-op1-format.md` (chargées
automatiquement chaque session).

## Reprise immédiate

```bash
cd D:\PROJETS\resonance
git pull                       # dernier état sur origin/main
npm ci                         # si node_modules absent
npx tsc --noEmit && npx eslint . && npx vitest run && npx vite build
# doit tout passer : 0 erreur, 347 tests
```

- `main` poussé à chaque étape. Build installé depuis
  `C:\Users\azoth\resonance-release\Resonance-1.0.0-x64.exe`
  (electron-builder avec `-c.directories.output` hors du dépôt : dans le dépôt,
  le rename de `release\win-unpacked.tmp` échoue en EPERM).
- App installée : `C:\Program Files\Resonance\` (NSIS **all-users**, clé HKLM
  `…\Uninstall\{255cb0c7…}` — la clé HKCU per-user du 31/12 a été supplantée
  quand l'installateur a suivi la clé HKLM résiduelle ; **une réinstall /S
  depuis une session non-admin échoue (code 199) : valider l'UAC** ou tuer
  d'abord tout process Resonance.exe). Exe du **2026-12-31 19:25** :
  affichage simplifié + lisibilité (plancher 10px, plus rien sous 9px),
  page moteurs, MIDI, clavier, geôle fs, CSP. Bibliothèque configurée :
  `C:\Users\azoth\Music\AZOTHWAVE`
  (**55 450 sons**, index reconstruit depuis le disque, 0 doublon). Config :
  `%APPDATA%\Resonance\resonance-config.json` (sauvegarde `.bak-2026-12-29`).
- Rebuild + réinstall :

  ```bash
  npx vite build
  npx electron-builder --win -c.electronVersion=37.10.3 -c.directories.output=C:/Users/azoth/resonance-release
  node tools/verifier-paquet.mjs        # refuse un app.asar incomplet (module desktop/ oublié)
  ./Resonance-1.0.0-x64.exe /S          # installateur silencieux
  node tools/tester-app-installee.mjs   # test CDP de l'exe installé (boot, moteurs, clavier, MIDI)
  ```

  **Depuis un worktree**, `-c.electronVersion` est obligatoire : sans `node_modules` local,
  electron-builder ne sait pas résoudre la plage `^37.10.3`.
- **Vérifié le 2026-12-31 dans l'app installée** (`tools/tester-app-installee.mjs`,
  exit 0) : boot propre, page moteurs ouverte par **clic réel**, chunk
  `EnginesPage` importé depuis l'asar, bridge Plaits chargé depuis l'asar
  (`v1.0.0 · 16 modèles`), touche `Note 48` allumée puis relâchée par clic
  réel, statut MIDI affiché, zéro erreur console, zéro exception. Les
  moteurs wasm dans l'asar sont donc confirmés de bout en bout.
- **Moteurs natifs** : `bash tools/build-engine.sh <plaits|rings|clouds|elements>`.
  Nécessite emsdk (`%LOCALAPPDATA%\emsdk`) — à lancer depuis bash, pas
  PowerShell, qui transforme le stderr d'emcc en erreur.
- Test headless : lancer `Resonance.exe --remote-debugging-port=9222` et
  piloter via CDP (clics réels `Input.dispatchMouseEvent` press+release au
  même point : un release ailleurs ne produit pas de `click`, et `.click()`
  DOM ne prouve pas le hit-testing).
- **Suite complète** : `node tools/tester-complet.mjs` — 39 tests, ~6 min,
  toute l'interface par clics réels (modales par leur menu réel, moteurs,
  rack, transport, pont `resonanceFS`). Exit 0 si tout est vert.
- **Flux destructeurs sur bac à sable** (sans toucher la vraie bibliothèque) :
  le dossier de travail persisté est `libraryRoot` (setting du main) ;
  `tools/bascule-dossier.mjs` le bascule vers `C:/Users/azoth/resonance-bac-a-sable`,
  on relance l'exe, puis :
  - `tools/test-import.mjs` — injecte 3 WAV par `DOM.setFileInputFiles` :
    analyse, renommage `AZ_*`, classement (kick → `01_ONE_SHOTS/01_DRUMS/01_KICKS/…`)
    prouvés sur disque ;
  - `tools/test-ranger.mjs` — un kick mal rangé dans `04_VOCALS` revient dans
    `01_KICKS` après FICHIER ▸ Auto-classer ;
  - `tools/test-pack.mjs` — la page moteurs fabrique un kit (`.aif` 12 s dans
    `03_HARDWARE/OP-1_DRUM_PATCHES`). Les kits issus des moteurs n'écrivent
    que le `.aif` (pas de table `.convention-pads.json` — c'est le chemin
    fabrique-packs qui l'écrit).
  Puis `bascule-dossier.mjs … RESTAURE` et relance : vérifié le 2026-12-31,
  retour à AZOTHWAVE, compteur 61 321.
  ⚠️ `RESTAURE` lit `libraryRoot-reel.json` : le script y note la valeur
  **actuelle** à chaque lancement — ne l'appeler qu'une fois par bascule.

## État actuel

Application desktop **Electron** (React 19 / Vite 6 / Tailwind 4 / Tone.js).
Portes de vérification à chaque commit : `tsc --noEmit` · `eslint .` (0 erreur) ·
`vitest run` (340 tests après le merge du tri) · `vite build`.

### Session 2026-12-31 (atelier + vérification réelle) — moteurs natifs réparés dans le build

Après la fusion du chantier interface, l'application a été **vérifiée
lancée** (Electron + build de production, pilotée via CDP) : boot sans
erreur, AZOTHWAVE reconnecté, OP-1 détectée (40 packs), 47 584 samples
dans la table, recherche filtrante exacte, F1/Échap. Puis deuxième vague
de découpes (branche `interface-atelier`, 5 commits) :

- **`rack/modules/_shared.ts`** : `disposeNodes`/`stopNodes`/`wetDry` —
  le câblage répété des 27 modules du rack (+84/−286 l.).
- **`ColumnHeader`** : les 7 en-têtes de colonnes copies-collées de
  `SampleTable` deviennent un composant.
- **`makeRackSample`** + **patches sur le store commun** : les 3
  producteurs de sons partagent un constructeur ; l'atelier lit
  `patchStore` — atelier, menu PATCHS et fenêtre voient les mêmes
  patches.
- **CSP + moteurs natifs** (le find de la session) : aucune CSP était
  posée (avertissement Electron à chaque lancement) — CSP meta dans
  `index.html`, sans `'unsafe-eval'`. Et surtout : **les moteurs natifs
  ne chargeaient qu'en dev** — en production `/engines/…` résolvait
  contre `file:///C:/engines/…` (racine du disque). Le chargeur passe
  par une URL assemblée à l'exécution + `@vite-ignore` + résolution
  contre `document.baseURI`, sans `new Function`. **Vérifié en
  direct** : Plaits cliqué dans MOTEURS → bridge chargé, WASM compilé,
  modèles listés, zéro erreur. Reste à confirmer dans l'app packagée
  (app.asar), jamais servie pour de vrai.
- Leçon : la vérification en conditions réelles (lancer, cliquer,
  écouter) trouve ce que tsc/eslint/vitest ne montreront jamais.
- **Moteurs vérifiés un à un** (build de production, CDP) : Plaits 16,
  Rings 6, Clouds 3, Elements 4 modèles chargés, zéro erreur — et un
  rendu réel de Plaits aboutit de bout en bout : sample sur l'onde,
  `PLAITS_Paire_d_oscillateurs.wav` (576 Ko) écrit et classé dans
  `01_ONE_SHOTS/05_FX_TEXTURES`, manifeste à jour, table +1. Dexed
  reste le seul absent (JUCE, roadmap). Reste aussi l'app packagée
  (app.asar), jamais servie pour de vrai.

### Session 2026-12-31 (interface) — simplification, code mort, doc alignée

Chantier parallèle au tri des sons (fichiers du tri non touchés). Branche
`interface-simplification` : 6 commits de code (53 fichiers, **+1 070 /
−6 905 lignes**) + ce commit de documentation. Audit complet :
`docs/AUDIT-2026-12-31.md`.

- **Fenêtres fantômes retirées** : DSP Lab, Étalon LUFS, Creator
  (−2 193 l.) ; `audioLoudnessStandard` réduit à `calculateTruePeakDb`
  (utilisé par `tools/machine-tri.mts`).
- **Purge du code mort** (−521 l.) : 7 méthodes `audioEngine`, `tempoSync`,
  `waveform/families.ts`, types et imports morts ; `'dexed'` gardé (roadmap).
- **IPC morts, deps, polices, CSS** (−2 258 l.) : `secret:*`,
  `op1:rescan`, `op1:listPacks`, `resonanceDesktop` retirés du shell ;
  8 devDependencies supprimées, `package-lock` régénéré, **`bun.lock`
  supprimé** (npm est le gestionnaire réel) ; index.css 154→72 l.
- **Ingestion : une seule porte d'entrée** (−591 l.) :
  `SmartIngestionModal` supprimée ; IMPORTER, le dépôt dans
  `00_RECEPTION` et le slicer passent tous par le curateur. Le sélecteur
  « MP3 » mensonger du convertisseur devient « Cible de l'export »
  (Studio / EP-133).
- **Pilotage honnête** : l'arpégiateur et le séquenceur entraînent
  maintenant le rack (`live.noteOn/noteOff` dans `useNoteDrivers.fire()`) ;
  VU mono véridique ; **suppression réelle** des fichiers
  (`deleteLibrarySamples`) ; la prise de l'enregistreur est écrite sur
  disque ; filtre Tonalité par note raciale (`rootNoteOf`) ; étiquettes de
  raccourcis régénérées depuis le hook réel ; cache mini-ondes borné ;
  option **Mono (économie de place)** exposée dans le studio OP-1.
- **Découpes sûres** : `AppModals` (tous les montages de modales),
  `AppMenuBar` réécrit data-driven (640→448 l.), `sampleFilter`
  (logique filtre/tri en service pur + `rootNoteOf`), `libraryManifest`
  (`hydrateManifestEntries`), `Splitter` (3 poignées → 1 composant).
  `App.tsx` 1 400 → 889 l.
- **Doc alignée sur l'état réel** : README et DOCS réécrits (la sync Git
  vers `az-sample` n'existe plus depuis 2026-09 ; le « 100% client-side
  navigateur » était faux — c'est Electron ; arborescence réelle
  `00_RECEPTION`/`01_ONE_SHOTS`/`02_LOOPS`/`03_HARDWARE`/`_MANIFEST`) ;
  ROADMAP mis à jour (338 tests, 65 warnings, urgences de l'atelier,
  **VST et agents IA au roadmap**) ; audit complet du chantier dans
  `docs/AUDIT-2026-12-31.md` ; bannière « historique » sur
  `docs/AUDIT-2026-09.md`.
- **Règle pour la suite** : toute nouvelle logique va dans un service pur
  pilotable headless (les composants ne font que du montage) — c'est ce
  qui permettra à un agent IA de travailler avec l'outil.

Reste (urgence après ce chantier, voir `docs/AUDIT-2026-12-31.md` §9) :
WaveformCanvas 1 871 l. à découper en calques, `curatorPipeline` en
service, patches rack ×3 à fusionner vers `patchStore`, sous-composants
Op1KitBuilder, `ColumnHeader`, `makeRackSample`, dry/wet ×9 modules.

### Session 2026-12-31 (suite) — la machine à trier, et les kits sur la vraie machine

Le point sur les sons avait montré une bibliothèque aux **noms bruts de
vendeurs** (56 088 WAV, tout 16 bits : 32 357 en 24 kHz, 22 883 en 32 kHz,
848 en 44,1 stéréo — la moitié de la bande utile manque, aucune conversion
ne peut la recréer). La « machine qui reconnaît, normalise et range » est
`tools/machine-tri.mts` :

- décode le WAV en Node (PCM 16/24, float 32), tape les **vrais analyseurs
  de l'app** sur un AudioBuffer factice, renomme en Splice Pro
  (`AZ_Type_Nom_Clé_BPM`, ≤ 64 car.), range par l'organisateur de l'app,
  normalise (−18 LUFS one-shot / −14 boucle, plafond true peak −0,5 dBFS,
  réécrit en 24-bit **au taux natif** — jamais de rééchantillonnage), journal
  l'entrée au format du manifeste et **n'efface la source qu'après écriture
  relue**. `--rebuild-manifest` reconstruit le manifeste depuis le disque
  (via `entryFromPath` de l'app).
- sondage avant la passe : sur 300 sons, le verdict mot-clé l'emporte sur
  l'acoustique quand ils divergent (les kicks « 808BD »/« 909kick » sont des
  kicks) — la machine garde donc le classifieur de l'app, avec une seconde
  passe bornée qui ne rejette le verdict générique « 808 » que si un vrai
  mot-clé de famille survit au retrait du préfixe de pack.
- passe réelle sur 01_ONE_SHOTS/01_DRUMS : **18 432 sons en 296 s** —
  6 320 kicks, 3 722 hats, 3 058 snares, **1 575 claps** (le « 3 claps » du
  manifeste était un artefact du nommage), 1 536 cymbales, 1 216 percs,
  369 808. Manifeste reconstruit : 55 123 sons.
- incident assumé : deux passes ont tourné **en même temps** (la première,
  lancée par erreur, tournait encore quand la deuxième a repris) — 5 560
  doublons identiques supprimés par le journal, mais ~965 sons écrasés par
  la course des deux écritures. Récupérables : les packs Vengeance d'origine
  sont dans `Sample Pax RAR BackUPs` (20 Go) et `_DOUBLONS-SONS` (D:, 14 153
  wav) — extraire et re-trier pour les faire revenir.

**Les kits de batterie de l'OP-1 réel ont été remplacés** (mode disque,
sur ordre de l'opérateur) : les 19 kits d'origine (369 tranches, identiques
à l'étude du 2026-12-30, sauvegardés une seule fois dans
`PROJETS/OP1/machine-f-2026-12-31/drum-user/`) ont été remplacés par
**5 kits mesurés** fabriqués par la vraie app depuis la bibliothèque
triée : AZ_808_KIT, AZ_VENGE_KIT, AZ_CYCDH_KIT, AZ_BASS_KIT, AZ_MIX_KIT
(16-24 sons, tables de convention 6/6 vérifiées par l'outil de l'atelier,
relecture du disque OK, éjection propre). Les tables
`convention-pads.json` de chaque kit sont dans
`PROJETS/OP1/machine-f-2026-12-31/conventions/` (le séquenceur `rythmes`
s'y règle). Harnas : `tools/fabrique-vague-kits.js` (pools par dossier
famille de la tri + préfixe de pack, évalué dans l'app vivante par CDP).
**Rien n'a été écouté sur la machine** — les kits sont conformes et
mesurés, mais l'oreille reste l'essai opérateur.

### Session 2026-12-31 — le placement mesuré des kits OP-1

La fabrication de kits reposait sur les tags de noms de fichiers : le
« Rangement Auto » versait les `kick` taggés sur les pads 1-3, les `snare` sur
4-5, dans l'ordre de `OP1_DEFAULT_CATEGORIES` — sans jamais écouter les sons.
Or l'atelier firmware (`propann/Az-OP-1-firmware-`, dossier
`PROJETS/OP1/labo-web`) a **mesuré** où sont les sons dans les kits réels :
369 tranches sur 19 kits de l'appareil, et une convention d'attribution par
rôle (kick = grave le plus court ≤ 450 ms, sinon le plus grave ; tom = grave
suivant ; charlestons = aigus le plus court / le plus long ; caisse claire =
milieu 150-2 500 Hz le plus bruité ; clap = le suivant). Conclusion de
l'étude : **aucune place n'est universelle**, donc un kit se joue par sa table
« une ligne du séquenceur = un pad ».

Fait :

- `services/op1KitPlacement.ts` : portage fidèle des deux outils Python
  (`op1drumstudy.py` — mesure par FFT : dominante, centre spectral en bandes
  de tiers d'octave, parts < 150 Hz / > 6 kHz, durée ; familles grave /
  grave-médium / médium bruité / aigu court / aigu long / perc / silence ;
  `op1padconvention.py` — attribution des six rôles, replis en cascade, 0 +
  note quand un rôle n'a pas de candidat). Seule différence assumée : fenêtre
  FFT en puissance de deux (64…16 384) là où NumPy prenne n'importe quelle
  taille.
- **Preuve du portage** : `tools/check-convention-port.ts` rejoue la table des
  19 kits réels depuis les mesures brutes de l'appareil → **114/114 lignes
  identiques** à la table publiée (`data/convention-pads.json` de l'atelier).
  La mesure elle-même est prouvée tranche par tranche :
  `python tools/dump-convention-fixtures.py <kits.aif…>` (appelle
  `op1drumstudy.py` de l'atelier) puis `npx tsx tools/check-measure-port.ts` →
  **16/16 tranches identiques** (dominante, centroïde, parts basse/haute,
  dBFS — écart maximal nul) sur boombap1/boombap2. Détail technique : la
  fenêtre d'analyse n'est **pas** arrondie à une puissance de deux — les
  longueurs arbitraires passent par une FFT de Bluestein, sinon le pic
  spectral (argmax) dérive sur les tranches bruitées et la famille avec.
- **Preuve de la fabrication** (2026-12-31, l'app réelle) :
  `tools/fabrique-kit-dans-lapp.js` évalué par `eval-in-app.mjs` dans
  l'Electron vivant — 18 sons réels de la bibliothèque décodés, placement
  mesuré, composite 12 s cousu, `.aif` de 1,06 Mo + table écrits dans
  `03_HARDWARE/OP-1_DRUM_PATCHES/AZ_Kit_Mesure_2026-12-31` en **182 ms**.
  L'outil Python de l'atelier relit le fichier et dérive **la même table 6/6**
  — avec l'unité corrigée de l'atelier. Deux leçons prises en cours de route :
  1. La table doit être mesurée sur le **composite cousu** (ce que la machine
     joue entre les marqueurs), pas sur les sources : le couturier compresse
     les sons pour tenir dans 12 s, et la compression déplace durées et
     hauteurs — une table mesurée sur les sources décrivait un kit qui
     n'existe plus. `kitConventionFromSlices(composite, slices)` prend le
     composite.
  2. **L'unité des marqueurs est confirmée** : `CONVENTION-KITS-BATTERIE.md`
     (§5) de l'atelier documente 2³¹ ticks / 12,0 s et corrige l'ancienne
     lecture « fixe 12.12 (÷4096) » de −0,93 % ; nos `OP1_MARKER_FACTOR`
     avaient la bonne constante dès le départ. Vérifié par deux mesures
     acoustiques indépendantes : l'alignement des attaques aux bornes des kits
     réels (score 0,89 pour ×12/2³¹ contre 0,51 pour ÷4096), et la relecture
     6/6 de notre kit par l'atelier. Les constantes restantes
     (`reverse: 19968`, `playmode: 20480`, `drum_version: 2`) restent à
     confirmer sur l'appareil — c'est toujours l'urgence nº 1, mais le
     marqueur, lui, est corroboré.
- `autoPopulate24Op1Slots` place désormais **par la mesure** (jusqu'à 512
  tampons décodés, repli sur le tag sinon) : les six rôles sur des pads
  documentés (kick 1, snare 4, clap 6, chat 8, ohat 10, tom 12), le reste
  coule du grave à l'aigu sur les pads libres.
- Le studio OP-1 affiche la table du kit (six lignes, pad + preuve
  dominante/durée, cliquables), recalculée à chaque déplacement de pad — et
  l'exporte en `convention-pads.json` (format de l'atelier) ; le kit rapide et
  le pack batch embarquent la table chacun.
- Tests : 17 nouveaux (`op1KitPlacement.test.ts`), miroir des tests Python de
  référence (six pads distincts, 0 + note, tom ≠ kick, kit vide explicite,
  fixtures synthétiques 90 Hz / 9 kHz du self-test de l'atelier).
  **324 tests verts.**

Reste : l'urgence nº 1 de la feuille de route (vérifier un patch sur l'OP-1
réel) vaut maintenant double : le placement mesuré ne dit rien de plus tant
que la machine n'a pas confirmé qu'elle lit nos marqueurs.


### Fait — phases 0 à 5 de la refonte

| Domaine | État |
|---|---|
| Stores zustand | `uiStore`, `libraryStore`, `rackStore`, `sampleTargetStore`, `toastStore`. `App.tsx` 1540 → ~1100 l. Prop-drilling supprimé (Sidebar/Header/AppMenuBar/SampleTable/WaveformCanvas lisent les stores). |
| Graphe audio | `services/audioGraph.ts` : un seul `AudioContext` + master bus (gain → limiteur → analyser). Tone via `setContext`. |
| Electron / fs | `desktop/main.cjs` : IPC `fs` jailé sous la racine, dialog picker, config JSON `userData`, PAT via `safeStorage`, watch `chokidar`. `localLibrary.ts` sur chemins absolus (fin File System Access API + IndexedDB). |
| Rack modulaire | `src/rack/` : kernel `RackModule` (`createNode(ctx: BaseAudioContext)` live **et** offline), 28 modules (8 worklets `public/worklets/`), 10 templates, `LayerSynthRackModal` (clé `synthRack` ; audition live, bounce offline). Ancien `dspEffectsEngine` supprimé. |
| Conventions hardware | `src/services/hardware/op1og.ts` (encodeurs OG OP-1 drum+sampler corrigés — voir `resonance-op1-format` en mémoire) + `ep133.ts` (44,1 kHz / 16-bit / mono ; **46 875 Hz retiré partout**). |
| Coquille modale | `<Modal>` commun pour les 17 modals. `size="full"` = plein écran sous la barre de menus. |
| Packaging | `electron-builder` : installeur NSIS + AppImage/deb + dmg. `app.asar` 3,5 Mo (seul `chokidar` en dépendance runtime). `npm run dist:win` / `dist:linux` / `dist:mac`. **`build.files` liste chaque module `desktop/` à la main** : le 29/12, `desktop/fsJail.cjs` manquait et l'app installée n'aurait pas démarré — `node tools/verifier-paquet.mjs` relit le `app.asar` après build et refuse un paquet incomplet. |
| Éditeur d'onde | Les calculs sortis du composant sont testés : `components/waveform/waveEnvelope.ts` (fenêtre visible + colonnes min/max/RMS) et `zoomAtPoint`/`panBy`/`clampScroll` dans `waveGeometry.ts` (21 tests). `handleZoom` mort supprimé ; la molette zoome enfin : **Ctrl+molette** autour du curseur, **Maj+molette** pour défiler. `RackWaveformStrip.tsx` (281 l, jamais importé) supprimé. |
| Fenêtre modale | `Modal size="full"` = plein écran **sous la barre de menus** (top:36 px) — la barre FICHIER/ÉDITION reste visible/utilisable ; clic-fond désactivé. |
| Sample restauré | `getLastSampleId`/`setLastSampleId` (clé config `lastSampleId`) : au lancement l'app se replace sur le dernier sample travaillé une fois la bibliothèque chargée. |
| Modals scopées sample | `App.liveSample()` : rack/dsp/loudness/slicer ré-résolvent leur cible contre `samples` vivant → l'`audioBuffer` décodé en différé atteint bien la modale. |
| Écran vide | Le tableau ne montre plus un faux chargement : deux actions réelles (`CHOISIR UN DOSSIER`, `IMPORTER DES SONS`), bandeau d'onde ramené à 80 px avec les raccourcis réels, arborescence remplacée par une phrase tant que la bibliothèque est vide. Interface en français (IMPORTER / CONVERTIR / AIDE / GUIDE / LECTURE). |
| Format OP-1 | Une seule source de vérité (`hardware/op1og.ts`) : `readOp1PatchMeta()` relit ce que l'encodeur écrit, `playmodeFromMagic()`/`reverseFromMagic()` absorbent l'ancien drapeau 0/1. `op1PatchEncoder.ts` ne touche plus à l'arbre de chunks. |

### Procédure réception → base (vérifiée end-to-end)

Fichiers déposés dans `C:\Users\azoth\Music\AZOTHWAVE\00_RECEPTION` → scan de fond + auto-transfert →
analyse (type, BPM, clé, LUFS) → **renommage** (convention Splice-Pro
`AZ_<Type>_<Nom>_<Clé>[_<BPM>]`) → **rangement** dans le bon sous-dossier →
ajout au `_MANIFEST` → **suppression de la source** dans `00_RECEPTION`.
`sourceFingerprint` empêche la ré-ingestion.

## Phase 6 — DEBLOQUEE le 2026-09-04 : Plaits tourne en WASM

Emscripten 3.1.40 installe (`choco install emscripten`, emsdk dans
`%LOCALAPPDATA%\emsdk`). **Plaits compile et sonne** : 16 modeles Mutable
Instruments reels, verifies dans le navigateur (7 modeles sondes, signatures
RMS et passages a zero tous distincts).

### Trois obstacles, trois corrections

1. **`stmlib` etait un sous-module git vide.** La bibliotheque DSP partagee
   dont Plaits depend entierement n'avait jamais ete initialisee : meme avec
   emcc, rien n'aurait compile. `git clone https://github.com/pichenettes/stmlib.git
   vendor/mutable-eurorack/stmlib`.
2. **Assembleur ARM Cortex-M4** (`ssat`, `usat`, `vsqrt.f32`) dans
   `stmlib/dsp/dsp.h`. Upstream garde la version portable derriere `#ifdef TEST` :
   il suffit de `-DTEST`.
3. **`plaits/user_data.h` appelle `printf` sans inclure `<cstdio>`** dans sa
   branche TEST (bug amont). Corrige par `-include cstdio`, sans toucher aux
   sources vendorees.

### Ce qui a ete ecrit

- `tools/engines/plaits_bridge.cc` — surface C minimale autour de
  `plaits::Voice`. Seule la synthese est prise ; drivers, bootloader, UI et
  settings pilotent le STM32 et sont exclus.
- `tools/build-plaits.sh` — la compilation reelle (`Build-NativeEngines.ps1`
  n'etait qu'un squelette qui verifiait la chaine d'outils puis s'arretait).
  emcc ecrit sur stderr, ce que PowerShell transforme en erreur : d'ou la
  version bash.
- `public/engines/mutable-plaits/plaits.js` — 293 Ko, wasm embarque
  (`SINGLE_FILE`), charge a la demande.
- `public/engines/mutable-plaits/bridge.js` — implemente le contrat
  `EngineBridge` qui existait deja depuis des semaines sans implementation.

### Le piege Vite

`import(/* @vite-ignore */ url)` ne suffit pas : Vite reconnait un chemin de
`public/` et refuse (« should not be imported from source code »). L'import
passe par `new Function('url', 'return import(url)')`, opaque au bundler.
Aucune CSP declaree dans l'app, donc c'est sur.

### Rings suit, et la recette se generalise

`tools/build-plaits.sh` est devenu `tools/build-engine.sh <moteur>` : memes
trois contournements, un `case` par moteur pour ses sources et ses exports.
**Rings a compile du premier coup** (95 Ko) — 6 resonateurs, verifies au
navigateur, signatures distinctes et coherentes : « Corde » decroit vite
(RMS 0,023), « Corde + reverberation » traine avec 1578 passages a zero.

Rings est un resonateur : sur le module c'est une entree audio qui l'excite,
mais il embarque son propre exciteur (`internal_exciter`), et c'est celui-la
qu'une note joue ici. Il compte sa hauteur en demi-tons au-dessus de sa
tonique, pas en note MIDI — d'ou le -24 dans son pont.

`NativeEngineFolder.tsx` porte le dossier generique (chargement paresseux,
liste des modeles, rendu sur l'onde) ; ajouter un moteur est desormais **une
ligne** dans `NATIVE_ENGINES` plus son pont sous `public/engines/`.

Candidats suivants dans `vendor/mutable-eurorack` : Clouds (granulaire — mais
il traite un flux entrant, le contrat n'a pas encore de notion d'entree),
Elements, Braids.

### Clouds : le premier moteur qui *traite* au lieu de fabriquer

Clouds ne produit aucun son propre — il granule ce qu'on lui donne. C'est le
plus utile des trois pour une bibliotheque de samples, et il a demande
d'etendre le contrat : `EngineBridge.process?(input): Promise<AudioBuffer>`,
absent des voix qui n'ont rien a transformer. `NativeEngineFolder` bascule
tout seul : si le pont expose `process`, cliquer un mode passe le sample
charge dedans au lieu de rendre depuis rien.

**Clouds tourne en 32 kHz**, pas 48. Le pont reechantillonne des deux cotes ;
sans ca le sample revenait une quinte trop bas. Verifie : 48 kHz en entree,
48 kHz en sortie, duree 1,000 s preservee.

**Trois modes sur quatre.** Granulaire (RMS 0,178), delai boucle (0,144) et
spectral (0,192) transforment bien la source (0,25). **L'etirement temporel
rend du silence.** Le mode est retire de la liste plutot qu'expose muet ;
`MODE_INDEX` mappe nos trois entrees sur les index 0, 2 et 3 du firmware.

**Deux hypotheses ecartees, avec mesures** — a ne pas re-tenter :

1. *Rechargement des tampons.* Clouds recarve ses tampons dans `Prepare` lors
   d'un changement de mode. Ajouter 64 cycles de prechauffage apres
   `set_playback_mode` : aucun effet.
2. *Ratio Prepare/Process.* Sur le module, `Prepare` tourne dans la boucle
   principale et `Process` sous interruption : Prepare s'execute donc bien plus
   d'une fois par bloc. Et en mode etirement, `Prepare` appelle
   `correlator_.EvaluateSomeCandidates()`, qui evalue les points de raccord
   WSOLA quelques-uns a la fois — l'explication semblait tenir. Passe a 16
   `Prepare` par bloc (`kPreparePerBlock`, garde parce que plus fidele au
   materiel) : l'etirement reste a 0,0015 RMS, a **toutes** les densites et
   toutes les positions testees. Les trois autres modes sont inchanges au
   chiffre pres.

Piste restante : la taille du tampon. `large_buffer` fait 118 784 octets, soit
~0,93 s a 32 kHz en stereo 16 bits ; WSOLA a peut-etre besoin de plus de
matiere que ca pour trouver un raccord.

**Effet de bord utile de l'enquete.** Le granulaire est pilote par la densite,
et brutalement : a 0,5 le nuage est si clairsemé qu'il mesure 0,0015 RMS
contre 0,25 pour la source — inaudible. A 0,8 il donne 0,390, a 1,0 il donne
0,766. La valeur par defaut passe de 0,5 a 0,8, sinon le mode semble casse
alors qu'il attend juste qu'on tourne un bouton.

### Elements : modelisation physique, quatrieme moteur

Un exciteur — archet, souffle, maillet — contre un resonateur. Trois
resonateurs, plus la synthese alternative que le firmware cache derriere
`set_easter_egg` : c'est un quatrieme caractere, offert plutot que masque.
32 kHz, rechantillonne a la sortie. 559 Ko.

Les mesures collent a la physique : la frappe donne une crete forte
(0,96-0,98) avec un RMS bas — un transitoire qui decroit ; l'archet donne une
crete basse mais un RMS soutenu. Les quatre modeles sonnent a la frappe.

**« Voix ominous » + archet est muet**, et c'est normal : cette synthese
n'utilise pas l'exciteur archet. Le modele est garde puisqu'il sonne a la
frappe.

Le gate est relache au tiers du rendu : sinon un modele archete donnerait deux
secondes d'un seul son tenu au lieu d'une note qui resonne.

### Etat des moteurs natifs

| Moteur | Taille | Modeles | Type |
|---|---|---|---|
| Plaits | 293 Ko | 16 | voix |
| Rings | 95 Ko | 6 | resonateur |
| Clouds | 150 Ko | 3 (sur 4) | **processeur** |
| Elements | 559 Ko | 4 | modelisation physique |

29 modeles, aucun dans le bundle. Ajouter un moteur : un shim C sous
`tools/engines/`, un `case` dans `build-engine.sh`, un `bridge.js` sous
`public/engines/`, une ligne dans `NATIVE_ENGINES`.

Restent dans `vendor/` : Braids (proche de Plaits), Marbles (generateur de CV,
peu d'interet ici), Warps, Tides.

### Kit OP-1 en un clic, depuis un moteur

`src/services/op1QuickKit.ts` : donne-lui des buffers, il rend le composite de
12 s, les 24 marqueurs et le `.aif`. Chaque dossier de moteur porte un bouton
« -> Kit OP-1 (n pads) » qui rend tous ses modeles d'affilee (0,45 s chacun :
seize modeles a deux secondes ne tiendraient pas dans les douze secondes du
format) et assemble le tout.

Le kit arrive **sur l'onde avec ses marqueurs**, pas comme un fichier opaque :
les tranches sont des `SliceRegion`, que l'editeur sait deja dessiner et
deplacer. Le `.aif` part en parallele dans
`03_HARDWARE/OP-1_DRUM_PATCHES` — dossier deja cree par
`ensureLibraryStructure`, donc rien a creer.

**Un defaut que seul le test reel a montre.** `buildOp1DrumBuffer` renvoie
toujours vingt-quatre slots, remplissant ceux qu'on ne lui a pas donnes avec
les noms de pads par defaut de l'OP-1. Seize sons donnaient donc seize pads
plus huit marqueurs fantomes, le dernier etiquete « Break / Mini Loop » sur du
silence. Corrige (`calculatedSlices.slice(0, kept.length)`), et le double du
test a ete rendu fidele — il renvoyait naivement autant de slots que de sons,
ce qui masquait exactement ce cas.

Verifie de bout en bout depuis Plaits : 16 sons -> 16 pads, noms de modeles
reels, bornes contigues de 0,45 s, derniere a 7,2 s, AIFF `FORM/AIFF` de
759 Ko en 44,1 kHz mono.

### La boucle OP-1 est fermee

`encodeOp1FromWave()` reecrit le patch avec les marqueurs **la ou ils sont
maintenant**. Le constructeur de kit en ecrit un en assemblant, mais les
marqueurs se deplacent ensuite et le fichier sur le disque ne correspondait
plus a l'ecran. Entree : AUDIO/DSP -> HARDWARE -> « Enregistrer l'onde en
patch OP-1 ».

Deux pieges du format, tenus par des tests :

- **Rechantillonnage obligatoire.** L'encodeur mono-ise et coupe a 12 s tout
  seul, mais il lit les temps de marqueur contre 44,1 kHz. Une onde en 48 kHz
  posait chaque pad ~10 % trop tot. Rechantillonnee en amont.
- **Marqueurs au-dela de 12 s.** Un marqueur glisse plus loin encodait un pad
  qui demarre apres la fin de l'audio — du silence sur la machine. Ceux qui
  depassent sont ramenes a 12 s, ceux qui commencent apres sont ecartes, et si
  tout est au-dela l'operation refuse plutot que d'ecrire un patch muet.

### Dexed

Toujours pas fait : JUCE, autrement plus lourd que Plaits. Le contrat
l'accepte deja (`NativeEngineId`), la place est prete.

## Blocage restant — Phase 6 (moteurs natifs)

Compiler Plaits / Rings / Clouds / Dexed en `AudioWorklet` + WASM.
- **CMake 4.4.3 déjà installé** (`C:\Program Files\CMake\bin`).
- Sources upstream présentes : `vendor/dexed`, `vendor/mutable-eurorack`.
- Contrat `EngineBridge` + chargeur : `src/services/engineBridge.ts` ; binaires attendus dans `public/engines/<id>/`.
- **Manque `emcc` (Emscripten)** — console admin :
  ```powershell
  choco install emscripten -y
  # rouvrir la console, puis :
  cmake --version ; emcc --version
  .\tools\Build-NativeEngines.ps1
  ```
- `LayerSynthRackModal` / `AdvancedEngineRackModal` restent des modals séparés tant que les binaires n'existent pas.

## Corrections / audit — session 2026-09-03 soir

- **Config qui se perdait** (`05e1dc7`) : l'écriture atomique `.tmp`→`rename`
  échouait sur Windows (EPERM si le fichier est ouvert par une lecture) →
  `.tmp` orphelin, valeur perdue. Symptôme : `libraryRoot` puis `lastSampleId`
  qui ne persistaient pas. Corrigé : `rename` retenté 5× puis repli
  `writeFile` en place. **Cycle fermeture→relance vérifié : le dernier son
  travaillé revient bien.**
- **Éditeur d'onde** qui ne s'affichait pas pour les samples du disque
  (`131db30`) : `App.liveSample()` ré-résout la cible contre la biblio vivante.
- Code mort retiré (~1,3 kl) : `AudioPlayerBottomBar.tsx` (composant entier),
  `detectPitch`, `extractSliceBuffer`, `generateDefaultLibrary`,
  `STREAMLINED_PRO_FOLDERS`/`mapTypeToStreamlinedFolder`.
- `eslint .` : 0 erreur (≈170 warnings, réduits phase par phase).
- Perf : enveloppes d'onde en cache ; effet de décodage du sample sélectionné
  ne dépend plus de `samples` (se relançait à chaque mutation de la biblio).

## Session 2026-09-03 nuit

| Commit | Ce qui change |
|---|---|
| `8c620da` | **Scan de réception paresseux.** `listWorkFolderAudioEntries()` ne lit plus que les métadonnées (`readDir` porte déjà taille + mtime) ; `readWorkFolderAudioFiles()` ne lit les octets que des fichiers réellement mis en curation, et ne les marque « vus » qu'une fois lus (une lecture ratée est retentée). `listWorkFolderAudioFiles` / `listReceptionAudioFiles` supprimées. Tests : `src/services/localLibrary.test.ts`. |
| `849f827` | **Table virtualisée.** Seules les lignes visibles (+6 d'overscan) sont montées, entre deux cales ; `sampleTableColumns.ts` (géométrie, badges, `ROW_HEIGHT` = 36, `visibleRowRange()` testée) + `SampleRow.tsx` mémoïsé. Sélection via `Set`. Une sélection faite ailleurs (dernier sample restauré, modale) défile jusqu'à sa ligne. `SampleTable` 664 → 435 l. Vérifié : 442 samples, `scrollHeight` 15912 = 442 × 36, 17-23 lignes montées. |
| `300aefd` | **Bundle 595 → 419 kB** (gzip 171 → 126). Onze modales passent en `React.lazy` derrière `LazyModal`, montées seulement quand elles sont ouvertes. Restent chargées d'office : `AutoCuratorModal` (transfert de fond `autoTransfer && !isOpen`) et `AudioRecorderModal` (coupure du micro sur `isOpen` → false). |
| `6e23e57` | **Zone libre** dans l'éditeur d'onde : ALT-glisser dessine une sous-région, la puce jaune l'écoute ou la copie en nouveau sample (`<base>_ZONE_<début>-<fin>ms`), source intacte. |
| `c4b4ef2` | **Poignées + fondus + ligne de volume + barre espace unique** (voir ci-dessous). |
| `3a38c2f` | **Poignée sur la tête de lecture** : carré à saisir en haut du playhead ; le glisser la pose où on veut (seek live si ça joue), et la lecture / barre espace repart de là. Dans une zone, la poignée passe avant le glissement de bande. |

### Éditeur d'onde v2 (`c4b4ef2`)

- **Poignées carrées** en haut : les deux bords de zone (glisser un bord
  redimensionne, la barre centrale déplace toute la zone, ré-aimantation aux
  passages à zéro au relâchement) et la **tête de lecture** (`3a38c2f`).
- **Fondus automatiques** FD IN / OUT (5 ms par défaut, réglables dans la puce)
  appliqués à l'écoute **et** à la copie — plus de clic en début/fin de coupe.
- **Ligne de volume** : bouton `VOLUME` → cliquer la ligne crée un point, le
  glisser règle le niveau (±6 dB, affiché en dB), `Suppr` efface le point
  sélectionné, le bouton `n PT` remet à plat.
- Maths pures et testées dans `src/components/waveform/gainEnvelope.ts`
  (interpolation, rendu de région, fondus qui ne se chevauchent jamais).
- L'écoute d'une zone joue le rendu traité ; le playhead reste sur la timeline
  du son source (décalage `playbackOffsetSec`).

### Transport unique (`c4b4ef2`)

`src/stores/transportStore.ts` : chaque page/modale enregistre son écoute tant
qu'elle est ouverte (`useAudition`), et **le seul** raccourci Espace de l'app
pilote la plus haute de la pile — sinon il retombe sur la sélection de la
bibliothèque. Fin des doubles lectures (le slicer et le studio OP-1 avaient
chacun leur écouteur Espace en plus de celui de l'app). Enregistrés : onde
(zone ou sample entier), rack, découpe, DSP Lab, kit OP-1, enregistreur (au
repos seulement). Le rack **ne démarre plus en boucle**. Le bouton PLAY de
l'en-tête indique en infobulle ce que la barre espace jouerait.

## Session 2026-09-04 — la trieuse

Quatre défauts trouvés en surveillant le tri, du plus grave au plus discret.

### 1. Les règles de tri ne voyaient pas l'underscore

`` compte `_` comme un caractère de mot en JS, donc `hat` ne matchait
**jamais** `Hat_Loose.wav` — et `_` est justement le séparateur par défaut de
la convention de nommage de l'app. Sondé sur 38 noms réalistes : la moitié
tombait dans `06_PERCS`. `Clap_Wide.wav`, `Snap_Finger.wav`, `HH_Pedal.wav`,
`Ride_Bell.wav`, `Rim_Click.wav`, `BD_909.wav`, `KCK_Sub.wav`, `SD_Rim_02.wav`
— tous mal rangés. Les fichiers dont le 2ᵉ jeton donnait le type (`AZ_Clap_…`)
étaient sauvés par le repli sur le type, ce qui masquait la panne.

`fe16406` avait bien remplacé les backspaces littéraux par de vrais ``,
mais `` est le mauvais outil quand le séparateur est `_`. Remplacé par une
frontière qui ne compte que les lettres (`token()`), plus une liste de mots
longs reconnus même collés (`TrapKick`). Le pluriel fait partie du jeton
(`Claps`, `Hats`). 38/38 corrects, table de non-régression dans
`proFolderOrganizer.test.ts`.

### 2. Le tri écrasait des sons

`sortDrumFolder` déplaçait par `fs.rename` nu. Un `Kick_01.wav` en vrac qui
tombe sur un `Kick_01.wav` déjà rangé dans `01_KICKS` **détruisait** ce
dernier, sans un mot. Le tri passe maintenant par `moveLibraryFileInto()`, qui
réutilise le `uniqueFileName()` de l'ingestion (`Kick_01_2.wav`) et reporte le
nom final dans le manifeste. La règle produit est tenue : rien n'est perdu.

### 3. Le badge d'un dossier et sa liste ne parlaient pas de la même chose

La sidebar comptait par chemin, récursivement ; le filtre comparait
`folderId` en égalité stricte. Comme `classifySampleForLibrary` ne renvoie
jamais `f-os-drums` pour une batterie (toujours une famille), cliquer sur
**01_DRUMS affichait une liste vide sous un badge à plusieurs centaines**.
Et `hydrateManifestSamples` re-devinait le `folderId` depuis le *nom* au lieu
de le lire depuis le chemin disque : un fichier rangé dans `06_PERCS` mais
nommé « …kick… » était compté dans PERCS et affiché dans KICKS.

`src/services/libraryFolders.ts` porte désormais l'unique lecture de
l'arborescence : `folderIdForPath()` (le disque fait foi) et `folderMatcher()`
(un parent inclut ses enfants), utilisés par le filtre **et** par le badge.
`DISK_PATH_BY_FOLDER_ID` (copie n°2, dans `Sidebar.tsx`) supprimée, et
`PRO_STUDIO_FOLDER_DEFINITIONS` + `generateProFolderHierarchy` (copie n°3,
~290 l, morte, et qui décrivait un *autre* plan : `01_Drums_Percussion/01_Kicks`)
avec elle.

### 4. Reprise des sons déjà mal rangés

Corriger les règles ne déplace pas ce qui est déjà coincé dans `06_PERCS`.
`sortDrumFolder` examine maintenant aussi les fichiers **déjà** dans une
famille, et n'en déplace un que si son nom nomme explicitement une autre
famille (`drumFamilyFromName`). Un nom qui ne dit rien reste où il est : le
rangement fait à la main survit. Un dossier de `01_DRUMS` qui n'est pas une
famille (`_ARCHIVE`) est ignoré.

Tests : 109 → 137 (`drumSorter.test.ts` 9, `libraryFolders.test.ts` 16, +3 sur
les règles). `tsc` propre, `eslint` 0 erreur, build OK.

### 5. La détection du type lisait les mots-clés en sous-chaîne

L'étage au-dessus du rangement — celui qui décide *quel type* est un son, donc
vers quel dossier il part — testait les mots-clés avec des `includes()` nus.
Même classe de bug, un cran plus haut, et plus visible :

| Fichier | Type détecté |
|---|---|
| `Whatever_Vox.wav`, `That_Sound.wav`, `Chat_Ambience.wav` | `hihat` (« hat ») |
| `Override_Lead.wav`, `Bride_Choir.wav` | `cymbal` (« ride ») |
| `Sharp_Stab.wav`, `Harp_Gliss.wav`, `Warped_Texture.wav` | `lead` (« arp ») |
| `Monkey_Scream.wav`, `Keyboard_Take.wav` | `lead` (« key ») |
| `Launchpad_Rec.wav` | `pad` |

Et l'inverse : `BD-909.wav`, `SD-02.wav`, `HH-01.wav` n'étaient pas reconnus du
tout, les règles exigeant `bd_`, `sd_`, `hh_` — un tiret ou un chiffre ne
comptait pas comme séparateur. Ces fichiers partaient en analyse DSP à
l'aveugle. Cet étage court-circuitait aussi le correctif n°1 : `Hatchback`
typé `hihat` ici atterrissait dans HATS quoi qu'en dise la règle de famille.

Les deux étages partagent maintenant `src/services/nameTokens.ts`
(`token()` / `word()` / `rule()`), et l'étage mots-clés est une table ordonnée
au lieu d'une cascade de `if`. Un nom qui ne nomme rien tombe en analyse
acoustique — c'est la bonne réponse, meilleure qu'une certitude fausse.
Table de non-régression : `audioAnalyzer.test.ts`.

Tests : 137 → 143.

### 6. Re-rangement de toute la bibliotheque, sans toucher a l'audio

Demande : vider les dossiers ranges, tout remettre dans `00_RECEPTION` et
refaire une passe. **Ne pas faire.** Deux raisons, verifiees :

1. `AutoCuratorModal.tsx:717` : un fichier dont le hash de contenu est deja
   connu du manifeste est compte doublon **et sa source est poussee dans
   `transferredSourceFiles`, donc effacee**. Le manifeste (93,6 Mo) porte les
   hashes des 220 000 fichiers : les remettre en reception et relancer
   l'ingestion les aurait tous supprimes.
2. Meme manifeste purge, l'ingestion tourne a ~127 fichiers/min : ~29 h, et
   chaque son serait re-decode, re-normalise, re-encode.

A la place, `src/services/librarySorter.ts` : `sortLibrary()` deplace les
fichiers sur place, sans decoder un octet. Il remplace `drumSorter` (supprime,
c'en etait un sous-ensemble) et le bouton RANGER l'appelle.

Regle de deplacement, volontairement etroite : on ne bouge un fichier que si
quelque chose le nomme — le nom, sinon le type stocke dans le manifeste. Sans
avis, le fichier ne bouge pas, donc le rangement manuel survit. `03_HARDWARE`
est exclu : un patch OP-1 appartient a sa machine.

Outils : `tools/audit-library.mts` (lecture seule) et
`tools/sort-library.mts` (`--apply` pour la passe hors ligne, app fermee ;
sauvegarde le manifeste et ecrit `_MANIFEST/sort-log-<date>.json` pour
pouvoir revenir en arriere).

**Etat mesure sur `D:\Son` (224 362 fichiers) :** 74,1 % deja au bon endroit,
**55 345 a deplacer**, 2 717 laisses en place. Dont 50 817 encore en vrac
directement dans `01_DRUMS` et 3 771 coinces dans `06_PERCS` par le bug de
l'underscore. Simulation : 0 collision, 0 echec.

### 7. Le label ecrit par l'app prime sur un mot de passage

L'audit a montre `AZ_Clap_Electro_Rim_03.wav` partant vers SNARES parce que
`Rim` apparait plus loin dans le nom, et 1 340 `AZ_Cymbal_..._CH_...` vers
HATS. Le deuxieme jeton d'un nom que l'app a ecrit est son propre verdict :
`declaredTypeFromName()` le lit et il gagne. Exception : `percussion` est le
bac generique, pas un verdict — il cede devant plus precis, donc
`AZ_Percussion_Rimshot` reste bien un snare.

Tests : 143 -> 151.

## Session 2026-09-04 (suite) — l'atelier remplace les fenetres

Trois fenetres se recouvraient pour toucher un son : le rack d'effets, le rack
synth et un rack « extensions ». Deux d'entre elles s'ouvraient depuis
plusieurs boutons a la fois. Elles sont maintenant **une colonne** a droite de
l'onde, `src/components/AtelierColumn.tsx`, avec cinq sections repliables :
EFFETS, MOTEURS, PATCHES, DECOUPE, KIT OP-1.

### Le temps reel etait deja la, prisonnier d'une modale

`RackHostModal` portait la chaine vivante : un changement de structure
reconstruit, un changement de parametre est applique a chaud sans coupure.
Cette logique est extraite telle quelle dans `src/rack/useLiveRack.ts`, donc
n'importe quelle partie de l'interface peut l'heberger. La colonne la garde
montee en permanence : tourner un bouton s'entend sans ouvrir de fenetre, et
sans quitter le sample qu'on regarde.

`buildCarrier()` est teste (`useLiveRack.test.ts`) : un kick d'une demi-seconde
etait un porteur trop court, qui coupait un moteur au bout de 0,5 s et le
faisait passer pour muet. Il est etire a 4 s des qu'une source est dans la
chaine.

### Le rack « extensions » etait une coquille vide

`AdvancedEngineRackModal` : 145 lignes de cases a cocher et trois curseurs
(mix/tone/morph) ecrits dans `localStorage`, **aucune reference a
`engineBridge`, aucun son**. Les vrais Dexed/Mutable exigent de compiler du
WASM avec Emscripten, absent de la machine. Supprime sur decision explicite :
mieux vaut ne rien afficher que d'afficher ce qui ne marche pas.

La section MOTEURS n'expose donc que ce qui sonne : les modules `gen.*` du
rack (FM 2-op, oscillateurs, bruit, resonateur) et un acces au Creator
(10 couches Tone.js + MIDI), qui reste une fenetre parce qu'il a son clavier.

### Ce qui a bouge

- `useResizablePanels` gagne `atelierWidth` (220-560 px, persistant). Le
  delta est inverse : la colonne est a droite, tirer vers la gauche l'elargit.
- Les boutons SYNTH RACK et EXTENSIONS disparaissent de `Header.tsx`.
- Le bundle principal passe de 445 a 490 kB : les modules du rack sont
  desormais charges au demarrage, la colonne etant toujours montee. C'est le
  prix du temps reel permanent.

Tests : 151 -> 157.

## Session 2026-09-05 — l'ingestion en workers

Mesure d'abord, sur l'app en train de tourner (`tools/read-app-console.mjs`,
qui lit sa console via le protocole DevTools). Lot de 64 sons :
decodage 2 853 ms, **analyse 8 420 ms**, encodage 109 ms. L'analyse est les
trois quarts, et c'est de l'arithmetique sur des Float32Array.

**Le portage n'a coute aucune ligne d'`audioAnalyzer`.** Ses fonctions prennent
un `AudioBuffer` mais n'en lisent que quatre membres (`getChannelData`,
`duration`, `sampleRate`, `numberOfChannels`) : un objet de meme forme suffit.
Un test verifie que la reponse du worker est identique a l'appel direct — une
ingestion qui classerait differemment selon le thread serait pire que lente.

Le parallelisme vient du maintien de plusieurs analyses en vol, en reflechissant
le prefetch de decodage qui existait deja plutot qu'en inventant un second
motif. Un worker par cœur moins un, plafonne a six.

Les donnees de canaux sont **copiees**, pas transferees : le thread principal a
encore besoin du buffer pour encoder le WAV, et un ArrayBuffer detache lui
ferait ecrire du silence.

### Resultat, et le goulot suivant

| Etape (lot de 64) | Avant | Apres |
|---|---|---|
| Decodage | 2 853 ms | 4 284 ms |
| Analyse | **8 420 ms** | **4 969 ms** |
| Lot total | 11,7 s | 9,8 s |

Analyse **-41 %**, lot complet **~-20 %**. Moins que les ×4 a ×8 esperes, et la
mesure dit pourquoi : **le decodage est devenu le goulot**, et il a meme
augmente — le thread principal copie desormais les canaux pour les workers, et
les workers attendent des buffers au lieu de tourner a plein.

Le decodage ne peut pas partir en worker (`decodeAudioData` appartient a un
contexte audio). Le levier suivant est donc `DECODE_AHEAD` (6 aujourd'hui) : en
lancer davantage en parallele nourrirait les workers. **A mesurer avant de
changer** — c'est ce qui a evite de paralleliser la mauvaise etape ici.

## Lenteur generale — ce que la mesure a dit

Symptomes rapportes : chargement d'un sample long, lecture qui « demarre quand
ca veut », barre de lecture mal alignee.

Mesure dans l'app vivante (`tools/eval-in-app.mjs`, qui evalue une expression
via le protocole DevTools) :

| Fait | Valeur |
|---|---|
| Samples dans le store | **282 985** |
| Tri par date (defaut) | **113 ms** |
| Tri par nom (`localeCompare`) | **374 ms** |
| `map` vs `slice`+index sur 283 k | 9 ms vs 4,5 ms |
| `baseLatency` / `outputLatency` | 10 ms / 0 |

**Deux hypotheses ecartees par la mesure :**

1. *Le `previous.map` sur 283 k serait le coupable.* Il coute 9 ms contre 4,5 —
   l'ecart ne justifiait pas l'optimisation. (Elle est faite quand meme dans le
   chargement, elle est gratuite.)
2. *La barre de lecture derive a cause de la latence de sortie.* 10 ms, bien
   trop peu. La tete est peinte en `requestAnimationFrame` : un thread
   principal bloque 113 a 374 ms la fait **sauter**, pas deriver. Le decalage
   est un symptome de la lenteur, pas un bug d'horloge.

**Le vrai cout : le tri se refait a chaque `setSamples`** — donc a chaque
chargement de sample, chaque favori, chaque decoupe — parce que
`filteredSamples` depend de `samples`. Il filtre avant de trier, donc un
dossier selectionne reduit la note ; c'est la vue par defaut, sans filtre, qui
paie les 283 k.

### Fait

`audioBufferCache.ts` : revenir sur un sample ne relit plus son fichier par IPC
et ne le redecode plus. Budget en **secondes d'audio** et non en entrees — cent
kicks et cent boucles de quatre minutes ne pesent pas pareil — evicion LRU, et
un son plus long que le budget entier n'est pas garde du tout.

### A faire, dans l'ordre

1. **Sortir `audioBuffer` du tableau `samples`.** C'est lui qui force le
   re-tri : charger un buffer modifie `samples`, donc invalide le memo. Un
   store separe pour les buffers supprimerait le cout a la racine.
2. **Ne pas hydrater 283 000 objets React.** Le tableau est virtualise a
   l'affichage mais pas en memoire. C'est le plafond de tout le reste.

## Pistes ouvertes

- Réutiliser la vue riche de `WaveformCanvas` (zoom, slices, spectro, zone, ligne de volume) dans le rack, avec le calque couleur des effets.
- Enveloppe de volume : la garder par sample (elle est remise à plat au changement de sample) et l'appliquer aussi à `DÉCOUPER WAV`.
- **Perf restante** : bundle principal 429 kB — `AutoCuratorModal` (~1,2 kl) reste chargé d'office parce que le transfert de fond vit dedans ; extraire ce pipeline en service le sortirait du chunk de démarrage.
- `WaveformCanvas` (~1,8 kl), `Op1KitBuilderModal` / `AutoCuratorModal` (>1 kLOC) à découper.
- Test réel OP-1 : figer `reverse: 19968`, `playmode 20480`, `drum_version: 2`.
- **Paralléliser l'analyse d'ingestion.** Mesuré le 2026-09-04 sur `D:\Son` :
  64 fichiers par ~75 s, soit **~51 fichiers/min**. Chaque source est décodée,
  analysée (BPM, tonalité, transitoires, timbre), normalisée puis ré-encodée,
  le tout sur le seul thread du rendu — d'où la cadence. Des Web Workers
  diviseraient le temps par 4 à 8. **Volontairement remis à plus tard** :
  priorité à un tri qui range juste (voir la règle produit ci-dessous), la
  vitesse ensuite. Rien n'est bloqué en attendant, la réception se vide toute
  seule lot par lot ; l'ingestion se met en pause pendant une écoute, donc
  elle avance plus vite si on laisse l'app tranquille.

## Règle produit

Le dossier de travail est la source de vérité. Une source n'est supprimée
qu'après écriture du fichier de destination **et** du manifeste confirmées.

### Session 2026-12-31 (packs batterie + machine connectée + UI simplifiée)

- **Fabrique de packs offline** : `tools/fabrique-pack-batterie.mts` reconstruit les 6 packs nommés
  (`AZ_808_KIT`, `AZ_VENGE_KIT`, `AZ_CYCDH_KIT`, `AZ_VDX1_KIT`, `AZ_BASS_KIT`, `AZ_MIX_KIT`) depuis la
  bibliothèque : pool par familles de dossiers + préfixe de pack, placement **mesuré** des 24 pads
  (`op1KitPlacement`), composite 12 s, encodage AIFF `op-1`, table `convention-pads.json` écrite à côté.
  `npx tsx tools/fabrique-pack-batterie.mts "C:\Users\azoth\Music\AZOTHWAVE" [--apply] [--check] [--machine F:]` —
  essai à blanc par défaut, `--apply` écrit dans `03_HARDWARE/OP-1_DRUM_PATCHES` (vérifié en relisant le
  .aif : 44,1 kHz/16 bits/mono/APPL, 24 marqueurs, budget 12 s) et journalise dans
  `_MANIFEST/fabrique-packs.journal.ndjson` ; `--machine` copie `.aif` → `drum/user` et la table →
  `conventions/` sur un disque OP-1. Le cœur de calcul est extrait dans `src/services/op1Composite.ts`
  (pur, sans AudioContext) partagé entre l'app et les outils Node ; `tools/wav-node.mts` mutualise le
  codec WAV Node (machine-tri.mts l'utilise aussi).
- **OP-1 connectée détectée toute seule** : `desktop/main.cjs` sonde les lecteurs amovibles à la
  recherche de la forme `drum/user` + `synth|tape|album` (jamais la lettre seule) ; `window.resonanceOP1`
  (preload) expose detect/rescan/listPacks/sendPack ; la geôle `fsJail.cjs` gagne `makeResolveInDevice`
  (testée dans `fs-selftest.cjs`). Le renderer poll toutes les 5 s (`src/stores/op1Store.ts`) : la pastille
  OP-1 du header passe au vert, et la modale « Pack batterie » gagne « Bibliothèque » (écrit le pack
  dans `03_HARDWARE/OP-1_DRUM_PATCHES`) et « Envoyer sur la machine » (copie `.aif` + convention vers
  `drum/user` + `conventions/`, relu et vérifié côté main).
- **UI simplifiée** : le header ne garde que 3 actions principales — **IMPORTER**, **RANGER**,
  **PACK BATTERIE** — plus le dossier de travail, la pastille OP-1 et le transport. Tout le reste reste
  dans la barre de menus (Fichier/Édition/Affichage/Audio/Patches/Matériel/Aide) ; aucun écran
  supprimé, tous les raccourcis clavier inchangés.
- Portes : `tsc --noEmit` OK · `eslint .` 0 erreur (2 erreurs préexistantes sur `tools/fabrique-*.js`
  corrigées au passage) · `vitest run` 327 OK · `vite build` OK · `electron desktop/fs-selftest.cjs` 15/15 OK.

### Session 2026-12-31 (suite 2) — vérification du tri, packs en fichiers de données

- **Vérification du tri** : `tools/verifier-tri.mts` (lecture seule) mesure un échantillon
  déterministe par famille : `npx tsx tools/verifier-tri.mts "C:\Users\azoth\Music\AZOTHWAVE" [--per-family N] [--family X]`.
  Résultat 280 sons : true peak ≤ -0,5 dBFS **280/280**, nom conforme AZ_ **280/280**, type reconnu
  **257/280** (les ratés sont des noms vendeurs trompeurs, ex. percs). LUFS : 100 à -18±1, 179 plafonnés
  par le plafond de true peak (règle : le plafond gagne — un one-shot très dynamique ne peut pas monter
  plus haut sans écrêter), 1 sous-gain. **Bug trouvé et corrigé** : le saut des fichiers déjà triés
  dans `machine-tri.mts` testait `/^AZ_[A-Za-z]+_/` — `AZ_808_…` (chiffres) n'était jamais reconnu, donc
  re-traité à chaque passe (noms doublés). Regex corrigée en `[A-Za-z0-9]`. Passe réelle lancée sur
  `01_ONE_SHOTS/02_BASS_808` (jamais trié : 37 % AZ_) : 2 596 sons traités et journalisés, dossier
  maintenant 100 % AZ_, TP 60/60, type 60/60.
- **Pack = fichier de données, pas de l'audio** : `src/services/op1Pack.ts` définit le format
  `.pack.json` (pads 1..24 → source bibliothèque + gain, convention, méta) — 1,7 à 3,6 ko par pack contre
  ~1 Mo de .aif. `materializePack()` relit les sources, reconstruit le composite 12 s et encode le .aif
  **au moment du transfert**. `tools/fabrique-pack-batterie.mts` écrit les packs (`--apply`, défaut =
  données seules ; `--aif` matérialise aussi ; `--check` vérifie en matérialisant ; `--machine F:`
  matérialise + pousse sur l'OP-1). Les 6 packs AZ_*_KIT sont écrits dans
  `03_HARDWARE/OP-1_DRUM_PATCHES/*.pack.json`.
- **App** : onglet « Packs de données » dans la modale kit (liste les .pack.json, « Envoyer sur la
  machine » par pack = matérialiser + copier via `op1:sendPack`) ; le bouton « Bibliothèque » sauve
  désormais le `.pack.json` (données) + la convention, pas le .aif. Service `src/services/op1PackTransfer.ts`.
- `planOp1Slots()` exposé par `op1Composite.ts` (placement + convention en un appel).
- Portes : tsc OK · eslint 0 erreur · vitest **331** OK · vite build OK · fs-selftest 15/15 OK ·
  UI vérifiée en CDP (onglet Packs, 6 packs listés, header 3 actions).

### Session 2026-12-31 (suite 3) — machine OP-1 montée (F:) : analyse + échange de packs

- **`tools/analyse-machine-op1.mts`** : lit chaque `.aif` de `<machine>/drum/user` (décode AIFF PCM
  **et** AIFC sowt/NONE, 16 bits), mesure les 24 tranches entre marqueurs `op-1` avec le port DSP de
  l'app, et produit le rapport d'analyse + `convention-pads.json` **dans le format exact du plugin
  `rythmes`** du dépôt Az-OP-1-firmware- (`does/source/rows/labels/kits[]` avec
  `name/file/distinct/rows/evidence/notes`). Options : `--out <dossier>`, `--write-conventions`
  (écrit `conventions/` sur la machine : un fichier par kit + l'agrégé), `--import <biblio>`
  (copie les kits **originaux** de la machine dans `03_HARDWARE/OP-1_DRUM_PATCHES/from-machine-F-…/`,
  les `az_*` sont ignorés — déjà nôtres).
- **Échange fait sur F:** (machine en mode disque) : les 6 packs `.pack.json` ont été matérialisés et
  envoyés (`fabrique-pack-batterie.mts --machine F:`) → `F:\drum\user\az_*_kit.aif` (minuscules, comme
  le SF de l'OP-1) + `F:\conventions\*.convention-pads.json` ; puis ré-analyse de F: avec
  `--write-conventions` → 14 kits, 0 non conforme, 13/14 dans le budget 12 s (1.aif d'origine TE a une
  timeline de 12,34 s, son propre quirk). Les 8 kits originaux (1-8.aif) importés dans la bibliothèque.
  Rapport : `03_HARDWARE/OP-1_DRUM_PATCHES/analyse-machine-F-2026-12-31.json` + `convention-pads.json`.
- **App** : la machine est détectée en live (pastille « OP-1 F:\ 14 » vérifiée en CDP, `listPacks` = 14) ;
  l'onglet Packs de données envoie un pack (matérialise en minuscules + `op1:sendPack`).
- **Bug geôle corrigé** : `fsJail.cjs` plantait quand la racine avait un séparateur final (`F:\` →
  préfixe `F:\`) : séparateur final retiré des deux côtés (chaîne et réelle). Selftest 15/15.
- `packConventionTable()` gagne le champ `distinct` (format plugin). Envoi machine en minuscules
  (CLI + app) pour un dossier uniforme.
- Portes : tsc OK · eslint 0 erreur · vitest 331 OK · build OK · selftest 15/15 · CDP live OK.

## Session 2026-12-31 (après-midi) — punch + aperçu des packs + re-rangement bibliothèque

- **Compresseur « punch »** : `src/services/punchCompressor.ts` (pur, déterministe, mono) —
  feed-forward à détection de crête, lookahead 5 ms, knee 6 dB, attaque 3 ms / release 180 ms,
  plafond dur -0,5 dBFS. Préréglage `PUNCH_PRESET` (seuil -18 dBFS, ratio 6). Tests
  `punchCompressor.test.ts` (6 tests : courbe de GR, niveau attendu, plafond sur transitoire,
  silence, déterminisme, lookahead).
- **Punch câblé dans les packs** : `Op1PackFile.punch?` ; `packFromSlices(..., PUNCH_PRESET)` le
  stocke ; `materializePack` réduit chaque source en mono (`toMonoPunched`) et compresse si
  `punch` est présent → **app et CLI produisent exactement le même audio**. Dans
  `fabrique-pack-batterie.mts`, le punch est appliqué AVANT la mesure LUFS (le `gainDb` est
  calculé sur le son déjà compressé).
- **Aperçu dans l'app** : `previewPackFile()` (`op1PackTransfer.ts`) matérialise un pack en
  mémoire sans l'envoyer ; onglet Packs → bouton **Écouter** par pack (joue le composite 12 s
  via `audioEngine`, état « Stop » pendant la lecture). Vérifié en CDP : 6 packs listés, bouton
  Écouter → Stop, OP-1 F:\ détectée (14 kits).
- **Re-rangement bibliothèque** : `sort-library.mts --apply` rejoué à fond — 57 498 parcourus,
  99,8 % déjà au bon endroit, 0 déplacement restant, 0 échec. `verifier-tri.mts` (280 échantillonnés) :
  TP ≤ -0,5 dBFS 280/280, type OK 270/280 (était 257), nom OK 279/280, 0 non décodable.
- **Packs régénérés avec punch** et renvoyés sur F: (`--machine F:`) : 6 `az_*_kit.aif` +
  conventions réécrits à 14:33 ; `analyse-machine-op1.mts F: --write-conventions` → 14 kits,
  0 non conforme, agrégé `convention-pads.json` à jour (8 kits machine + 6 az_*).
- Portes : tsc OK · eslint 0 erreur · vitest 340 OK · build OK · selftest 15/15 · CDP live OK.

## Session 2026-12-31 (soir) — alignement exact sur la convention du dépôt Az-OP-1-firmware-

Vérifié contre `PROJETS/OP1/labo-web/docs/CONVENTION-KITS-BATTERIE.md`,
`docs/CONVENTION-SONS-OP1.md`, `tools/op1padconvention.py` et `data/convention-pads.json` :

- **Schéma `convention-pads.json` identique** champ par champ (does/source/rows/labels/
  kits[name,file,distinct,rows,evidence,notes]) ; rows `kick,snare,chat,ohat,clap,tom` ;
  règles de placement reprises 1:1 (kick = grave < 500 Hz le plus court, tom = grave suivant,
  chat = aigu > 2 500 Hz le plus court, ohat = le plus long, snare/clap = médium 150-2 500 Hz
  le plus bruité ; ligne vide = 0 + note) ; pads 1-based.
- **Marqueurs** : aligné sur la convention exacte **2³¹ ticks = 12,0 s** (4057,98119
  ticks/échantillon à 44 1 kHz) — le snap 8192 (vieux approximation fixe 12.12) est supprimé,
  `OP1_MARKER_END` = 2³¹−1 = 2147483647. Vérifié sur les vrais .aif de la machine
  (ex. `1.aif` end[0] = 95 293 573, non multiple de 8192) et sur nos nouveaux fichiers.
- **Patch .aif** : conforme aux fichiers machine réels (mêmes clés, `drum_version: 2`,
  volume/playmode/reverse neutres = 8192, APPL `op-1` avant SSND, kits dans `drum/user`
  en minuscules).
- 6 packs régénérés + renvoyés sur F: avec les nouveaux marqueurs ; `analyse-machine-op1.mts
  F: --write-conventions` → 14 kits, 0 non conforme, agrégé à jour.
- Portes : tsc OK · eslint 0 erreur · vitest 340 OK · build OK · selftest 15/15.

## Session 2026-12-31 (nuit) — remplacement des packs drum de la machine + tri amont complet

- **Tri amont terminé** : `machine-tri.mts --apply` enchaîné sur `05_FX_TEXTURES`,
  `03_MELODIC`, `04_VOCALS`, `02_LOOPS` puis `--rebuild-manifest` → manifeste 57 498 entrées
  = 57 498 fichiers disque (zéro fantôme). `verifier-tri` : TP ≤ -0,5 dBFS **280/280**,
  type OK **276/280**, nom OK 278/280, 0 non décodable.
- **Stock Pocket Operator importé** : `D:\_DOUBLONS-SONS\04_Pocket_Operator` (544 sons PO12…po128)
  → `03_HARDWARE/Pocket_Operator/` (545 fichiers).
- **3 nouveaux kits** dans `fabrique-pack-batterie.mts` : `AZ_ELECTRO_KIT` (Vengeance Dirty
  Electro VDE / Electro Essentials VEE — electro moderne punchée), `AZ_PO_KIT` (2 sons × 12
  modèles PO), `AZ_SF_KIT` (streetfight/arcade/gameboy/zaps — 21 pads). 9 packs au total,
  tous `--check` OK (matérialisation conforme, sha).
- **Machine F: remplacée** : les 8 kits d'origine `1-8.aif` (antérieurs à la convention) sont
  **archivés** (pas supprimés) dans `F:\archive-kits-avant-convention-2026-12-31\` +
  `F:\conventions\archive-...\` ; `drum/user` ne contient plus que les 9 `az_*_kit.aif`.
  `analyse-machine-op1.mts F: --write-conventions` → **9 kits, 0 non conforme**, agrégé
  `convention-pads.json` = nos 9 kits uniquement (ex. electro: kick=1 snare=4 chat=20
  ohat=10 clap=6 tom=3 ; sf: ohat=0 signalé en note, par convention).
- Portes : tsc OK · eslint 0 erreur · vitest 340 OK · build OK · selftest 15/15.

## Session 2026-12-31 (fin) — classification : la courbe mesurée, et ses limites réelles

Réponse mesurée à « classer par la courbe sans erreur » (`tools/eval-curve.mts`, 120 sons
par famille vs dossiers classés) :
- **courbe seule** : kick 119/120, clap 118/120, cymbal 95/120 — mais **snare 36/120,
  hihat 27/120** (snare↔kick et hihat↔clap se chevauchent vraiment sur le spectre).
  → la courbe ne classe PAS sans erreur toute seule.
- **nom déclaré (token AZ_) d'abord** : kick/snare/hihat/clap/cymbal/808 = **120/120**,
  et les cas litigieux sont corrigés (`AZ_Snare_808SD…` → snare, `AZ_Hihat_808HH…` → hihat,
  `AZ_Clap_808clap` → clap).
Décision dans `classifySample` : 1) token déclaré `AZ_` prioritaire, 2) mots-clés du nom,
3) **courbe seule** (`classifyDrumByCurve`, nouveau) quand le nom ne dit rien —
jamais la courbe contre un nom. `verifier-tri` : 278/280 type ok (les 2 restants sont
déclarés « percussion » et bien dans 06_PERCS).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15.

## Session 2026-12-31 (dernier) — nettoyage machine + kit acid

- **Anciens packs supprimés de la machine** (ordre explicite) : `F:\archive-kits-avant-convention-…`
  et `F:\conventions\archive-…` effacés ; `F:\drum\user` ne contient plus que nos kits.
  Copies PC conservées hors machine (`PROJETS/OP1/machine-f-2026-12-31`, bibliothèque
  `from-machine-F-2026-12-31`).
- **Nouveau kit `AZ_ACID_KIT`** (VEC2 Acid Sounds + Drumbrute + VEE2 + industriel/EBM),
  24 pads — 10 packs au total envoyés sur F: (`--machine F:`), ré-analyse :
  **10 kits, 0 non conforme**, agrégé `convention-pads.json` = 10 kits az_* (acid :
  kick=1 snare=4 chat=18 ohat=10 clap=6 tom=5).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15.

## Session 2026-12-31 (UI ondes + kits pleine place)

- **Ondes visibles dans la page** : chaque pad du clavier OP-1 affiche la waveform du
  son posé (MiniWaveform dans la carte pad) ; l'aperçu « Écouter » d'un pack affiche
  l'onde du composite matérialisé 12 s avec les tranches colorées (vérifié en CDP :
  canvas 920×56 + label « Onde du pack », lecture « Stop »).
- **Kits pleine place** : `buildOp1Composite` remplit désormais **toujours toute la
  timeline 12,00 s** (fenêtres étirées quand le kit est court — l'audio n'est pas
  touché, comme les kits d'usine rembourrés à 12 s ; placeholders étirés aussi).
  Les 10 packs régénérés matérialisent tous à exactement 12,00 s et ont été renvoyés sur
  F: ; ré-analyse : 10 kits, 0 non conforme. Taille max respectée (12 s → ~1,06 Mo par .aif).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15 · CDP OK.

## Session 2026-12-31 (campagne de tri général)

- Recensement de tous les dossiers de sons : `C:\Users\azoth\Music\AZOTHWAVE`
  (57 498 sons, déjà triés, manifeste = disque, verifier TP 280/280), `D:\Resonance-Library`
  (2 sons, déjà propres), `D:\_DOUBLONS-SONS` (14 153 — quarantaine de doublons, laissée telle
  quelle à dessein), `G:\Mon Drive\Azothwave` (69 393 sons dans l'ancien layout plat).
- `machine-tri.mts` : SKIP_DIRS complété — `08_PACKS_64MB`, `90_Doublons_A_Verifier`,
  `_DOUBLONS-SONS`, `00_SAMPLES_A_RANGER`, `04_Pocket_Operator` (conteneurs structurés
  à dessein, pas des dossiers de sons à trier).
- **Campagne lancée** : `machine-tri --apply` sur `G:\Mon Drive\Azothwave` (en
  arrière-plan) puis `--rebuild-manifest` — reclassement de tout l'ancien layout plat
  vers la structure canonique. Suivi : nombre de wav déjà dans 01_ONE_SHOTS/02_LOOPS.

## Session 2026-12-31 (UI outils) — les outils hors-ligne accessibles depuis l'interface

- **Un seul bouton « OUTILS »** dans le header (à côté de IMPORTER / RANGER / PACK
  BATTERIE) → menu compact avec 4 outils, lancés en arrière-plan avec sortie live :
  Trier la bibliothèque · Vérifier le tri · Fabriquer+vérifier les packs · Analyser
  la machine OP-1 + conventions.
- `desktop/main.cjs` : `tools:list/run/stop/status` + événements `tools:output/done`.
  Les outils sont les **mêmes scripts CLI** (`tools/*.mts`) lancés via
  `node --import tsx` (spawn avec `ELECTRON_RUN_AS_NODE=1` — process.execPath est
  electron dans le main) ; un seul outil à la fois (règle du passage unique).
  `desktop/preload.cjs` expose `window.resonanceTools` ; renderer :
  `src/services/toolsBridge.ts` + `src/components/ToolsMenu.tsx`.
- Vérifié en CDP : menu ouvert (4 outils), « Vérifier le tri » lancé depuis l'UI,
  sortie streamée en direct, fin propre (code 0).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15 · CDP OK.

## Session 2026-12-31 (gamme de kits) — 14 kits cohérents par style sur la machine

- **Gamme redessinée** dans `fabrique-pack-batterie.mts` : un kit par style, mêmes
  familles de pads partout (cohérence horizontale) — 808/trap, house, minimal, electro,
  acid, techno, dnb/jungle, hip-hop/lo-fi, industriel/EBM, chip/8-bit, PO, SF/arcade,
  bass, mix. Les kits « vendor » (VENGE/CYCDH/VDX1) sont remplacés et retirés de F:.
- 14 packs `--apply` + `--check` OK, tous matérialisés **12,00 s pleins** (timeline
  2³¹ ticks exploitée à fond), punch appliqué, envoyés sur F: (`--machine F:`).
- Machine : `F:\drum\user` = exactement les 14 `az_*_kit.aif` ; ré-analyse :
  **14 kits, 0 non conforme**, `conventions/convention-pads.json` agrégé = les 14 kits
  avec rows mesurées (chip/po : chat/ohat = 0 signalé en note, par convention).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15.

## Session 2026-12-31 (20 kits) — il restait de la place : 6 kits d'horizons en plus

- F: = 383,8 Mo, 87,9 Mo libres avant envoi ; chaque kit plein 12 s ≈ 1,06 Mo.
- **+6 kits** : LATIN (boucles latin house + percs), GARAGE/2-step, DISCO/funk/soul,
  JAZZ acoustique, VOX (chops de voix), FX (risers/sweeps/textures) → **20 kits** au total.
- 20 packs `--apply` + `--check` OK, envoyés sur F: ; ré-analyse : **20 kits,
  0 non conforme** ; `convention-pads.json` agrégé = 20 kits.
- Espace restant après envoi : **81,7 Mo libres** (≈ 75 kits de plus possibles).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15.

## Session 2026-12-31 (30 kits) — gamme élargie, plusieurs variantes par style

- **30 kits** dans `fabrique-pack-batterie.mts`, variantes là où la matière le permet :
  trap/808/hiphop/lofi · house ×2 / tech-house / disco · electro ×2 / techno ×2 /
  acid / industriel · bass / sub / **dubstep moderne** / dnb-breaks · ambient /
  latin / garage · club / dance / vub · chip / PO / SF-arcade · vox / fx / jazz / mix.
  Familles adaptées par kit (boucles break en tête pour dnb, textures pour ambient,
  stock PO pour po, voix pour vox…).
- 30 packs `--apply` + `--check` OK, tous 12,00 s pleins + punch, envoyés sur F: ;
  `az_minimal_kit` retiré (remplacé par `az_tech_house_kit`).
- Machine : **30 kits, 0 non conforme**, agrégé conventions = 30 kits. Espace restant :
  **71,5 Mo libres** (≈ 67 kits de plus possibles à 1,06 Mo).
- Portes : tsc OK · eslint 0 erreur · vitest 343 OK · build OK · selftest 15/15.

## Session 2026-12-31 (pochettes kits) — format vendeur + liste des images à générer

- **Format vendeur** (`docs/POCHETTES-KITS.md`) : master PNG 3000×3000 sRGB ≤ 5 Mo +
  web JPG 1500×1500 q90 ≤ 300 Ko, nommés `AZ_<KIT>.png/.jpg` dans
  `03_HARDWARE/OP-1_DRUM_PATCHES/covers/` ; le `.pack.json` référence la pochette
  dans son nouveau champ `cover` (validé comme les sources : relatif, extension image).
- **Fabrique** : `cover` auto-détecté si `covers/<NOM>.jpg` existe ;
  `--covers-list` écrit `covers/POCHETTES-A-GENERER.md` = **la liste des images à
  générer** (31 kits, statut jpg/png présente/manquante).
- **App** : onglet Packs → bouton « Pochette » par pack (IPC `fs:importAsset`,
  copie jailed dans `covers/`, champ `cover` réécrit) + miniature quand présente.
  Vérifié en CDP : 35 boutons pochette rendus, chip OP-1 F:\ 31.
- **31 kits** sur F: (ajout `AZ_FUTURE_HOUSE_KIT`, VFH) : 0 non conforme,
  70,4 Mo libres restants.
- Portes : tsc OK · eslint 0 erreur · vitest 345 OK · build OK · selftest 15/15 · CDP OK.

## Session 2026-12-31 (40 kits alignés) — gamme complète + pochettes documentées

- **40 kits** dans la fabrique, champ `style` sur chaque définition ; +9 styles :
  trance/psy, metal, toms/congas (monde), jazz brushes, salsa/latin-dance, vinyle/crackle,
  orchestral/BO, gospel, glitch/IDM — chacun avec ses familles de pads adaptées
  (boucles en tête là où la matière est en boucles).
- **Tout aligné en même temps** : `--covers-list` écrit la liste des pochettes
  (40 lignes, colonne style, statut ✅/❌ par jpg/png) dans la bibliothèque
  `covers/POCHETTES-A-GENERER.md` **et** la doc de gamme `docs/GAMME-KITS.md`
  (tableau style → kits) dans le dépôt. Format vendeur : `docs/POCHETTES-KITS.md`.
- 40 packs `--apply` + `--check` OK, envoyés sur F: ; ré-analyse : **40 kits,
  0 non conforme, 40/40 à 12,00 s**. Espace restant : **61,2 Mo libres**.
- Portes : tsc OK · eslint 0 erreur · vitest OK (0 échec) · build OK · selftest 15/15.

## Session 2026-12-31 (soir) — pochettes réelles assignées aux kits

- 22 images reçues dans `Desktop/op-1 sond kit/` : **15 vraies pochettes carrées**
  (texte `AZ_*_KIT` dans l'image) converties au format vendeur dans
  `covers/` (JPG 1500×1500 q75–90 ≤ 300 Ko + PNG master carré 2048 px ≤ 5 Mo,
  source native 2048² — un upscale 3000² dépassait les 5 Mo sans ajouter
  d'info, le format vendeur accepte désormais 2048–3000 px) :
  808, hiphop, lofi, house, house2, tech_house, disco, future_house, electro,
  electro_club, techno, techno2, acid, industrial, bass.
- **Exclues (maquettes)** : 4 captures du site « OP-1 SOUND LAB » (groupe
  `afb22…` + `cfa6644…`), `les.png` (sticker pack), `72590…(4)` (doublon
  byte-identique d'industrial), `c01d1c72…` (pochette générique « OP-1 SOUND
  KIT », non conforme au contenu vendeur — AZ_MIX_KIT reste sans pochette).
- Fix fabrique : `--covers-list` faisait `return` avant la boucle → combiné
  à `--apply` il n'écrivait jamais les packs ; il ne return maintenant que
  sans `--apply`/`--check`. Texte du format aligné dans la liste générée.
- Re-génération : **40 packs écrits, 15 avec champ `cover`**, liste
  `POCHETTES-A-GENERER.md` à 15 ✅ jpg / 25 ❌. Machine F: inchangée
  (la pochette est un métadonnée bibliothèque, pas un fichier OP-1).
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (nuit) — pipeline pochettes Drive + 2 nouveaux kits

- **Source des images = Drive** : `G:\Mon Drive\OP-1_DRUM_PATCHES_COVERS`
  (images déjà renommées `AZ_<KIT>.jpg`, 1024²). Nouveau outil
  `tools/sync-pochettes.cjs` (electron natif, `nativeImage`) : convertit au
  format vendeur (JPG 1500×1500 q90→q70 ≤ 300 Ko, PNG master résolution native
  ≤ 5 Mo) et copie dans `covers/`. Enregistré dans le registre OUTILS
  (`desktop/main.cjs`, branche `electron: true` sans ELECTRON_RUN_AS_NODE) →
  bouton « Synchroniser les pochettes (Drive → bibliothèque) ». Chemin Drive
  surchargeable via `RESONANCE_COVERS_DRIVE`.
- **31 pochettes synchronisées** : 24 kits existants recouverts + 7 styles sans
  kit (AFRO, DRILL, REGGAE, SYNTHWAVE, TRAP, PERC, ACOUSTIC) — installées et
  listées dans `POCHETTES-A-GENERER.md` (nouvelle section « sans kit
  correspondant » ajoutée au `--covers-list`).
- **+2 kits** avec matière suffisante : `AZ_PERC_KIT` (24 pads, regex percs,
  PERC_FAMILIES 06_PERCS en tête) et `AZ_ACOUSTIC_KIT` (18 pads, regex
  acoustic/live, ACOUSTIC_FAMILIES). Gamme = **42 kits**. Poussés sur F:
  (`--machine F: --kits …`) ; ré-analyse : **42 kits, 0 non conforme, 42/42 à
  12,00 s**.
- 26 packs avec champ `cover` ; format vendeur : master PNG = résolution
  native (jamais d'upscale), doc `docs/POCHETTES-KITS.md` + section « Source
  des images (Drive) ».
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 11) — convention kit complétée : les 24 pads toujours remplis

- `planKitPlacement` (op1KitPlacement.ts) : après les 6 rôles sur leurs pads
  documentés et le reste de bas en haut, **plus aucun pad ne reste vide** —
  convention firmware : un pad sans son pointe sur la tranche d'un autre pad.
  Le remplissage prend la famille visée par le pad (miroir de
  OP1_DEFAULT_CATEGORIES), en rotation pour répartir. La table des 6 lignes du
  séquenceur reste calculée AVANT le remplissage (elle documente les rôles).
- Résultat : **50/50 kits de la gamme à 24 pads**, `--check` conforme.
  +2 tests (344 au total). Les 2 vieux packs legacy (CYCDH/VDX1) restent à
  12/13 pads — hors gamme, remplacés sur la machine par le purge.
- Portes : tsc OK · eslint 0 erreur · vitest 344/344 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 10) — audit des boucles mal rangées (BPM) : 428 déplacements

- Nouvel outil `tools/audit-boucles.mts` (OUTILS : « Auditer les boucles mal
  rangées ») : pré-filtre par taille, detectBpm (30 s max) + detectLoopVsOneShot.
  Résultat : **378 boucles dans 01_ONE_SHOTS** (ex. kicks « Bassdrums_FX » 5–8 s
  à 98–164 BPM) + one-shots dans 02_LOOPS → **428 déplacements** avec nommage
  AZ_ standard, journal `audit-boucles.journal.ndjson`. Manifeste resynchronisé
  (106 039 fichiers). 50 kits reconstruits conformes.
- Portes : tsc OK · eslint 0 erreur · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 9) — nettoyage place + tri complet de la bibliothèque + audit rangement

- Nouvel outil OUTILS « Nettoyer » (`reception-downloads.mts --clean-only`) :
  archives prouvées reçues (.reception-done) déplacées vers
  `D:\Archives-Sons-Reçues` (**9,6 Go libérés sur C:**), 00_RECEPTION vidée
  des non-audio (**6 Go**) — C: 97 % → 96 %, 22 Go libres. Fix cross-device
  (rename C:→D: = EXDEV → copy+rm) et fix parsing des flags.
- **Tri complet** de la bibliothèque C: (machine-tri --apply, walk complet) :
  ~19 k fichiers au nom d'origine renommés AZ_* — il reste **0 fichier non-AZ**
  dans 01_ONE_SHOTS/02_LOOPS (106 039 sons). Manifeste reconstruit.
- Audit rangement (verifier 280 éch.) : TP ≤ −0,5 dBFS 276/280, type 276/280,
  nom 279/280, non décodables 0. 50 kits reconstruits conformes, 48/50 pochettes.
- Portes : tsc OK · eslint 0 erreur · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 8) — campagne de découpe 2 (17 936 slices de plus)

- `decoupe-loops.mts` : ajout de `--skip N` pour reprendre la campagne là où
  elle s'est arrêtée. Campagne 2 : loops 800→2300 = **1 474 loops → 17 936
  slices triés et rangés** (cumul slices : ~31 000 one-shots dans 01_ONE_SHOTS).
- 50 kits reconstruits conformes. CARTOON SAMPLES.7z toujours verrouillé
  (sync Drive) → repris auto. F: toujours non montée.
- Portes : tsc OK · eslint 0 erreur · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 7) — découpe intelligente des loops en one-shots

- Nouvel outil `tools/decoupe-loops.mts` (OUTILS : « Découper les loops batterie
  en one-shots ») : BPM détecté → grille de temps, sinon onsets d'énergie
  (RMS) ; slices de [onset−10 ms, onset suivant[, 40 ms min, 24 max/loop,
  loops > 30 s ignorés. Sortie 24-bit WAV dans `00_RECEPTION/LOOP_SLICES/`.
- Fix : dossiers de slices préfixés `loop_` (le tri ignore les dossiers `AZ_*`,
  déjà conventionnés) — 800 loops découpés, **8 906 slices triés et rangés**
  dans 01_ONE_SHOTS. Campagne suivante : relancer sans --limit.
- 50 kits reconstruits conformes avec les one-shots de loops.
- Portes : tsc OK · eslint 0 erreur · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 6) — audit chaîne réception→tri→reconnaissance→format + réparation WAV

- Audit des 32 WAV non décodables restants : 31 AIFF + 19 ADPCM 4-bit (RIFF
  codec 2/17) + 1 corrompu. Fix : la réception convertit aussi les
  `.aif/.aiff` et **répare tout .wav que decodeWav refuse** (ffmpeg → WAV 24-bit,
  remplacé après vérification). Résultat : 51 conversions + 19 réparations,
  0 échec sauf 1 fichier corrompu (WU_PI.WAV, laissé de côté).
- Vérificateur (échantillon 280) : **TP ≤ −0,5 dBFS 280/280**, non décodables
  **0/280**, type ok 274/280 (98 %), nom ok 278/280. LUFS sous la cible
  (moy −25) = plafonnement TP prioritaire sur la cible −18 (comportement voulu).
- 50 kits reconstruits conformes après le dernier tri (91 WAV).
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 5) — Drum Samples.zip + Piano 162 reçus et triés (16k sons)

- `Drum Samples.zip` (2,1 Go) et `Ivy Audio - Piano in 162.zip` (6,1 Go) extraits
  puis **12 443 WAV triés** (2 passes) : ~3 000 kicks, ~1 500 snares, 22 piano
  nommés, etc. 16 163 entrées de réception au total au journal.
- Fix réception : set `.reception-done` (noms d'archives traitées) en plus du
  marqueur de date — une archive verrouillée puis déverrouillée a un mtime Drive
  antérieur au marqueur, elle était sautée définitivement. Les archives échouées
  restent sous le marqueur et sont retentées à chaque run.
- `CARTOON SAMPLES.7z` (997 Mo) arrivé 19h51 : toujours verrouillé par le sync
  Drive → sera repris automatiquement au prochain run.
- 50 kits reconstruits conformes (matière très enrichie), 48/50 pochettes.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 4) — outils GAMMA : ffmpeg branché dans la réception + fix WAV extensible

- **ffmpeg localisé** : `<libRoot>/tools/ffmpeg-local/ffmpeg-9.0-essentials_build/bin/ffmpeg.exe`
  (résolution aussi via `FFMPEG_BIN` ou le PATH). `reception-downloads.mts` convertit
  désormais tout le son non-WAV (mp3/flac/ogg/m4a…) en **WAV 24-bit PCM** (taux source
  conservé, pool de 8), source supprimée seulement après conversion vérifiée ;
  extraction des **archives imbriquées** (profondeur 3) en prime. Idempotent.
- **Fix codec** `tools/wav-node.mts` : `decodeWav` accepte WAVE_FORMAT_EXTENSIBLE
  (0xFFFE, SubFormat GUID) — ffmpeg écrit les WAV 24-bit dans ce format, le tri
  les rejetait avant (« codec non PCM »). +3 tests (`wavNodeCodec.test.ts`).
- Résultat : **1 870 mp3 → WAV convertis (0 échec)**, 22 archives imbriquées extraites,
  tri de 1 870 sons (1 701 tonalités reconnues, 810 BPM de boucles) → ~85 SFX combat
  (laser/skratch/boom/sirènes) et voix en plus dans la bibliothèque ; 50 kits
  reconstruits conformes. 66 fichiers non décodables restent en 00_RECEPTION.
- `Drum Samples.zip` (2,1 Go) et `Ivy Audio Piano 162.zip` (6,1 Go) toujours verrouillés
  (sync Drive en cours) → repris auto au prochain run de réception.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 343/343 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 3) — réception des nouveaux téléchargements

- Nouvel outil `tools/reception-downloads.mts` (OUTILS : « Réceptionner les
  téléchargements ») : extrait les archives .zip/.rar/.7z récents de
  ~/Downloads vers `00_RECEPTION/` via 7z, marqueur de dernier run
  (incrémental, idempotent), archives verrouillées/illisibles ignorées et
  retraitées au run suivant.
- Reçu et trié (`machine-tri --from 00_RECEPTION --apply`) : **952 sons rangés**
  (JazzFunkKit 208, pack Acid/Acoustic/Reggae/Xtreme 642, Reggae Sample Pack
  145). 137 WAV non PCM restent en réception (à convertir plus tard).
  `Ivy Audio - Piano in 162.zip` (6,1 Go) ignoré : encore en téléchargement
  (fichier verrouillé) — à retraiter quand le sync Drive sera fini.
- Vérificateur : TP 280/280, type/nom 278/280, 0 non décodable (mêmes scores
  que la baseline).
- **+AZ_REGGAE_KIT** (17 pads, boucles skank/one-drop) — sa pochette Drive
  était déjà là : gamme **50 kits, 48/50 pochettes** (il manque seulement
  GUITAR + PIANO). Orphelines restantes : AFRO, DRILL, TRAP.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (soir 2) — remplacement des kits de base de la machine (ordre n°1)

- Nouveau flag fabrique `--purge-machine` (avec `--machine X:`) : supprime de
  `drum/user` tous les `.aif` qui ne sont pas des kits AZ + leurs conventions,
  en listant chaque suppression ; puis envoie tous les kits AZ (49). Testé sur
  machine factice : purge OK, envoi OK, analyse OK (0 non conforme).
- Nouvel outil OUTILS : « **Remplacer les kits de la machine (purge anciens +
  envoi AZ)** » (fabrique `--machine <op1Root> --purge-machine`), grillé si
  aucune OP-1 détectée. CLI : `npx tsx tools/fabrique-pack-batterie.mts <lib> --machine F: --purge-machine`.
- Note : les kits d'usine `drum_0..7.raw` sont en ROM (firmware), pas sur le
  disque — le purge ne touche qu'au disque `drum/user`. Pas de cap 42 : les
  49 kits tiennent (≈ 52 Mo, F: avait 61,2 Mo libres).
- Machine F: non montée à ce moment-là → à lancer dès que l'OP-1 est en mode
  disk sur GAMMA, puis « Analyser la machine OP-1 » pour vérifier.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (18h30) — 2e vague d'images Drive : 47/49 pochettes

- 19 nouvelles images reçues dans `OP-1_DRUM_PATCHES_COVERS` (BRUSHES, CHIP,
  CLUB, CRACKLE, DANCE, DUB, FUNK, GLITCH, GOSPEL, METAL, ORCHESTRAL, ROCK,
  SALSA, TOMS, TRANCE, VOX, VUB, WORLD + PO/SF en « (1) »).
- `sync-pochettes.cjs` normalise désormais le suffixe ` (n)` ajouté par Drive.
- **47/49 kits couverts** ; il ne manque plus que **AZ_GUITAR_KIT** et
  **AZ_PIANO_KIT** (liste à jour déposée dans le dossier Drive :
  `A-GENERER-POCHETTES.txt`). 4 orphelines sans kit : AFRO, DRILL, REGGAE, TRAP.
- 49 packs `--apply` tout conforme. Machine F: non montée à ce moment-là
  (remplacements faits côté OP-1) → ré-analyse à la prochaine connexion.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (nuit 2) — maximum de kits depuis la bibliothèque (49 kits)

- Scan de la bibliothèque (57 498 fichiers) par mots-clés de style ; +7 kits
  avec matière réelle : **AZ_DUB_KIT** (20 pads, dubby/dubwise), **AZ_SYNTHWAVE_KIT**
  (17 pads, 70s/80s/retro — récupère sa pochette Drive), **AZ_FUNK_KIT** (15),
  **AZ_ROCK_KIT** (24), **AZ_WORLD_KIT** (22), **AZ_GUITAR_KIT** (23),
  **AZ_PIANO_KIT** (20). Gamme = **49 kits**, `--apply` : tout conforme.
- Pochettes : 27/49 couvertes ; 22 ❌ (club, dance, vub, chip, po, sf, vox,
  trance, metal, toms, brushes, salsa, crackle, orchestral, gospel, glitch,
  dub, funk, rock, world, guitar, piano) + 4 reçues sans kit (AFRO, DRILL,
  REGGAE, TRAP — matière insuffisante : reggae=4 one-shots, afro/amapiano=0,
  phonk/drill/trap≈0, footwork=0).
- **Machine F: pleine : 42/42 patches** (cap firmware) — les 7 nouveaux kits
  restent en bibliothèque (produits), à swaper sur la machine sur ordre.
- Loops : 2 883 drum loops + 16 718 mélodiques non slicés ; l'app a déjà
  l'AutoSlicer (découpe par transitoires) — campagne de découpe possible vers
  00_RECEPTION puis tri. 1 kit = 12 s mono 16 bits ≈ 1 Mo.
- Portes : tsc OK · eslint 0 erreur (65 warnings) · vitest 340/340 · build OK · selftest 15/15.

## Session 2026-12-31 (nuit 3) — kits pro : répartition par zones, 24 pads remplis, convention documentée

- `planKitPlacement` remplit maintenant les pads **par zones de familles**
  (kick 1-3, snare 4-5, clap 6-7, hats 8-10, cymbale 11, percs 12-14, 808/basse
  15-16, pad/lead/vocal/fx 17-24) : chaque pad reçoit le meilleur son réel de
  sa famille, famille la plus proche sinon ; l'alias (pad qui pointe sur la
  tranche d'un autre pad) n'est que le dernier recours quand un kit a moins
  de 24 sons distincts. Les 6 lignes du séquenceur (ROLE_PADS) restent mesurées
  et placées avant, la table de convention est calculée avant le remplissage par
  alias.
- **50/50 kits à 24 pads**, `fabrique --check` : tout conforme (12,00 s, APPL/op-1,
  24 marqueurs, sources résolues).
- Nouveau document de référence : `docs/CONVENTION-KITS.md` (format kit, table des
  zones des 24 pads, règles de remplissage, vérification).
- Portes : tsc OK · eslint 0 erreur (55 warnings) · vitest 344/344 · build OK · selftest 15/15.

## Session 2027-01-01 (matin) — placement par zones verrouillé pour TOUS les kits

- `PAD_SUGGESTED_FAMILY` (table des 24 zones) est désormais exportée depuis
  `op1KitPlacement.ts` : c'est la source unique du placement, utilisée par tous
  les chemins de fabrication (CLI `fabrique`, rangement auto de l'app via
  `autoPopulate24Op1Slots`, encodeur de patch) — tous passent par
  `planKitPlacement`.
- +3 tests de verrouillage (« zone convention (locked) ») : la table des 24 zones
  est exacte, chaque pad de rôle `ROLE_PADS` est dans sa zone, et un kit
  synthétique atterrit zone par zone avec 24/24 pads remplis. 347 tests.
- `docs/CONVENTION-KITS.md` : section « Placement unique et obligatoire ».
- Portes : tsc OK · eslint 0 erreur · vitest 347/347 · build OK · selftest 15/15 · fabrique --check 50/50 conformes.

## Session 2026-12-31 (soir) — SIGNAL LAB appliqué, machine intégrée, fenêtres trois colonnes

**Direction artistique.** PR #1 « SIGNAL LAB » lue, validée par l'opérateur et
fusionnée (`be0675a`) : charte DA-01 + manuel design system + catalogue
pochettes AZ. Appliquée par lots, chaque lot commité et vérifié :

- `b160ec7` UI-01 : tokens centralisés dans `src/index.css` (`:root` —
  surfaces ivoire, rôles, familles de données DS §2.3, écran de mesure
  DS §2.2) ; IBM Plex Sans/Mono embarquée (`src/assets/fonts/`, OFL) ;
  passe scriptée hex→`var(--token)` sur 26 fichiers (~1 400 occurrences) ;
  `pixel-btn/pixel-box` deviennent des commandes à bords fins.
- `5cd1b0b` UI-03 : onde = écran de mesure (palette `signal-lab` par défaut
  dans `waveform/themes.ts`, les 5 historiques en options) ; TimbreMap =
  planche claire ; MiniWaveform = familles DS ; audioAnalyzer = tons display.
  **Piège : le canvas ne résout pas `var()` — couleurs réelles en hex.**
- `20bbdb8` UI-02 : hiérarchie du bandeau (Importer primaire graphite,
  Ranger secondaire, Pack batterie orange machine, libellés français),
  table 11 px, plancher 10 px partout.
- `1659a4c` UI-04 : clavier moteur (états de jeu bleu focus, touches
  ivoire et feutre bordeaux conservés, textes lisibles).
- `0159ac9` UI-05 : Studio Kits — familles de données, aperçu composite en
  écran de mesure, pads sans halo. `OP1_KEY_COLORS` (op1Composite) laissé à
  l'agent kits (couleurs embarquées dans les .pack.json).
- `8ee5cb2` UI-06 : enregistreur (oscilloscope écran de mesure).
- `b9f1e69` : suite corrigée (le test 2D attendait l'ancien hex violet) et
  `docs/STYLE.md` = référentiel appliqué.

**Machine.** `eb437a6` : pont IPC `op1:storage` (statfs + poids de chaque
.aif de `drum/user`) exposé par le preload ; `op1Store` transporte le
stockage avec le polling 5 s ; vue jauge dans l'onglet packs + puce « libres »
dans le pied. MIDI : `useMidiInput` branché dans le studio kits
(C1..B2 → pads 1..24) — vérifié en direct, l'OP-1 était détectée.

**Fenêtres trois colonnes.** `6b71ac9` : `KitBrowserColumn` partagé
(pochettes, recherche, tri A→Z/Z→A, écoute 12 s, envoi machine côté drum) ;
studio kits = sons/éditeur/kits ; page moteurs = colonne sons nouvelle
(recherche, écoute, entrée des moteurs de transformation via `activeSample`)
+ rail moteurs + panneau/clavier + kits. L'éditeur central n'a pas bougé.

**Recette de la session.** Suite 39/39 sur l'app installée (`RESONANCE_EXE`
surchageable pour tester `win-unpacked`), vitest 343→**347** (l'agent kits a
ajouté 4 tests de placement), tsc 0, eslint 0 erreur (55 warnings),
audit-visuel **0 contraste sous WCAG AA**, capture ≈ 75 % clair (cible DA).
Vérification du tri en lecture seule (`verifier-tri` sur 280 sons : noms
279/280, 0 indécodable, réception vide).

**Coordination.** L'agent kits a travaillé en parallèle (boucles mal rangées,
kits batterie pro, placement par zones — 3 commits poussés fin de session) ;
ses `git add` larges ont embarqué deux retouches en cours (bénin). Ses
fichiers : decoupe-loops, audit-boucles, reception-downloads, op1Composite,
op1KitPlacement, op1QuickKit, fabrique-*, desktop/main.cjs (menu Outils).

## Session 2027-01-01 (matin 2) — kits corrigés et audités un par un (50/50 conformes)

- **Famille déclarée prioritaire** : le dossier trié de la bibliothèque donne le
  type du son (01_KICKS, 02_SNARES, 03_HATS, 04_CLAPS, 05_CYMBALS, 06_PERCS,
  02_BASS_808, 03_MELODIC, 04_VOCALS, 05_FX_TEXTURES, loops) → `planOp1Slots`
  transmet toujours cette famille à `planKitPlacement`, même quand le buffer est
  mesuré (la mesure seule classe mal certains one-shots : charleston « médium
  bruité », bongo « grave-médium »). Chaque rôle est repioché dans la famille de
  son propre pad si le choix global dérape (tom = perc sur pad 12, jamais une
  2e grosse caisse).
- **Convention livrée = pads de rôles** (kick=1, snare=4, clap=6, chat=8, ohat=10,
  tom=12) dès que le pad est rempli, preuve mesurée sur la tranche du pad —
  même règle dans `planKitPlacement` et `kitConventionFromSlices` (CLI, app,
  encodeur alignés).
- **Audit kit par kit** : nouveau `tools/audit-kits-zones.mts` (aussi dans OUTILS :
  « Auditer les kits un par un ») — 24 pads remplis, sources existentes, zone de
  chaque pad, rôles == pads documentés, pochette. Résultat : **50/50 kits de la
  gamme conformes** ; les 4 anciens hors gamme (CYCDH/MINIMAL/VDX1/VENGE) listés,
  purgés au transfert. Rapport JSON : `RAPPORT-AUDIT-KITS-2027-01-01.json`.
- Portes : tsc OK · eslint 0 erreur · vitest 347/347 · build OK · selftest 15/15 · fabrique --check 50/50.

- Correction lint (no-explicit-any) dans audit-kits-zones.mts — 0 erreur.

## Session 2027-01-01 (après-midi) — correctifs Git intégrés + filtre têtes silencieuses

- Fetch + intégration de `origin/main` (9206a34, doc packs officiels aeoner) puis
  merge de `fix/resonance-tri-2027-01-01` (9db86d5), `fix/resonance-quality-2027-01-01`
  (695fee1, conflit doc CONVENTION-KITS résolu en gardant les deux sections) et
  `docs/convention-drumkits-pro-2027-01-01` (bba363e). Aucun push.
- Le nouveau contrôle qualité `inspectOp1Kit` (branche quality) flaguait 2 kits
  (DISCO, VOX) : des sources « reverse » de 10 s tronquées à ~0,5 s dans le budget
  12 s → tête silencieuse. Correction : la fabrique écarte d'emblée les sources
  dont la tête (0,6 s) est sous le seuil → rebuild : **50/50 conformes**.
- Portes : tsc OK · eslint 0 erreur · vitest 389/389 (43 fichiers) · build OK ·
  selftest 15/15 · fabrique --check 50/50 · audit kits 50/50 conformes.
- Note : l'autre session de ce clone a des fichiers non commités en cours
  (op1SynthPatch*, SynthKitBuilderModal…) — laissés tels quels.

## Session 2027-01-01 (matin) — Studio Synth : le jumeau sampler du Studio Kits

Les 25 patches aeoner (OP-1_SYNTH_PATCHES) ont livré leur format : AIFC
« sowt » (PCM 16 bits **petit-boutiste**), 264 596 frames stéréo (~6,00 s,
le budget mémoire du sampler Field), chunk APPL « op-1 » + JSON complété
d'espaces à exactement 1 024 octets. Mesuré sur 25/25 fichiers.

- `src/services/op1SynthPatch.ts` : encodeur/décodeur du format (JSON
  adsr/knobs/base_freq/fx/lfo, plage 0..32 767) + calage au budget
  (`fitSynthFrames`). 12 tests unitaires, dont la structure octet par
  octet — un patch fabriqué fait exactement 1 059 532 octets comme un
  aeoner. `tools/verif-aeoner-parse.mts` relit les 25 officiels : 25/25.
- `SynthKitBuilderModal` : trois colonnes (base de sons avec recherche et
  écoute / éditeur : note mesurée → base_freq, budget 6 s, nom / patches
  existants écoutables et envoyables). Bouton header « Pack synthèse ».
  KitBrowserColumn gagne des libellés optionnels (patches vs kits).
- Envoi machine : `op1:sendSynthPatch` écrit dans `synth/` (même jail
  dispositif que drum/user). Enregistrement bibliothèque dans
  03_HARDWARE/OP-1_SYNTH_PATCHES.
- Vérifié en conditions réelles (CDP) : mesure D3 147 Hz sur un snap
  SKOGSFIOL, fabrication + écriture disque, relecture du fichier par le
  parseur — conforme aeoner. Suite app : 40/40 (nouveau test Pack
  synthèse ; le dossier MOTEURS se rouvre s'il était replié, état
  localStorage persistant).
- Portes : vitest 389/389 · tsc 0 · eslint 0 erreur · installée sur la
  machine. Doc intégrée : bloc OP-1 SYNTH PATCH BUILDER dans l'AIDE.

(Complément) MIDI dans le Studio Synth : le clavier de la machine joue le
patch à la hauteur — la note pressée transpose le son depuis sa note
mesurée (base D3 vérifié en direct, OP-1 connectée). Le buffer du patch
est mis en cache à la sélection : écoute et MIDI instantanés. Ligne
d'état visible dans l'éditeur, même esprit que le Studio Kits.
