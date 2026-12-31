# Audit de l'interface SIGNAL LAB — 1er janvier 2027

**Base vérifiée : [main, `8cf0b6adbbf824281a2df94cc21a2e706ab15cef`](https://github.com/propann/resonance/tree/8cf0b6adbbf824281a2df94cc21a2e706ab15cef).** Audit indépendant de l'existant, sans modification de l'application. La [charte](DIRECTION-ARTISTIQUE.md) a été fusionnée (PR #1) et les lots UI-01 à UI-06 sont effectivement présents. [STYLE.md](STYLE.md) est désormais le référentiel d'implémentation. Ce rapport complète le bilan Vibe ; il ne remet pas en cause les tests précédents.

## Verdict

Le changement visuel est réussi : panneaux clairs, séparation de l'écran de mesure, polices locales, colonne atelier et navigation cohérente. L'application commence à avoir une identité. **La priorité n'est plus de recolorer : garantir que l'état affiché représente bien le signal et que les actions sont accessibles.** Les bugs P0/P1 ci-dessous concernent des parcours normaux de bibliothèque, notamment une bibliothèque réouverte depuis son manifeste.

### Méthode et périmètre

- Clone isolé du SHA exact, `npm ci --ignore-scripts` avec cache temporaire, `npm run typecheck`, `npm test` : **347/347**, 37 fichiers ; `npm run build` réussi. Aucun changement de code ni de dépendance du dépôt.
- Chromium headless, application web Vite réelle, tailles 1440×900, 1280×720 et 1080×680 (minimum Electron déclaré à 1080×680). Lecture du DOM, clics sur les contrôles, Tab/Échap/flèche, captures. Une fixture de **36 entrées de manifeste synthétiques**, noms AUDIT_*, métadonnées 44,1 kHz, pas de PCM chargé. Les entrées sont injectées dans le store existant de développement via hydrateManifestEntries : aucun contenu sonore personnel, pas de fichiers audio provenant d'un tiers. Le contrôle positif de montage est une impulsion originale unique en mémoire, pas de musique.
- Les fenêtres secondaires ont été ouvertes via le store UI, sans effectuer de conversion réelle sur disque, de suppression, d'enregistrement micro, d'écriture sur bibliothèque ou de transfert matériel. Le ZIP vide a été reproduit exclusivement en mémoire dans un test Node. 0 exception JavaScript de page lors des deux parcours réussis. Pas un test complet Electron installé, MIDI/USB ou performances de la bibliothèque réelle.
- Captures de la vraie interface web (non des maquettes), optimisées en PNG indexé, dans [audits/2027-01-01](audits/2027-01-01/). Les cas et méthodes sont volontairement reproductibles sans la collection privée de l'opérateur. Résultats bruts expurgés : [mesures UI](audits/2027-01-01/mesures-ui.json), [recette ciblée](audits/2027-01-01/recette-ciblee.json).

## 1. Défauts à traiter avant tout nouvel embellissement

| ID | Urgence | Écran | Preuve |
|---|---|---|---|
| UI-A01 | P0 | Studio Drum Kit OP-1 | 24 pads avec noms, zéro PCM, 12 s de silence et export AIF activé |
| UI-A02 | P0 | Conversion par lot | 3 entrées sans buffer → progression 3/3, ZIP valide de 22 octets mais 0 fichier |
| UI-A03 | P1 | Bibliothèque | Défilement horizontal dissocie en-tête et lignes |
| UI-A04 | P1 | Moteurs | Entrée de la colonne sons sélectionnée mais non chargée, transformation dépend du buffer |
| UI-A05 | P1 | Clavier | Flèche bas sur curseur moteur change le sample de la bibliothèque, valeur du paramètre inchangée |
| UI-A06 | P1 | Fenêtres | Focus reste derrière, Tab accède à la bibliothèque malgré fenêtre modale, aucun nom accessible |
| UI-A07 | P1 | Carte timbrale | 36 mesures absentes, 36 points fictivement superposés à 2000 Hz / 10 dB |
| UI-A08 | P1 | Mesures | RMS absent rendu comme -14 dB, caractère 0 parasite, bandeau 48 kHz fixe vs 44,1 kHz sélection |
| UI-A09 | P1 | Adaptation fenêtres | Table trop étroite ; pack batterie déborde à 1080 px, moteur central 328 px et curseurs se chevauchent |
| UI-A10 | P2 | Cohérence visuelle | Rôles d'état et de données mélangés ; texte graphite sur boutons saturés insuffisamment contrasté |
| UI-A11 | P2 | Socle et audit | Ancien fond, fontes distantes et alpha `var(...)66` ; audit des contrastes incomplet |
| UI-A12 | P2 | États et langage | État non chargé, vide, en erreur, en lecture : distinctions à achever et vocabulaire uniformiser |

## 2. Bibliothèque, navigation et table

![Bibliothèque à 1440×900, jeu fictif](audits/2027-01-01/02-bibliotheque-fixture-1440.png)

**À préserver** : architecture stable, virtualisation 36 px/lignes, tri, colonnes ajustables, raccourcis documentés, filtres et arborescence. Le fond ivoire avec affichage graphite est cohérent. Pas besoin de remplacer toute la table.

### UI-A03 — en-tête et corps désynchronisés (observé)

À 1440×900 : largeur interne 822 px, en-tête 1000 px et lignes 1004 px. Après défilement horizontal vers la droite : corps `scrollLeft=182`, en-tête `0`. La colonne NOM apparaît sous ONDE ; le titre outillage reste hors champ. Voir [capture du décalage](audits/2027-01-01/03-table-decalee-1440.png). Source [SampleTable.tsx L69–88](../src/components/SampleTable.tsx#L69-L88), [L251–253 et L339–343](../src/components/SampleTable.tsx#L251-L253). Le bord sélectionné ajoute aussi 4 px à la première rangée (constat DOM : 1004 au lieu de 1000).

**Correction attendue** : un seul scroll horizontal ou synchronisation bidirectionnelle sans boucle, largeur identique y compris bande de sélection (inset, pas de décalage) et scrollbar verticale. Conserver la virtualisation et les tailles mémorisées. Vérifier 0→182→0 et aller-retour sélection/tri, alignement des huit colonnes à ±1 px. Un clic sur la bonne action doit viser le bon sample.

### UI-A09 — réduire la concurrence de largeur

| Fenêtre | Largeur du centre | Table interne | Hauteur lignes |
|---|---:|---:|---:|
| 1440×900 | 844 | 822 | 407 |
| 1280×720 | 684 | 662 | 191 |
| 1080×680 | 484 | 462 | 151 |

Les panneaux latéraux démarrent à 280 + 300 px, et le maximum mémorisé (520 + 560) peut consommer 1080 px à lui seul. Les limites actuelles sont individuelles, non liées à la largeur de fenêtre ; `readStored` accepte des nombres invalides sans validation. Source [useResizablePanels.ts L7–27, L50–110](../src/hooks/useResizablePanels.ts#L7-L27), [App.tsx L741–852](../src/App.tsx#L741-L852), [sampleTableColumns.ts L19–39](../src/components/sampleTableColumns.ts#L19-L39). Largeur minimale totale des colonnes : 620 px. À 1080, le bouton Pack batterie déborde ; l'entrée Outils n'est plus à portée sur la capture. À 1280, seulement cinq rangées de 36 px environ dans le corps.

![Bibliothèque à 1080×680](audits/2027-01-01/05-bibliotheque-1080.png)

Préconisations : réduire le bandeau en priorité (logo compact, champs flexibles, actions secondaires dans menu accessible), rendre les deux panneaux escamotables, conserver dimensions par profil et les borner à l'espace disponible. Centre minimum utile à définir (≥620 px si toutes les colonnes minimales visibles). La hauteur d'onde doit réellement respecter le réglage sans repousser les lignes ; un mode compact 160–180 px et la priorité à 8–10 rangées à 720 px. À faible largeur replier d'abord l'atelier, pas les actions. Une zone de prise fixe (pas de changement largeur au survol), accessible au clavier avec role separator/valeur et remise à zéro. [Splitter.tsx L16–32](../src/components/Splitter.tsx#L16-L32). Recette : tailles 1440/1280/1080, zoom 125 %, sauvegarde tailles maximales et invalides, pas de contrôle inaccessible. Aucun besoin d'inventer une version mobile ; 1024 px est une cible web secondaire à distinguer du minimum Electron.

### UI-A08 — informations vraies avant décoration

Dans la fixture issue de `hydrateManifestEntries`, aucune mesure RMS/LUFS ; l'UI montre pourtant `-14 dB 0` dans chaque rangée. [libraryManifest.ts L76–82](../src/services/libraryManifest.ts#L76-L82) fournit des zéros ; [SampleRow.tsx L180–192](../src/components/SampleRow.tsx#L180-L192) remplace RMS falsy par -14 et rend un 0 via `lufs && ...`. Le bandeau [Header.tsx L88–90](../src/components/Header.tsx#L88-L90) inscrit « 48kHz » même lorsque l'onde indique 44100 Hz. Ce n'est pas une preuve de qualité audio. Distinguer « non analysé », « en cours », « mesuré (dBFS / LUFS) », « indisponible ». Zéro mesuré reste valide, silence réel possède son état. Taux de source, de lecture et d'export sont distincts : valeur effective ou libellé de la cible. Les mini-ondes montrent actuellement un tiret si buffer absent, bon point ; le nom de l'état doit le confirmer au survol et aux technologies d'assistance. Valeurs et unités restent lisibles. Un sample non analysé ne peut pas obtenir un badge « conforme ».

## 3. Studio Drum Kit, export et moteurs : vérité de l'audio

![Studio, 24 noms mais kit sans son](audits/2027-01-01/06-studio-kits-1440.png)

### UI-A01 — critique : remplissage apparent et silence

Dans le studio réel, la fixture comporte 36 entrées de manifeste sans PCM en mémoire. Les 24 pads sont nommés, l'aperçu a 12 s de fenêtres, et « kit sans son » apparaît en petit ; « Exporter Patch OP-1 (.AIF) » reste activé. Reproduction en mémoire à partir des fonctions réelles :

| Contrôle | Résultat |
|---|---:|
| Nombre de pads avec sampleItem | 24 |
| Pads avec buffer réellement chargé | 0 |
| Durée du composite | 12 s |
| Crête absolue mesurée | 0 |
| Contrôle positif : un pad avec impulsion originale, crête | 0,402078 |
| Bouton export AIF | Actif (non cliqué) |

Source : [AppModals.tsx L151–159](../src/components/AppModals.tsx#L151-L159) donne les métadonnées brutes, [Op1KitBuilderModal.tsx L151–179](../src/components/Op1KitBuilderModal.tsx#L151-L179) initialise et compile, [op1Composite.ts L124–128, L288–324](../src/services/op1Composite.ts#L124-L128) prévoit explicitement des fenêtres silencieuses et ne résout pas les sources disque à ce stade. [Op1KitBuilderModal.tsx L1790–1818](../src/components/Op1KitBuilderModal.tsx#L1790-L1818) conditionne l'export à l'existence du buffer, pas à l'état des pads ni à la qualité de son. **Ce test ne lit ni ne qualifie la collection réelle ni un pack déjà sauvegardé** : le chemin pack de données sait résoudre des sources via `op1PackTransfer`, et ne doit pas être confondu avec l'éditeur.

Correction : centraliser un résolveur audio à la demande (ID → cache → source bibliothèque autorisée → décodage) ; l'utiliser uniquement sur les sons utiles, pas sur les 280k+ entrées. Montrer par pad « vide », « source sélectionnée », « chargement », « prête », « erreur ». Afficher clairement « N/24 prêts », durée réelle et résultats de convention. Ne pas laisser sortir un kit vide ou un kit involontairement incomplet ; les silences créatifs intentionnels demandent un état explicite et ne sont pas assimilés à une erreur de chargement. Respecter **le placement par familles verrouillé** et les sources : ne pas modifier la convention firmware pour résoudre un problème de chargement. Recette : 24 sources fictives effectivement disponibles → 24 chargées et 24 fenêtres vérifiées ; une source absente ou invalide → cause visible, prêt/partiel exact et export bloqué selon règle ; cache, changements rapides, répétition, annulation et retour depuis manifeste. Ne jamais modifier les fichiers originaux de l'utilisateur.

### UI-A02 — critique : conversion annoncée terminée, ZIP vide

Test Node réel de `processBatchConvert` avec 3 entrées de manifeste sans audioBuffer, paramètres WAV : progression 1/3, 2/3, 3/3, ZIP **22 octets**, liste des fichiers **[]** (relecture JSZip). Aucun ZIP téléchargé, aucune écriture audio. [BatchConverterModal.tsx L39–59](../src/components/BatchConverterModal.tsx#L39-L59) déclare ensuite la conversion terminée ; [audioConverter.ts L383–417](../src/services/audioConverter.ts#L383-L417) compte le passage avant d'ignorer les buffers absents. Auditer également EP-133 et export WAV multiple (même motif d'ignorance des buffers). La sélection filtrée n'est pas une preuve de conversion.

![Dialogue convertisseur](audits/2027-01-01/10-batchConverter-1440.png)

Correction : résolution bornée des fichiers, distinguer traités/convertis/ignorés/échoués, ne pas annoncer un succès vide, prévisualiser destination + noms et DSP, signaler vrai format et taux. Un lot de 3 valides + 1 invalide produit 3 fichiers lisibles et 1 motif d'échec. Pas d'export partiel silencieux ; choix explicite de récupérer les sorties valides. Labels de formulaire liés à leurs champs.

### UI-A04 — la nouvelle colonne Moteurs ne charge pas les sons disque

[EnginesPage.tsx L69–73, L159–173, L319–324](../src/components/EnginesPage.tsx#L69-L73) prend `samples.find` brut et joue seulement si audioBuffer présent. L'App charge actuellement la sélection principale à la demande dans son cache [App.tsx L150–184](../src/App.tsx#L150-L184), pas la sélection locale du moteur. Fixture : sélectionner AUDIT_hihat_3.wav dans Moteurs change le libellé Entrée, mais l'ID bibliothèque reste AUDIT_snare_2.wav et 0 buffer est chargé. Ce n'est pas une preuve de dysfonctionnement DSP des modules. Le raccorder au résolveur A01, tests de lecture et transformation sur un buffer original de test ; sélection et écoute distinctes, chargement/erreur affichés. Pas de rendu de synthé payant ou de transfert matériel dans ce lot.

![Moteurs à 1440](audits/2027-01-01/08-moteurs-1440.png)

À 1440, la composition a en réalité quatre régions : sons 240, rail moteurs 224, édition et kits 288. À 1080, le panneau réglages n'a que 328 px et les valeurs/labels des curseurs se recouvrent ([capture](audits/2027-01-01/09-moteurs-1080.png)). Garder les 3 zones de travail conceptuelles : **sources** à gauche, moteur sélectionné + modèles + clavier au centre, bibliothèque kits à droite. Intégrer le choix du moteur au centre sous forme de sélecteur compact ou dans le rail gauche, escamoter le rail kits à faible largeur. Affichage d'une à deux colonnes de paramètres selon espace disponible ; clavier reste visible et notes/contrôles ne se chevauchent pas. Les curseurs sont fonctionnels : pas de faux potentiomètre graphique qui perd les gestes ou la valeur.

## 4. Clavier, modales et carte

### UI-A05 — clavier global et notes locales en concurrence

Reproduction réelle : ouvrir Moteurs/Plaits, donner le focus au premier range à 0,50, presser Flèche bas. Valeur avant/après 0,50 ; sélection bibliothèque kick_1 → snare_2. [useKeyboardShortcuts.ts L24–39, L59–74](../src/hooks/useKeyboardShortcuts.ts#L24-L39) traite range et checkbox comme non textuels puis intercepte flèches/espace. Les raccourcis globaux J/K/L peuvent aussi entrer en conflit avec le clavier musical (collision à qualifier par notes). Régler le contexte : édition de champ et range d'abord, notes instrument quand focus/outil musical approprié, transport de l'espace actif, puis navigation globale. Ne pas casser le raccourci de lecture bibliothèque. Tests Tab, Espace, Flèches sur bouton/checkbox/range, saisie texte, J/K/L clavier, maintien+relâchement, focus perdu et fermeture de modale. Actions musicales réellement libérées à la sortie.

### UI-A06 — une fenêtre visuelle n'est pas une fenêtre clavier

Studio kit ouvert par le vrai bouton : focus reste sur `main-pack-batterie-btn` (derrière). Tab sélectionne `view-library-tab` derrière également. Le composant commun a role dialog et aria-modal true, mais pas de nom accessible, transfert de focus, confinement ou restauration. Les 9 autres fenêtres ouvertes dans la recette ont un titre H2 visible mais aucun aria-labelledby/aria-label ; Moteurs idem. [Modal.tsx L47–73, L80–111](../src/components/Modal.tsx#L47-L73). Le mode plein écran laisse volontairement la barre menu accessible : choisir une sémantique cohérente de **vue de travail** ou **vraie modale**, ne pas déclarer aria-modal si des actions derrière sont accessibles. `closeTopModal` dans [App.tsx L333–344](../src/App.tsx#L333-L344) utilise l'ordre de clés plutôt qu'une pile ; plusieurs ouvertures demandent un test ciblé.

Recette : Tab/Shift+Tab restent dans une vraie modale, focus initial pertinent, Échap ferme le niveau attendu, retour au déclencheur, lecteur d'écran nomme la fenêtre ; les vues plein écran autorisent seulement leur barre de navigation prévue. Boutons lecture/sélection/favori d'une rangée ont un nom et un état explicites, navigation clavier sans détruire la virtualisation. Ne pas supprimer l'accès rapide aux outils. 

### UI-A07 — carte timbrale vraie, pas un décor de données

![Carte timbrale — 36 entrées sans mesures à la même coordonnée](audits/2027-01-01/07-carte-timbrale-1440.png)

36 entrées, 36 non mesurées, un point superposé visuellement. Le code [TimbreMap.tsx L47–68](../src/components/TimbreMap.tsx#L47-L68) remplace spectralCentroid=0 par 2000, dynamique=0 par 10 ; aucun parcours de récupération des mesures dans cette vue. Les axes sont centroïde spectral, dynamique ; « Visual Similarity Galaxy » n'est pas un modèle de similarité vérifié. Chaque point est parcouru à chaque dessin et survol (L116–155, L177–195), risque de performance à mesurer sur grand corpus, pas chiffré par notre fixture. Le survol déclenche l'audio seulement pour un buffer en mémoire, pas les sons disque.

Préconisations : compter « analysés / non analysés », masquer/exclure mesures manquantes de la carte, accès liste séparée, analyse à la demande ; afficher l'unité des axes, légende et marqueurs de forme, filtrer/chercher avant projection, regrouper les points denses, alternative clavier/list pour chaque sélection. Survol n'est pas une obligation de lecture : définir option audition, clic/commande clavier fiable, arrêter la précédente, état du signal réel. Mesure sur fixture 50/10 000/100 000 synthétique sans fichiers, p95 de déplacement et zoom à enregistrer, pas d'invention de FPS. Une carte vide « aucune mesure — analyser », jamais un nuage fictif.

## 5. Couleurs, états, identité : finitions

**UI-A10.** Les tokens de base ont bien été introduits. Plusieurs composants gardent cependant l'ancienne sémantique : [sampleTableColumns.ts L48–64](../src/components/sampleTableColumns.ts#L48-L64) associe snare à erreur, hats/clap à hardware, voix/FX à violet basse, alors que [MiniWaveform.tsx L61–76](../src/components/MiniWaveform.tsx#L61-L76) respecte déjà les familles DRM/BAS/MEL/VOX/FX/LOOP/AUT. Aligner les badges sur cette dernière source et différencier le rôle par le texte ; préserver les couleurs propres à l'encodage OP-1 (contrat pack, hors migration CSS). La carte garde indigo/violet direct et un halo sur bouton de filtre malgré la charte ; [TimbreMap.tsx L237–261](../src/components/TimbreMap.tsx#L237-L261). Le bouton lecture global rouge pulsant [Header.tsx L111–114](../src/components/Header.tsx#L111-L114) utilise une erreur comme état normal. Réserver rouge à danger/enregistrement réellement actif signalé ; lecture = bleu sélection ou vert signal + texte Pause, sans pulse décoratif, respecter reduced-motion global.

Concrètement, le bouton export AIF du studio a `text-(--ink)` sur fonds focus, et le générateur multi-kits a ce texte sur hw. Contrastes calculés avec sRGB/valeurs du CSS : graphite sur bleu **2,35:1**, graphite sur orange **2,96:1** ; ivoire sur bleu **6,47:1**, ivoire sur orange **5,14:1**. Le contrôle inverse existe déjà (`--text-inv`). Ne pas confondre séparateur décoratif `--line` (1,54:1 sur paper) et contour interactif `--control` (3,25:1). Des champs utilisent border-line et focus-outline-none ; vérifier leurs états réels et cibles 24 px minimum hors exceptions. Monter les libellés de travail à 12–14 px, métriques 12, 10 réservé aux graduations ; garder 36 px de rangée et tester zoom. Réduire les abréviations (DSP PRO, PLAY, REV, SNAP) lorsque pas indispensables ; conserver les termes métier avec aide courte en français.

**UI-A11.** [index.html L2–22](../index.html#L2-L22) conserve classe dark, fond noir et sélection cyan en utility et liens Google Fonts historiques Plus Jakarta/JetBrains. DOM : body calculé rgb(8,8,10), bien que le panneau visible soit ivoire ; IBM Plex est disponible localement, pas besoin de ces requêtes. Risque de flash ou dépendance réseau, à tester premier démarrage hors ligne. [Modal.tsx L78](../src/components/Modal.tsx#L78) concatène `accent + "66"` : en studio `var(--hw)66` est une valeur invalide observée dans le DOM (bord calculé graphite, pas l'accent). Choisir un token de contour ou color-mix ; retirer border-white/5, ombres et halo hérités, sans toucher aux calculs audio. [tools/audit-visuel.mjs L43–80](../tools/audit-visuel.mjs#L43-L80) ne parse que rgb(a) entiers, ignore alpha de texte et superposition, ne tient pas compte des couleurs color()/oklch, exclut texte d'un caractère et ignore canvas/contrôles non textuels. Le test `fontSize >=18` applique 3:1 même pour du texte 18px régulier ; la vraie règle WCAG 2.2 distingue 24px régulier ou ~18,66px gras. Ne pas considérer « 0 contraste sous AA » comme certification. Prévoir couverture des formats CSS, empilement et opacité, contrôles et icônes, états focus/disabled/hover, capture et mesure à plusieurs dimensions. Référence : [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

**UI-A12.** Donner de la vie au signal réel, pas au chrome : une ligne claire qui bouge pendant lecture, VU au niveau mesuré, voyant d'enregistrement explicite, « décodage » lorsque attente, aperçu des réglages actifs, état « prêt/erreur » par son. À l'arrêt et sans données, écran calme, pas d'animation simulée. [App.tsx L180](../src/App.tsx#L180) log seul pour échec de décodage sélectionné ; [AppModals.tsx L25–26](../src/components/AppModals.tsx#L25-L26) Suspense fallback=null : une action peut paraître ignorée. Distinguer attente de chargement et absence de contenu, avec nouvelle tentative. Les couleurs servent des états réels.

## 6. Autres outils : audit d'ouverture et priorités d'usage

| Écran | État réellement observé | Prochain contrôle |
|---|---|---|
| Auto-Curateur | Plein écran, choix source et réglages, aucun lot en cours (capture) | Afficher clairement sélection prévue, rayon de portée, aperçu noms/destinations, compteurs prêt/échec/ignoré et état du rangement ; bouton unique action, confirmation des changements de masse. Ne pas déplacer au test des originals. |
| Convertisseur | Modale compacte, options et compte 36 ; audio non converti dans la recette UI | Corriger A02 avant embellissement, libellé sélection/vue, formats exacts, état par fichier. |
| Enregistreur | Ouverture avec bouton de démarrage et ajout désactivé ; blanc vide au repos | Texte « Prêt à enregistrer » et choix/état entrée, temps, niveau réel et arrêt/lecture/ajout. Autorisation micro, erreurs et libération piste à qualifier sur machine avec accord. |
| Nommage, dédoublonnage | Ouvertures/fermetures OK | Aperçu avant/après, aucune suppression réelle sur bibliothèque utilisateur ; test sur copie, compte rendu des collisions et retour. |
| Patchs, aide, raccourcis, benchmark | Ouvertures/fermetures OK | Navigation et liens, cohérence labels, sauvegarder/rappeler patch sans perdre routage. Montrer seulement ce qui existe ; aucune fausse intégration. |
| Découpe et rack | Source inspectée, pas de recette de signal dédiée | Test transitoires sur signal de mesure local, zoom, marqueurs, source non chargée ; effets au vrai niveau, bypass, ordre, aperçu vs commit versionné. |
| Packs & bibliothèque matériels | Fenêtre Studio et kit browser visibles, MIDI non disponible dans navigateur | Vérifier stockage libre, origine, fichier et nombre de pads, import/export/écoute du même contenu sur copie ; test OP-1 réel plus tard, sans écrasement. |

Captures : [curateur](audits/2027-01-01/10-autoCurator-1440.png), [enregistreur](audits/2027-01-01/10-recorder-1440.png), [bibliothèque vide](audits/2027-01-01/01-bibliotheque-vide-1440.png), [1280](audits/2027-01-01/04-bibliotheque-1280.png). Pas de permission micro, d'écriture ou de matériel pendant cette mission. 

## 7. Suite recommandée aux deux agents (ordre de mission)

**Lot 1 — socle de lecture et sorties fiables (P0)** : résolveur partagé, tests disque/cache/erreur et annulation ; studio kit 24/24 audio-vérifiés, export silencieux bloqué, conversion avec bilan réel. Rejouer les tests EP-133/OP-1 déjà présents. Le placement par zones reste intact ; un fichier de recette manifeste doit réouvrir le même mix, sans détruire les sources. Isoler ces corrections dans une branche fonctionnelle dédiée, sans refonte des couleurs.

**Lot 2 — ergonomie principale (P1)** : corriger tableau, responsive desktop, navigation/focus et arbitrage clavier. Un agent garde le shell, l'autre les composants à l'intérieur seulement après accord sur contrats. Contrôler 1440,1280,1080 et 125 %, screenshot même données, tabulations sans action involontaire.

**Lot 3 — qualité de la lecture des données (P1)** : métadonnées vraies et carte, états audio/pad/mesure manquants, indicateur de temps/capacité. Revoir la recette du DSP sur son synthétique distinct. 

**Lot 4 — finitions SIGNAL LAB (P2)** : tokens communs, typography, labels, contrastes et audit incluant les composants réels, faible animation, écran de signal. Pas de remplacement du design déjà en service. Les 48 couvertures affectées selon rapport restent en place, les créations sont dissociées de ce lot.

Pour chaque livraison : SHA base, liste des fichiers, tests, capture ciblée avant/après, limites exactes, rollback, pas de refactor hors périmètre. Repasser `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` puis la suite installée historique 39/39 lorsqu'une machine réelle et une bibliothèque de test sont disponibles. Ajouter des assertions rouges→vertes pour A01/A02/A03/A05/A06 et A07, pas seulement captures esthétiques. **Cette PR est strictement documentaire et ne marque aucune correction comme effectuée.**
