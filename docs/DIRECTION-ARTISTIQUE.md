# RESONANCE — Direction artistique et design d'interface

**DA-01 · 31 décembre 2026 · proposition de référence à valider**  
**Concept : SIGNAL LAB — l'instrument de bureau.**  
Périmètre : Resonance (gestionnaire de samples, atelier DSP, moteurs, kits hardware et bibliothèque de packs). Base auditée : [`bd25a1d`](https://github.com/propann/resonance/tree/bd25a1ddcbaa577c744bf77854a7278e20726072). Ce document est une charte de conception, pas une livraison de fonctionnalités. Aucun changement de code, de données audio, de fonctionnement matériel ou de marque légale n'est prescrit pour ce lot documentaire.

### Compléments opératoires

- [Manuel du design system SIGNAL LAB](DESIGN-SYSTEM-SIGNAL-LAB.md) : couleurs détaillées, composants et états, dimensions, animation du signal et des interactions, critères de maquettes et de recette.
- [Catalogue graphique AZ et illustrations](DA-POCHETTES-AZ.md) : dix familles de couleurs, briefs individuels des 50 kits, gabarits, listes de dessins et règles de production.

### Coordination des agents — état au 31/12/2026, fin de journée

- **Style actuel sur main** : [STYLE.md au SHA `4e36c0f`](https://github.com/propann/resonance/blob/4e36c0fa92b339ce53b1a8a0c575a141dcc5f49b/docs/STYLE.md). Station sombre/pixel, Cascadia Mono, accent cyan ; les corrections de lisibilité sont déjà dans le code de cette branche. Il ne faut ni les annuler ni présenter cette base comme une réalisation de SIGNAL LAB.
- **Cible artistique proposée** : le présent dossier (ivoire, graphite, bleu de sélection, orange d'action). Il reste à valider visuellement. Les deux chartes ne doivent pas être appliquées simultanément comme consignes concurrentes. Tant que la cible n'est pas retenue, le style actuel reste la référence pour les corrections fonctionnelles.
- Conserver les acquis de main : [audit de lisibilité](https://github.com/propann/resonance/blob/4e36c0fa92b339ce53b1a8a0c575a141dcc5f49b/tools/audit-visuel.mjs), [inventaire des couleurs](https://github.com/propann/resonance/blob/4e36c0fa92b339ce53b1a8a0c575a141dcc5f49b/tools/audit-couleurs.mjs), et contrôles de l'application installée décrits dans [CONTINUATION.md](https://github.com/propann/resonance/blob/4e36c0fa92b339ce53b1a8a0c575a141dcc5f49b/docs/CONTINUATION.md). Les résultats de tests rapportés ne certifient pas encore l'accessibilité de notre future charte.
- **Première recette visuelle à préparer** : Bibliothèque de samples, avant/après au même jeu de données et à la même densité. Comparer à 1440 × 900 et 1280 × 720, avec états sélection/focus, lecture et analyse absente. Repérer le dossier, le sample, Écouter et l'action suivante. Capturer l'existant sur un SHA identifié ; marquer explicitement la cible comme maquette. Utiliser uniquement des données fictives ou une capture expurgée.
- Une fois la comparaison validée, harmoniser les documents de référence dans un lot distinct. À ce stade : documentation et étude visuelle seulement, aucune modification du moteur audio, des dossiers, des kits, des actions, des raccourcis ni du code en cours sur main.

## 1. Intention

Resonance doit évoquer une station de travail audio de précision que l'on aurait envie de laisser ouverte toute la journée : un instrument de laboratoire lumineux, composé de panneaux sérigraphiés, d'un écran de mesure et de commandes mécaniques lisibles. Un outil professionnel, pas un site e-commerce, pas une console cyberpunk, pas un émulateur de l'OP-1. L'identité propre de Resonance doit être reconnaissable quel que soit le matériel de destination.

**Trois ingrédients, une seule grammaire :**

1. 70 % « planche d'ingénierie » : papier ivoire, graphite, alignements, repères, nomenclature, composants simples.
2. 20 % « instrument » : écran de signal sombre, potentiomètres et graduations, valeurs numériques, témoins utiles.
3. 10 % « collection musicale » : pochettes AZ, bleu/vert/orange, cassettes et matières analogiques. La richesse appartient aux contenus, pas au chrome de l'application.

Le côté rétro est porté par les objets, la sérigraphie et les visuels des kits. L'ergonomie, elle, est moderne : lecture immédiate, gestes précis, clavier, densité ajustable, états explicites. Le mot RESONANCE reste le seul nom de l'application. « SIGNAL LAB » est le nom interne de cette direction, éventuellement une signature éditoriale ; ce n'est pas un renommage.

## 2. Lecture des dix références transmises

Observations visuelles réalisées sur les images du 31/12, pas sur des produits ou interfaces opérationnels. Les noms/indications présents dans ces maquettes ne sont pas des données techniques certifiées. Les images originales restent dans leur espace source ; aucun fichier graphique n'est dupliqué dans le dépôt public dans ce lot.

| Ref | Image identifiable | Ce qui fonctionne | Transposition Resonance | À écarter |
|---|---|---|---|---|
| R01 | AZ_HIPHOP_KIT, drum machine + magnétophone à bobines, beige (2048²) | Gravure technique, gros titre noir, grille fine, compteurs, deux objets très concrets | Pochette Hip-hop, illustrations du parcours de fabrication, repères angulaires | Faux VU/code de mesure, grand fond quadrillé derrière une table |
| R02 | AZ_LOFI_KIT, cassette blanche sur fond saumon (2048²) | Chaleur, plastique, patine légère, cyan désaturé, lignes et cercle dans la cassette | Capsule Lo-fi : papier corail, objets analogiques, couverture très identifiable | Gradient rose et usure sur les formulaires et contrôles métier |
| R03 | AZ_TECH_HOUSE_KIT, abstraction géométrique noir/orange (2048²) | Précision, grille, cercles, arcs, traits et une seule couleur d'action | Motif directeur du système ; graphes, contrôles et icône de marque originale | Confondre pictogramme illustratif et véritable réglage |
| R04 | OP-1 Sound Lab / Compatibility & Install Guide (2048×1152) | Hiérarchie nette, quatre étapes illustrées, tableaux de spécifications, écran noir | Guide local « Préparer → Vérifier → Transférer → Contrôler » ; fiches hardware | Copier les modes, raccourcis ou limites écrits dans la maquette sans source |
| R05 | Fiche Analog Crunch avec lecteur, specs, clavier coloré (2048×1152) | Lien entre pochette, écoute, données et mapping sur une fiche unique | Fiche pack locale : visuel carré, audition réelle, mesures et mapping vérifié | Prix/achat, prétention « testé » non prouvée, noms de notes fictifs |
| R06 | All Sound Kits, grille de six pochettes (2048×1152) | Catalogue discipliné, mêmes proportions, titres courts, filtre et aperçu | Vue Packs avec cartes/listes ; filtres et action Écouter cohérents | Une galerie géante pour des centaines de milliers de samples |
| R07 | Free Lab Starter Pack, carte verte et écran de signal (2048×1152) | Contraste blanc/noir, bénéfice immédiatement lisible, identifiant KIT 00 | État vide pédagogique, exemple de pack local, panneau de validation | Collecte email, carte bancaire, mentions de licence/compatibilité inventées |
| R08 | OP-1 SOUND KIT, quatre encodeurs bleu/vert/blanc/orange (2048²) | Famille de commandes visuellement cohérente, ring + index, couleur parcimonieuse | Grammaire des encodeurs et repères de paramètres ; accent neutre + trois familles | Reproduire le logo quatre points, la façade ou la marque TE comme identité Resonance |
| R09 | Raw Sounds for OP-1 OG, landing et rack de quatre encodeurs (2048×1152) | Démonstration du fonctionnement par l'objet, colonnes claires, séparation signal/contenus | Écran d'accueil si aucun dossier, documentation, aperçu condensé du rack | Hero géant dans l'espace de production ; panier, promesses « 100% » |
| R10 | les.png, stickers cassette/vinyle/boîte à rythmes/radio/casque (1536×2048) | Dessin semi-vectoriel chaleureux, contours francs, perspective 3/4, support bois/crème, objets évocateurs | Illustrations d'accueil, catégories de packs, aides, pages éditoriales | Découper ces objets en boutons fonctionnels, utiliser les textes générés illisibles |

**Décision de synthèse :** R03 + R08 définissent la grammaire, R04/R05/R06/R09 définissent l'organisation de l'information, R01/R02/R10 définissent le langage des illustrations et de la gamme AZ. R07 propose un bon traitement d'un état guidé. Le mélange n'est pas une moyenne de toutes les couleurs : la structure reste sobre, les images conservent leur personnalité.

## 3. État de Resonance avant cette direction (lecture du dépôt)

L'application est une station de bureau Electron/React 19/Vite/Tailwind 4, local-first. Le [README](../README.md), le [manuel](../DOCS.md), l'[audit du 31/12](AUDIT-2026-12-31.md) et la [roadmap](ROADMAP.md) décrivent des travaux de simplification récents. Ils font foi pour le périmètre métier ; leurs chiffres et essais sont rapportés par leurs auteurs, pas rejoués dans cette mission.

| Zone | Constat dans le code au SHA audit | Décision DA |
|---|---|---|
| Coque | [App.tsx](../src/App.tsx) : barre menu, Header, Sidebar, zone centrale onde/table OU carte timbrale, AtelierColumn, modales communes | Préserver ce poste à trois zones et ses séparateurs redimensionnables ; ne pas refaire l'architecture |
| Identité | [index.css](../src/index.css) : fond #070709, texte #EDEDEE, focus #00F0FF, classes pixel-box/pixel-btn avec contours 2 px et ombres à angle droit | Basculer vers matériau clair, bords fins, presse tactile discrète et focus bleu accessible ; ne pas remettre de police pixel |
| Haut | [Header](../src/components/Header.tsx) : logo, transport, recherche, dossier, OP-1, IMPORTER, RANGER, PACK BATTERIE, Outils ; [AppMenuBar](../src/components/AppMenuBar.tsx) | Un bandeau de travail, une action primaire contextuelle ; abandon du dégradé cyan/violet et des étiquettes 7–9 px ; conserver les actions |
| Navigation | [Sidebar](../src/components/Sidebar.tsx) : Bibliothèque/Carte, Dossiers, Types, Pads, Clés, filtres | Arborescence sérigraphiée, filtres actifs lisibles et effaçables ; pas un festival d'onglets colorés |
| Table | [SampleTable](../src/components/SampleTable.tsx), [SampleRow](../src/components/SampleRow.tsx), [ColumnHeader](../src/components/ColumnHeader.tsx) : lignes fenêtrées, colonnes redimensionnables, lecture, nom, type, KEY/BPM, genre, LUFS, actions | Table dense au cœur du travail ; mini-ondes cohérentes, chiffres lisibles, état sélection/favori/lecture distincts ; préserver la virtualisation |
| Analyse | [WaveformCanvas](../src/components/WaveformCanvas.tsx), [themes.ts](../src/components/waveform/themes.ts) : onde, spectrogramme, 3 bandes, pitch, VU, playhead, zones/slices/fades/volume, cinq palettes | Écran sombre « instrument » sur la coque claire ; une palette par défaut, modes spécialisés derrière un contrôle ; préserver toute la géométrie des gestes |
| Carte | [TimbreMap](../src/components/TimbreMap.tsx) : axes centroïde spectral logarithmique et plage dynamique, points par type, halos, zoom/pan, sélection | Planche d'essai quadrillée, points sans halo permanent, axes et limites explicités ; ne pas promettre un algorithme de similarité qui n'existe pas |
| Atelier | [AtelierColumn](../src/components/AtelierColumn.tsx), [RackModulePanel](../src/rack/RackModulePanel.tsx) : moteurs/effets/patches/arpège/séquenceur, rack temps réel, boutons rendu/écoute | Chaîne ordonnée, modules sobres, knobs avec valeurs, état bypass/actif lisible ; l'atelier reste à droite et ouvert selon le besoin |
| Moteurs | [EnginesPage](../src/components/EnginesPage.tsx), EngineKeyboard, WASM Plaits/Rings/Clouds/Elements | Fiches de modules homogènes, clavier et présélections ; badge chargé/non disponible réel, jamais d'icône « vivant » factice |
| Kits | [Op1KitBuilderModal](../src/components/Op1KitBuilderModal.tsx) : éditeur 24 pads, multi-kits ZIP, packs .pack.json, guide ; aperçu et envoi | Éditeur de kit dédié + bibliothèque Packs visuelle ; scinder les écrans sans multiplier les systèmes, différencier recette de données et fichier produit |
| Fenêtres | [Modal](../src/components/Modal.tsx) : conteneur commun avec accent, titre, boutons ; [AppModals](../src/components/AppModals.tsx) | Réutiliser la coque commune ; un seul contenu focal, pas de cadres indépendants façon dashboard |
| Redimensionnement | [useResizablePanels](../src/hooks/useResizablePanels.ts) : mémorisation locale (280 px, 300 px, 175 px par défaut pour gauche/droite/onde) | Préserver les préférences et la correction des bornes ; le centre doit rester prioritaire quand la fenêtre rétrécit |
| Visuels | [bannière](../assets/banniere.svg), [logo](../public/resonance-logo.png), icône installateur et [POCHETTES-KITS](POCHETTES-KITS.md) | Conserver ces fichiers et préparer l'évolution en maquette, sans remplacement automatique |

Il y a un décalage entre la nouvelle inspiration et la peau actuelle. Il ne faut pas revenir sur les simplifications métier : la seule entrée de curation, le dossier de travail, les modules réels, la bibliothèque et les exports ont plus de valeur que toute imitation d'un matériel. Le chantier futur doit modifier le langage visuel autour de ces fonctions.

## 4. Benchmark : références vérifiées et décisions

Consultation des sources primaires le 31/12/2026. Aucune copie de leur UI, de leurs assets ou de leur code n'est incluse.

| Référence | Ce qui mérite d'être étudié | Règle retenue |
|---|---|---|
| [Dieter Rams / Vitsœ — principes du design](https://www.vitsoe.com/us/about/good-design), [Design Museum — Rams](https://designmuseum.org/designers/dieter-rams) | Matériau, ordre, lisibilité, contraste de panneaux, détails nécessaires plutôt que décor continu | Enlever ce qui ne sert pas au geste ; blanc matière, noir lisible ; numéros et repères jouent le rôle d'une sérigraphie |
| [Teenage Engineering — OP-1 original, overview](https://teenage.engineering/products/op-1/original/overview), [layout](https://teenage.engineering/guides/op-1/original/layout) | Commandes groupées, encodeurs différenciés, écran dédié au contexte | Couleur liée à la fonction ; symbole et valeur associés ; ne pas reprendre leur façade, marque ou mapping comme universel |
| [Ableton Live — navigateur](https://www.ableton.com/fr/live-manual/12/working-with-the-browser/) | Écouter les fichiers dans le navigateur, passer de l'un à l'autre au clavier, voir une onde avant usage | Sélection, écoute et recherche doivent rester fluides, sans ouverture de fenêtre par sample |
| [Sononym — interface](https://www.sononym.net/docs/manual/user-interface/), [résultats](https://www.sononym.net/docs/manual/search-results/) | Panneaux rétractables, résultats tabulaires, aperçu du sample, configuration des colonnes et hauteur des rangées | Une vraie table de travail, pas des cartes pour chaque fichier ; mode compact et table loupe |
| [XLN XO — présentation](https://www.xlnaudio.com/products/xo/), [interface](https://support.xlnaudio.com/hc/en-us/articles/16920363887645-Interface-Overview) | Espace visuel pour explorer par le son et filtrer, audition près de la carte | Même sélection entre carte et table ; distinguer la carte de mesures existante d'une recherche de similarité |
| [Kilohearts Phase Plant](https://kilohearts.com/docs/phase_plant), [Snap Heap](https://kilohearts.com/docs/snap_heap) | Chaîne/modulation lisible par modules, paramètres groupés et contrôles au plus près | Rack par cartes compactes fondées sur les types réels du moteur ; aucun faux câblage, pas de modulation décorative |
| [TE — EP-133 hardware](https://teenage.engineering/guides/ep-133/hardware-overview), [OP-1 Drum mode](https://teenage.engineering/guides/op-1/original/drum-mode) | Les destinations n'ont pas la même surface de commande ni la même logique de sample | Cible claire dès l'entrée du builder ; représentation adaptée au matériel, pas un clavier universel pour tout |
| [Carbon — data table](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines) | Alignement/densité homogènes, priorité donnée aux données | Largeur du centre prioritaire ; rangées régulières et colonnes configurables |
| [Apple — couleur](https://developer.apple.com/design/human-interface-guidelines/color), [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Couleur complémentaire aux libellés, contraste, focus, cibles accessibles | Statut jamais uniquement chromatique, clavier et zoom inclus dans la recette |

Ce benchmark justifie la forme proposée, pas un nouveau périmètre fonctionnel. Pas de DAW multipiste, boutique, cloud, IA, nouveau format ou effet audio ajouté par le simple fait d'apparaître dans une référence.

## 5. Identité visuelle

### 5.1 Marque

- Wordmark : RESONANCE en capitale semibold/bold, légèrement espacé (0,035 em), noir graphite. Petit sous-titre possible « SAMPLE WORKSTATION », jamais un badge de certification.
- Signe à concevoir : deux anneaux concentriques interrompus par une impulsion, une marque centrale et deux graduations. Lisible à 16, 24, 32, 48, 128, 256 px ; version une couleur. C'est une proposition de dessin à valider, pas le logo actuel.
- Signature éditoriale facultative : « 01 // Bibliothèque », « 02 // Atelier », « 03 // Kits » sur documentation/maquettes. Les titres fonctionnels sont sobres et en français normal. Ne pas numéroter chaque petit bouton.
- Sur la coque, pas d'animation permanente du logo. Le repère d'activité est celui de la lecture ou du traitement réellement en cours.

### 5.2 Palette principale : ATELIER CLAIR (par défaut)

Les hex ci-dessous sont **des choix de conception**, pas des prélèvements prétendument exacts des JPEG. Désaturer l'interface et réserver les accents saturés aux visuels.

| Rôle | Valeur sRGB | Usage |
|---|---|---|
| Paper | #F5F2E9 | fond général ivoire |
| Panel | #FCFAF4 | surface éditable, table, cartes |
| Rail | #E9E5DB | navigation, bandeau, surface secondaire |
| Ink | #202321 | texte, titres, actions primaires |
| Secondary | #595D59 | texte secondaire, légendes |
| Line | #C8C5BA | séparations purement décoratives |
| Control line | #85877E | contours nécessaires à identifier un contrôle |
| Selection blue | #005CAA | sélection, focus, liens et données actives |
| Blue tint | #DFEDF9 | sélection douce, avec bord + libellé |
| Success green | #127044 | état vérifié, prêt ou résultat réussi |
| Green tint | #E0F2E7 | fond d'état réussi |
| Orange | #B84608 | action hardware ou édition engagée ; sombre pour texte |
| Orange tint | #FBE8D9 | préparation/export en contexte |
| Warning | #825604 | attention, limite, vérification à effectuer |
| Error | #A22D2E | erreur, écrêtage, opération destructive |
| Accent art | #1684DB, #14985B, #F26B21 | boutons dessinés, pochettes, diagrammes ; pas de petits textes sans contrôle du contraste |
| Display | #191F21 | écran de mesure, onde et analyse |
| Display secondary | #B2C3C0 | axes, graduations, état technique |
| Signal | #64D9BC | onde réelle sur Display |
| Marker | #FF9A4D | playhead, limites de sélection et marqueurs actifs sur Display |
| blanc de commande | #FCFAF4 | valeur neutre avec contour graphite |

Vérification mathématique (contraste relatif sRGB, couleurs solides, arrondi) : Ink/Paper 14,17:1 ; Secondary/Paper 5,98 ; Blue/Paper 6,03 ; Green/Paper 5,47 ; Orange/Paper 4,79 ; Error/Paper 6,36 ; Control line/Paper 3,25. Signal/Display 9,68 ; Marker/Display 7,93. Ink/Accent blue et Ink/Accent green n'atteignent pas 4,5 : ces couleurs vives ne doivent donc pas servir de fond à des légendes courantes. Les contrastes sont à recontrôler avec la composition réelle et la taille de police.

**Règle chromatique :** bleu = sélection/interaction ; vert = résultat réussi (avec coche et texte) ; orange = action liée au kit ou à l'édition ; rouge = problème et destruction ; ambre = attention. Les rôles fonctionnels ne changent pas avec le module. Dans l'encodeur, la couleur peut distinguer les groupes de paramètres ; label/unité restent obligatoires et priorité au sens. Une famille de sons peut être colorée, mais toujours identifiée par son nom et éventuellement un motif distinct. Aucun état exclusivement rouge/vert.

### 5.3 Écran de mesure

L’écran noir n'est pas un second design system : c'est une surface fonctionnelle dans le panneau clair.

- Graphite presque noir, grille de mesure réelle en traits fins 1 px, traits d'onde stables, chiffres monospace. Ligne zéro, unité d'axe et durée réelle.
- Une onde = trace issue du buffer audio, pas une illustration encodée comme exemple. Lecture en cours = tête orange ; zone = remplissage translucide léger + limites solides ; marqueurs numérotés.
- Spectrogramme avec échelle et palette lisibles, mode à la demande ; pitch/F0, basses/médiums/aigus, VU restent des couches distinctes. Pas de glow autour de chaque point, pas de dégradé décoratif qui masque le signal.
- Valeurs hors mesure : « — » / « analyse en attente » avec raison, pas de 0 inventé. Pas d'animation en pause. Le rendu ne doit pas introduire de latence audio.
- Les palettes historiques restent des options possibles, isolées à l'analyse ; on ne les propage pas à la coque. Prévoir une comparaison clair/sombre de toutes les couches avant de modifier leur rendu.

### 5.4 Variante SESSION NUIT (ultérieure, même système)

Ne pas livrer deux architectures graphiques en parallèle. Valider Atelier clair, puis une variante nocturne à tokens identiques : fond #202421, panel #292E2B, rail #252A27, texte #F5F2E9, secondaire #C0C6BD, séparation #626A63, contour contrôle #828B82, bleu #85C4FB, vert #8AD8AA, orange #FFAE72, rouge #FF9F9F, ambre #FBCD76, écran #111716. Sur le panel nocturne, ratios calculés : texte 12,34, secondaire 7,93, bleu 7,43, vert 8,21, orange 7,60, rouge 7,05, ambre 9,27, contour 3,92. Pas de néon de retour, pas d'ombres violettes ; respect d'une préférence utilisateur explicite. Aucun thème n'est implanté par ce document.

### 5.5 Typographie

Famille proposée : **IBM Plex Sans + IBM Plex Mono**, disponible sous OFL ([dépôt IBM](https://github.com/IBM/plex), [licence Sans](https://github.com/IBM/plex/blob/master/packages/plex-sans/LICENSE.txt)). Leur caractère technique mais humain s'accorde au bois, au plastique et à la grille. Ne pas charger une police distante : installation dans le paquet local, version et licence vérifiées, fallback Segoe UI/Arial et Cascadia Mono/Consolas. Conserver les accents, unités, symboles musicaux et noms de fichiers.

| Niveau | px / interligne | Poids / particularité |
|---|---|---|
| Titre éditorial ou accueil | 32/38 | 600–700, pas dans toutes les vues |
| Titre de page | 22/28 | 600 |
| Titre de panneau | 16/22 | 600 |
| Navigation et corps | 14/20 | 400–500 |
| Bouton / table | 13/18 | 500–600 selon fonction |
| Métadonnée | 12/16 | 400–500, texte secondaire contrasté |
| Mesure / timecode | 13/18 Mono | chiffres tabulaires, alignés à droite |
| Grande mesure (BPM, temps, gain) | 24/28 Mono | 500 |
| Marquage décoratif | 10/14 | sans information essentielle |

Pas de micro-textes 7–9 px, de pixel font ni d'uppercase généralisée. Abréviations techniques et noms de fichiers conservés. Unités explicites : ms, s, Hz, kHz, dB, dBFS, LUFS, BPM, bit ; virgule locale dans labels FR, ne pas modifier la valeur métier.

### 5.6 Forme, matière, iconographie

- Échelle d'espacement 4/8/12/16/24/32 px ; marges 12–16 px du workspace ; composants 4–6 px de rayon, cartes 8 px, fenêtres 8–12 px. Pas d'îlots arrondis partout.
- Traits à 1 px ; ombre légère seulement sur flottants et commandes matérielles (1–2 px, sans glow). Les groupes de réglages sont séparés par des lignes, non par des doubles boîtes.
- Grille éditoriale 24 ou 32 px de pas, croix d'enregistrement et repères sur les couvertures et pages de guide. À l'intérieur d'une table ou d'un formulaire : fond plein. Sur un graphe : grille issue de l'échelle, jamais le quadrillage marketing.
- Icônes : Lucide déjà présent, trait 1,5–2 px, 16 px standard et 20 px action forte. Icône + texte pour actions importantes ; tooltip accessible et nom explicite pour les seules icônes. Les pictogrammes graphiques de matériel sont des illustrations, pas des commandes.
- Boutons type instrument : surface papier ou graphite, position pressée lisible par couleur/relief 1 px, aucune animation flash/clignotement décorative. Durées hover/focus 100–150 ms max ; respecter réduction des mouvements.
- Le logo, les futurs glyphes, les repères circulaires et les diagrammes doivent être originaux. Les éléments d'illustration R01/R02/R10 constituent une famille éditoriale, pas une réplique photoréaliste des appareils tiers.

## 6. Composition de l'application (ordinateur d'abord)

Le centre est le plan de travail ; les côtés guident et préparent. Les outils ne sont pas dispersés dans des cartes publicitaires.

```text
┌─────────────────────────────────────────────────────────────────────────────────┐
│ RESONANCE      Fichier  Édition  Audio/DSP  Hardware  Vue  Aide                 │
├─────────────────────────────────────────────────────────────────────────────────┤
│ Dossier actif · état     ⏮ ▶ ⏭  nom en lecture      Recherche             Importer│
│                          (transport global)       Ranger · Packs · Outils     │
├─────────────────┬──────────────────────────────────────────┬───────────────────┤
│ 01 Bibliothèque │ SAMPLE ACTIF  nom · format · note · BPM    │ 02 Atelier        │
│ Dossiers  Types │ ┌──────────────────────────────────────┐ │ Entrée → Modules  │
│ Pads      Clés  │ │ écran graphite · onde / mesures      │ │ Gain  · Filtre    │
│ ▾ 00 Réception  │ │ signal réel, sélection, temps, VU    │ │ Effets ...        │
│ ▾ 01 One-shots  │ └──────────────────────────────────────┘ │ Patches           │
│   ▸ Drums       │ Zone · Découpe · Fondus · Affichage      │ Moteurs           │
│ ▸ 02 Loops     ├──────────────────────────────────────────┤ Arpège / 16 pas    │
│ ▸ 03 Hardware  │ Résultats / Carte timbrale    filtres ×    │                   │
│ Filtres actifs  │ ▶ onde   Nom       Type   Note/BPM  LUFS  │   Écouter · Rendre│
│                 │ ... table fenêtrée, rangées lisibles ... │                   │
├─────────────────┴──────────────────────────────────────────┴───────────────────┤
│ Local · dossier · N visibles / N total · tâches réelles · OP-1 : non détectée  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

Schéma de priorité, pas une maquette finale pixel pour pixel. Les appellations visibles sont indicatives ; les commandes réellement existantes restent accessibles. Aucun compteur n'est hardcodé.

- Référence de maquette : 1440×900 à 100 %, menu 28–32 px, bandeau 56–64 px, statut 28 px. Gauche 240–260 px, droite 300–320 px, centre le reste (≈ 830–880 px), séparateurs de prise 8 px. Onde 220–260 px, réglable ; table prend tout l'espace vertical restant. Pas de marge de site vitrine autour de l'app.
- Conserver le redimensionnement et la mémorisation existants ; les valeurs documentées sont des cibles de nouveaux defaults, pas ordre d'écraser les préférences enregistrées. Prise souris + clavier, double-clic de réinitialisation si cohérent avec l'existant.
- À 1280×720, garder les trois zones avec centre min 540 px ; si les préférences ne le permettent plus, réduire/masquer un côté à la demande sans perte de sélection. À 1024×768, Atelier escamotable à droite et navigation gauche compactable, pas de chevauchement ni scroll horizontal de toute la fenêtre. Table seule peut scroller horizontalement. À 200 % de zoom, commandes et dialogues doivent rester atteignables.
- Abandon des gros heroes dans l'app. Une page de bienvenue est un état vide, pas une barrière avant d'accéder au dossier. Le fond quadrillé des maquettes appartient à cette aide, aux couvertures ou aux graphiques, pas à tout le logiciel.
- Le bandeau doit tenir sans étiquettes microscopiques : si la place manque, déplacer les actions secondaires dans un menu libellé. Transport principal toujours visible ; la barre d'édition de l'onde traite zone/zoom/slice, elle ne devient pas un deuxième transport indépendant.

## 7. Spécification des écrans

### 7.1 Bibliothèque — écran principal

But : trier à l'oreille et trouver un son rapidement, même avec des dizaines de milliers de fichiers.

- Gauche : arborescence des vrais dossiers (00_RECEPTION, 01_ONE_SHOTS, 02_LOOPS, 03_HARDWARE, etc.), compteurs fiables, état dossier indisponible distinct du dossier vide. Onglets Dossiers/Types/Pads/Clés à libellés simples ; un filet bleu suffit pour l'actif. Raccourcis favoris et filtres actifs avec « Effacer ».
- Centre : nom du sample non tronqué si possible, petit chemin secondaire, bande format/mesures, onde sélectionnée, table dense. Garder colonnes existantes et ordre pilotable ; option de masquage/tri/réinitialisation proposée pour petites largeurs. Pas de colonnes imaginaires.
- Rangée confortable 36–40 px : lecture 28–32 px, onde 100–144×24 px, nom prend l'espace, type chip discret, note/BPM, genre, LUFS, outils. Compact 28–32 px avec cibles ≥24 px ; ne pas réduire sous le lisible. Valeurs numériques alignées, unités cohérentes. Sélection : bande bleue + fond bleu pâle + focus ; maintenant en lecture : symbole ▶ avec label ; favoris : étoile remplie ; sélection multiple : coche. Les états coexistent.
- Après recherche/tri, conserver la sélection si encore visible et retrouver le sample courant ; si filtré, état explicite plutôt qu'une action sur un autre fichier. Ne pas déplacer/supprimer automatiquement un sample en changeant de vue.
- À grande bibliothèque, préserver le fenêtrage actuel : aucune image par ligne inutile ni waveform complète décodée pour chaque résultat ; miniature déjà calculée/état de chargement, lazy si nécessaire, surlignage léger. La galerie est réservée aux packs, pas aux WAV.

### 7.2 Carte timbrale

Alternative à la table, pas un autre produit. Axe X : centroïde spectral (Hz, échelle logarithmique selon code) ; axe Y : plage dynamique (dB). Montrer les valeurs réelles et avertir lorsque les données sont absentes/estimées. Le code actuel applique des valeurs de repli aux absences ; un changement de traitement de ces absences serait un sujet fonctionnel séparé, à ne pas masquer comme mesure. Points mats, légende lisible, couleur + type, marqueur sélectionné cerclé, tooltip avec nom et mesures. Zoom/pan/reset ; choix Table / Carte conserve filtre et sample. Pas de promesse de similarité IA ni de nuages « intelligents » non démontrés.

### 7.3 Onde, mesures et Slicer

Grand écran noir encadré par le matériau clair. Rangée supérieure : nom, durée, caractéristiques et indicateurs mesurés. Graphe central : signal, temps, zone, marqueurs actifs, gain envelope. Rangée contextuelle : sélection, découper, fondus, inversion, boucle, snap selon fonctions réellement raccordées. Les modes existants (spectre, pitch, 3 bandes, VU) vivent dans « Affichage » avec légende. Distinguer visuellement lecture, édition et export.

Le Slicer présente les tranches numérotées avec durée et état, leur sélection sur l'onde et l'action réellement disponible (écouter, extraire, envoyer au builder). Écoute et extraction ne sont pas la même opération. Ne jamais redessiner un indice, arrondi ou axe au détriment de la précision. Changements de rendu testés sur silence, court, long, mono, stéréo, sélection, zoom et zéro crossing. Aucune notification fleurie ou animation qui recouvre une poignée.

### 7.4 Atelier DSP et moteurs

- Colonne droite : Entrée sélectionnée ou moteur, chaîne ordonnée haut→bas avec petites flèches visuelles uniquement si l'ordre correspond au routing réel. Barre supérieure « Atelier » + état sample/moteur ; groupes pliables Moteurs, Effets, Patches, Arpégiateur, Séquenceur. Garder le rack temps réel.
- Bloc module : en-tête type + nom, active/bypass (texte et icône), déplacer/retirer, paramètres et unités. Knob 32–48 px pour valeur continue, arc 270° à indice net, label sous/sur côté, édition clavier/numerique si supportée. Slider pour un réglage où la comparaison horizontale est meilleure ; ne pas transformer chaque input en potentiomètre. Aucun geste caché ; valeurs par défaut et reset explicite. Modulation/bypass seulement si réel.
- Modules mêmes dimensions et densité, couleur limitée à l'activité ou à la famille. Panneau de sortie : VU réel, écouter/stop, rendre dans un nouveau sample. État « aucun signal » si entrée absente. Pas de lecture sonore automatique à l'ouverture.
- Page moteurs : une famille visuelle par moteur existant, titre/description, modèles lisibles, réglages, clavier. Préserver le chargement à la demande et distinguer « prêt », « chargement », « erreur », « non disponible ». Modèles muets/non compilés non présentés comme opérationnels. Un processeur (ex. traitement de sample) n'est pas un synthé jouable si le moteur ne le permet pas.
- Arpège/séquenceur : grille 16 pas proche de R03, état actif fond/contour, tête de lecture réelle, pas sélectionné distinct de pas joué, tempo lu du vrai moteur. Ne pas ajouter de pas ou fonctionnalité fictifs.

### 7.5 Kits OP-1 et export EP-133

La fabrication de kits est le point de rencontre entre le plan technique (R04/R05) et l'instrument. Conserver les deux cibles et les flux existants : séparer clairement destinations, préparation, rendu et transfert.

```text
┌ STUDIO KITS ─────── cible [OP-1 OG / Field si qualifié / EP-133] ─── statut ┐
│ Éditeur | Génération multi-kits | Packs locaux | Guide                      │
├ Bibliothèque des sons ─┬ Aperçu du composite / durée / jauge réelle ───────┤
│ recherche, filtre, ▶   │ [trace avec 24 marqueurs OP-1 si kit drum OG]      │
│ source et durée        ├ Clavier / pads selon destination ─────────────────┤
│ glisser ou assigner    │ [01][02]...[24] · rôles et état par pad            │
│                       │ Détail du pad sélectionné (nom, pitch etc.)       │
├───────────────────────┴────────────────────────────────────────────────────┤
│ Enregistrer recette       Vérifier / produire fichier      Envoyer*        │
└──────────────────────── *uniquement cible supportée et connectée ─────────┘
```

- OP-1 OG : représentation de 24 tranches/pads avec numéros 01–24, rôle et nom réellement assignés. La limite OG drum 12 s est documentée par TE ; la jauge doit mesurer le composite, signaler surplus et unités. Ne pas recopier le faux clavier/noms de notes de R05. Le placement vient de `op1KitPlacement` et de la convention mesurée, pas d'une palette générique. Kick/snare/hats etc. restent distinguables par code/rôle, pas seulement la couleur. La lecture met en évidence le pad joué ; glisser-déposer conserve une alternative clavier/bouton.
- EP-133 : langage de grille de douze pads par groupe si la destination le requiert, mais ne pas simuler un projet .ppak ni un transfert USB qui n'existe pas. L'export actuel décrit des WAV numérotés pour le Sample Tool ; l'écran distingue « fichiers prêts » de « envoyés ». Field : badge distinct avec règles réellement prises en charge ; ne pas déduire la capacité du Field de celle de l'OG.
- États de pack distincts : recette .pack.json (références), rendu .aif/WAV produit, contrôles calculés, export local, transfert confirmé, lecture matérielle vérifiée. « OK structure » n'est jamais « testé sur la machine ». La roadmap indique une qualification hardware à poursuivre ; les images d'inspiration ne sont pas une preuve.
- Aperçu du composite reproduit les données effectivement préparées. Pour le pack déjà existant, l'action d'écoute et celle d'envoi ne partagent pas un libellé ambigu ; si indisponible, expliquer la condition. Confirmation claire avant tout transfert/écrasement. Le guide présente des étapes et spécifications issues du profil réel du dispositif, jamais les raccourcis inventés d'une maquette.

### 7.6 Packs : une vraie collection AZ

C'est le seul espace où la pochette prend de la place. Le stock existe déjà : [GAMME-KITS.md](GAMME-KITS.md) décrit une gamme de 50 kits et [POCHETTES-KITS.md](POCHETTES-KITS.md) définit leurs exports. La dernière ligne de ce second document cite encore 40 ; comptage à refaire depuis le manifeste réel, jamais figé dans l'UI. Cette DA ne retouche aucun fichier de la bibliothèque.

- Vue Galerie 2–4 colonnes selon largeur, cartes avec carré de couverture, titre lisible, identifiant stable AZ_*, type/format, nombre de pads et durée si connu, Écouter, statut. Au moins 4 cartes visibles sur un écran large si la largeur permet 240–280 px par carte, sinon réduire le nombre de colonnes. Alternative Liste compacte et tri/filtres réels. Fiche détaillée à côté de la galerie ou dans un panneau : couverture ≈ 260 px, lecteur avec vraie onde, spécifications, mapping et actions créer/exporter/envoyer. Réserver grande illustration à la fiche, pas de couverture 500 px pour chaque ligne.
- Format actuel des masters : PNG carré en résolution native sRGB ≤5 Mo (3000² uniquement si natif), aperçu JPG 1500² qualité 90 cible ≤300 Ko, même nom que kit, champ cover relatif. Conserver le [contrat des pochettes](POCHETTES-KITS.md) ; si une source ne permet pas la taille cible, pas de suréchantillonnage artificiel. Pour la galerie, miniature locale légère dérivée du JPG sans modifier master. Placeholder graphique original (anneau + identifiant texte) lorsque couverture absente, pas d'image chargée en ligne.
- Familles artistiques : Hip-hop/Lo-fi = sable, corail, bleu-gris, cassette/magnéto/vinyle ; Tech-house/techno/acid = crème et noir, orange ponctuel, grille, traces et géométrie ; électro/chiptune/glitch = bleu technique, cellules, modulations en escalier, formes originales ; organique/jazz/acoustique/world = papier chaud, vert mousse, dessin d'instrument ; ambient/FX/industriel = graphite, vert signal, ondes et plans techniques. Ces familles concernent les **pochettes**, pas les boutons de l'interface ; elles se déclinent sur les 50 noms existants sans inventer des sons.
- Gabarit de pochette : zone de sécurité 8 % des bords, identifiant du kit en haut ou bas, titre principal sur 1–3 lignes, une illustration centrale ou abstraction, une grille/annotation discrète, 2–3 couleurs fortes max. Lisibilité à 64/128 px ; même structure, caractère propre à chaque style ; texte ajouté proprement, pas de pseudo-glyphes générés. Éviter les logos et les visuels d'appareils tiers non autorisés. Les images fournies sont une référence, non une autorisation de republier tout leur contenu.
- Pour toute future image : masters et dérivés organisés suivant la convention existante, source/licence/provenance et statut documentés. Les stickers R10 peuvent inspirer des illustrations d'aide : isoler les objets, fond transparent vérifié, pas de halo sale ni texte généré. En interface, une illustration a une fonction (état vide, guide, catégorie), pas un rôle purement encombrant.
- Aucun panier, compte commercial, paiement, prix, formulaire d'email, ni assertion de licence (« royalty free ») issue des maquettes. Resonance est d'abord un atelier local ; une boutique serait un projet distinct.

### 7.7 Curateur, traitements et fenêtres secondaires

Une porte d'entrée : IMPORTER ou réception automatique via le dossier. Le curateur montre le lot en cours, progression réelle et analyse/rangement, succès/ignorés/erreurs avec raisons et journal. Ne pas bloquer toute la bibliothèque si l'opération existante est en arrière-plan. Les autres fenêtres (conversion, renommage, déduplication, enregistreur, patches, documentation) adoptent le même Modal, une action principale localisée et un résumé de l'effet sur les fichiers. Les actions destructives sont isolées ; montrer la sélection et la conséquence, pas un bouton rouge adjacent à Play.

Guide : étapes numérotées, schémas sobres, limites et sources, raccourcis réels. Dashboard de développeur/benchmark : données et statut honnêtes, accès secondaire (Outils/Aide). Pas de faux résultat de mesure ni de fonction démonstrative présentée comme production.

## 8. Langage des composants et des états

| Composant | Norme visuelle proposée |
|---|---|
| Bouton primaire | graphite sur papier (texte ivoire), 36 px haut, libellé verbe ; une action dominante par zone |
| Secondaire / toolbar | surface claire, contour contrôle, texte graphite ; hauteur et alignement communs |
| Action de destination | orange foncé ou contour orange, mention explicite de la cible |
| Icône seule | zone ≥28×28 px, tooltip et nom accessible, plus grande en touch |
| Input/search | 36 px, texte 14 px, label ou nom accessible distinct du placeholder, focus bleu 2 px |
| Onglet | repère bleu et soulignement 2 px + poids ; autres neutres ; pas de dégradé |
| Badge état | symbole + texte court ; ex. ✓ Vérifié, ! À vérifier, × Échec, ○ Non détecté, … En cours |
| Chip filtre | bouton compact à bord fin, action × accessible, valeurs supprimables ; compteur/filtres cohérents |
| Knob | cercle sobre, index, valeur + unité, état focus ; pas de vis 3D photographiques ni de graduations sans signification |
| Pad / step | rectangle ou touche selon cible, numéro stable, libellé ; état assigné, sélectionné, lecture, vide distincts |
| Jauge/VU | graduations et unité, valeur mesurée, seuil explicitement documenté ; rouge réservé au dépassement |
| Splitter | ligne fine, hitbox 8 px ou davantage, affordance focus et action clavier |
| Modal | même cadre, titre/interruption explicites, fond atténué sans blur coûteux, footer d'actions, échap/focus restauré |
| Toast | durée raisonnable et message explicite ; erreur durable consultable dans le journal ; pas uniquement une animation |

Accessibilité cible : WCAG 2.2 AA dans les contrôles web Electron, donc contraste texte normal ≥4,5:1 et gros texte ≥3:1, éléments graphiques essentiels et indications nécessaires ≥3:1 ; cibles ≥24×24 CSS px ou espacement conforme, viser 28–36 en desktop / 44 si tactile. Focus clavier visible et non caché par les barres, sélection indépendante du focus, labels de champ et erreurs proches du contrôle. Vérifier 100/125/150/200 % et usage sans souris. Ces critères sont des objectifs à tester, pas une certification.

**Interaction :** ni un état sélectionné ni une préécoute ne doit déclencher une écriture. Une action longue donne une progression vraie, un détail et l'état final ; possibilité d'annulation seulement si réellement supportée. Éviter les doubles clics déclenchant deux opérations. Un bouton non disponible indique pourquoi. Une fenêtre fermée ne perd pas arbitrairement un travail. Aucun accès réseau, micro, MIDI ou matériel ajouté par la refonte.

## 9. Passage à l'implémentation (ordre proposé, aucun code maintenant)

| Lot futur | Objectif | Périmètre autorisé à l'étape correspondante |
|---|---|---|
| DA-00 | Charte et validation par l'opérateur (ce fichier) | Documentation uniquement |
| DA-01 | Deux maquettes de référence 1440×900 : Bibliothèque et Studio Kits ; une déclinaison plus étroite | Visuels non exécutables, tokens documentés ; validation avant code |
| UI-01 | Socle : palette, typographie locale, boutons, inputs, états, modales/splitters, trois zones | Présentation des composants partagés ; conserver stores/handlers et tous les IDs utiles aux recettes |
| UI-02 | Bibliothèque, table et bandeau ; vérification clavier / grande bibliothèque | App, Header, Sidebar, SampleTable, SampleRow, ColumnHeader et MiniWaveform, pas le pipeline DSP |
| UI-03 | Onde et carte ; protocoles de rendu et interactions | WaveformCanvas, thèmes/couches, TimbreMap ; ne pas mélanger refonte et modification des maths ou du moteur |
| UI-04 | Atelier et moteurs | RackModulePanel, AtelierColumn, EnginesPage, EngineKeyboard ; aucun changement audio |
| UI-05 | Studio Kits et Packs + guide | Présentation du builder/pack et vérification des actions existantes, pas de nouveaux encodeurs/format/transport |
| UI-06 | États vides/curateur et finitions ; Session Nuit si souhaitée | Harmonisation, captures, accessibilité et qualification desktop |

Un lot à la fois, depuis une base Git fraîche ; documenter les exceptions et un rapport visuel par lot. Les changements métier identifiés (ex. lien kit rapide/studio, vrai hardware, performances) restent dans la roadmap métier et ne sont pas déguisés en refonte graphique.

## 10. Checklist de recette future (à passer avant de déclarer l'UI finalisée)

- [ ] Captures avant/après, mêmes données de test autorisées, dimensions identiques : 1440×900, 1280×720, 1024×768, zoom 125/150/200 %. Windows et au moins Linux/macOS si disponibles ; indiquer ce qui n'a pas été vérifié.
- [ ] Dossier absent, dossier présent, liste vide, beaucoup de samples, filtre sans résultat, sélection multiple, lecture, pause, chargement, erreur. Tous les contrôles accessibles au clavier, sans élément masqué ; labels et contrastes contrôlés sur fond réel.
- [ ] Table fenêtrée, recherche et raccourcis existants sans régression ; lier Table / Carte à la même sélection et restituer les tailles de panneaux.
- [ ] Onde et couches : zoom, repères, gain envelope, sélection, fondus, écoute, tranches, VU, précision conservée. Le moteur, les buffers, les transformations et les exports ne changent pas pendant un relooking.
- [ ] Atelier : chargement moteurs, bypass et paramètres, arpège, séquenceur, rendu et patches existants. Écouter un résultat autorisé lorsque le test l'exige, jamais télécharger un morceau de référence.
- [ ] Builder : 24 pads OG, durée et mapping réels, recette vs fichier rendu, pack local avec/sans pochette, export EP-133, machine absente/présente ; tout essai de transfert réel sous contrôle opérateur et sauvegarde appropriée.
- [ ] Curateur et opérations locales : mêmes chemins, manifeste, protections de fichiers, aucun upload/déplacement parasite. Erreur accessible après fin du traitement.
- [ ] Non-régression : `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, recettes desktop existantes (avec fixtures et accord pour la machine). Les chiffres de l'audit précédent sont un repère, pas le résultat de cette mission.
- [ ] No go : textes de mesure inventés, bouton sans handler, rôle couleur seul, police distante, halo continu, décor sur onde, faux badge matériel, source audio/données écrasée, ou image non autorisée introduite.

### Consigne courte à transmettre aux agents

Lire ce document, [ROADMAP.md](ROADMAP.md), [DOCS.md](../DOCS.md) et l'audit courant avant toute intervention. L'identité cible est **Resonance SIGNAL LAB : coque ivoire/graphite, écran de signal sombre, accents bleu/vert/orange, formes d'instrument compactes.** L'application reste un atelier local, table/onde au centre, navigation à gauche, rack à droite. Les illustrations AZ riches restent dans les packs et les guides. Concevoir de vrais composants réutilisables, pas des écrans promotionnels. Ne pas remplacer un handler, changer un calcul DSP, ajouter une fonctionnalité inexistante, ni réduire la lisibilité pour imiter un appareil physique. Valider les maquettes avant le premier lot de code.

**Fin du lot documentaire.** Les références et les dimensions sont une proposition de travail, la future mise en œuvre nécessite sa propre validation visuelle et fonctionnelle.
