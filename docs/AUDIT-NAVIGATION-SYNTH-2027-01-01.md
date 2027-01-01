# Audit 06 — Une seule navigation, packs éditables et sûreté du studio Synth

Date : 01/01/2027. Source exacte : main \`5f1e39c20283d1be1efba538e9c950d24809c2ef\`. PR #4 et #5 intégrées par l'opérateur/son agent avant cette observation. PR #7 conservation en cours. Les captures opérateur montrent 106 205 entrées indexées, 106 797 annoncées et 55 kits. Ces nombres sont des constats d'écran, **pas** une mesure indépendante du stock. Aucun fichier du stock, OP-1, périphérique MIDI ou audio réel sollicité.

## Décision de produit, non négociable

- Un explorateur réutilisable en bibliothèque, Studio batterie, Studio synthèse et Moteurs : arborescence canonique existante, dossiers dépliables, compteurs indexés / sur disque distingués, recherche et filtres communs, pagination/virtualisation réellement utilisable. Garder la position et sélection stables. Aucun système parallèle de catégories. Clic = sélection/chargement, bouton lecture distinct ; glisser-déposer batterie préservé. Source disque prioritaire si connue ; aucune duplication de classement lors d'un déplacement. Pas de décodage 106k sons à l'ouverture.
- Au centre uniquement le travail courant : batterie 24 pads réglables et sources éditables, synthèse type sampler avec paramètres réellement réouverts. À droite, un vrai catalogue repliable, par type puis style documenté (gamme existante, style explicite ou « Non classé »). Pour les patches synth, arborescence des sous-dossiers + style si renseigné. Noms homonymes distingués par chemins relatifs; ne jamais inventer un style ni déplacer des fichiers pour afficher ce classement.
- Clic sur kit : charger les sources originales et réglages dans le projet courant, annulation/remplacement explicite lorsque modifié. Aperçu séparé, erreur de source lisible avec ancien projet intact. Réouverture d'un patch validée, PCM et JSON préservés (pitch, réglages, enveloppe, FX, LFO). Cible unique fixée par opérateur : OP-1 ORIGINAL (OG). Les patches Field déjà importés restent archivés, non éditables/exportables vers OG sans conversion explicitement qualifiée ; aucun envoi de format incompatible. Sauvegarder explicitement, en copie par défaut ou confirmation d'écrasement. Aucun envoi matériel automatique.
- Carte 3D : orbite / pan / zoom / recentrer, sélection et écoute, filtres, axes avec unités réelles et provenance, rendu performant (LOD documenté). Mesures absentes exclues, explication et chemin vers analyse à la demande. Sur les captures, zéro point mesuré, donc ne pas remplir artificiellement la carte. Pas de traitement massif implicite.
- PC/MIDI : option persistante clavier musical PC ON/OFF indépendante du MIDI ; champs texte et raccourcis non musicaux préservés. Port sélectionné, hotplug et relâchement des notes au changement de port/mode/fermeture. Compatibilité OP-1 originale ≠ Field ; distinguer MIDI, audio/interface, stockage, rendu et format. Pas de promesse 100 % sans preuve réelle.

## Écarts visuels et code (main)

| ID | Priorité | Localisation | Constat et clôture |
|---|---|---|---|
| U13 | P1 | Sidebar, Op1KitBuilderModal, SynthKitBuilderModal, EnginesPage | Trois implémentations de navigation à gauche ; seuls les dossiers accueil, studios listes plates. Tronqués à 100/100/80 sons sans accès direct au suivant. Mutualiser composant + filtre, tester 105 sources et 2 niveaux avec même sélection. |
| U14 | P1 | KitBrowserColumn, listPackFiles, listSynthPatches | Liste alphabétique sans style ni sélection d'édition ; drum racine seule, synth 1 niveau. Catalogue par chemins + style explicite, clic → projet central modifiable, écoute indépendante, erreurs visibles. |
| U15 | P1 | Sidebar / App / TimbreMap | Captures : compteurs indexés/stock différents, zéro mesure acoustique sur carte ; remplacer badges ambigus et carte par 3D navigable avec données véritables et état vide utile. |
| N68 | P1 | libraryFolders.ts | **Reproduit** : une source avec ID kicks et chemin percs apparaît dans les deux feuilles. test existant seulement positif percs ; chemin connu prioritaire, ID secours si chemin absent, tests d'exclusion. |
| N69 | P0 | op1SynthPatch.ts | **Reproduit** : AIFC tronqué à 1152 octets (1 frame) est accepté, reconstitué en 264596 frames majoritairement nulles. Refuser taille FORM/COMM/SSND incohérente. |
| N70 | P1 | op1SynthPatch.ts | **Reproduit** : compression déclarée fl32 interprétée PCM 16 bits gros-boutiste. Refuser formats non supportés et vérifier bits/channels/taux avant allocation. |
| N71 | P1 | op1SynthPatch.ts | **Reproduit** : format généré et relu avec base_freq -440, adsr vide, knobs [-1], version 99. Schéma strict, bornes, conserver et valider métadonnées existantes avant édition/export. |
| N72 | P1 | op1SynthPatch.ts | **Reproduit** : SSND offset=4 est ignoré ; fichier ainsi modifié incohérent doit être rejeté, ou offset valide correctement interprété. |
| N73 | P1 | fitSynthFrames | **Reproduit** : signal-test ultrason 30 kHz/96 kHz donne RMS 0,519 après conversion 44,1 kHz (alias), devrait être fortement atténué. Anti-repliement, spécification et tests, même cause qu'E12 mais nouvelle voie Field. |
| N74 | P0 | desktop/main.cjs, SynthKitBuilderModal | **Statique** : UI Field 6 s stéréo, OP-1 original mono déjà pris en charge par encodeOp1SamplerPatch ; sendSynthPatch accepte tout .aif et détecte seulement forme dossier, pas modèle, écrase puis contrôle taille. Cible explicite, validation contenu, réserve capacité/backup et publication sûre avant envoi. Lié E14/E07. |
| N75 | P1 | SynthKitBuilderModal | **Statique** : chooseSample asynchrone sans jeton de version; deux résolutions inversées peuvent mélanger nom et PCM. À confirmer via test demandes A/B puis B/A. Annulation sur fermeture/changement. |
| N76 | P1 | tools/fabrique-pack-batterie.mts | **Statique** : --check reconstruit buildPack depuis sources avant vérification, pas lecture du pack enregistré. Séparer « recette actuelle » de « contrôler le fichier existant », tester corruption du pack sur fixture. |

## Reproduction

Depuis le SHA main ci-dessus (ou descendant incorporant ce code avant corrections), copier le harnais d'audit dans tools/ et exécuter \`node --import tsx tools/audit-navigation-synth.mts\` après installation du lockfile. Observations JSON : \`docs/audits/2027-01-01/navigation-synth.json\`. Les assertions de reproduction constatent les anciens défauts : **ne pas les inclure dans les tests normaux comme comportement voulu**. Ne pas exécuter sur un stock réel. Toutes les fixtures sont données artificielles non musicales.

## Lots indépendants (sans fusion automatique)

1. Navigation/édition : composants communs et catalogue, conservation de l'état synth/drum sur chargement, tests de parcours.
2. Carte timbrale 3D : rendu + interaction et métriques réelles, aucun blocage à 106k entrées.
3. Contrôles PC/MIDI et compatibilité matérielle : préférence persistante, notes relâchées, port/états clairs, matrice OG/Field. Qualification matériel reste distincte.
4. Agent conservation/qualité : N68–N76 et registre global. Ne pas réintroduire d'actions destructives ou de format non validé. Relire le diff de chaque PR, rejouer tests normal + recette spécifique, partager SHA.

## Confirmation opérateur (10 h 23 CET) : exclusivement OP-1 original

Le Studio Synth ne doit pas présenter le format Field comme compatible : la voie OG existante `encodeOp1SamplerPatch` est le point de départ. Le manuel constructeur indique 6 s pour sampler synth et 12 s pour drum : https://teenage.engineering/guides/op-1/original/drum-mode. Le firmware original #243 introduit l’audio USB bidirectionnel, R246 est postérieur : https://teenage.engineering/downloads/op-1/original et https://teenage.engineering/guides/op-1/original/hardware-overview. Le guide de capture USB : https://teenage.engineering/guides/op-1/original/recording-external-sources. La disponibilité réelle dépend du firmware installé, de l'OS et du périphérique exposé. MIDI et audio sont deux flux distincts ; aucune installation/reflash automatique. Vérifier en mode normal entrée MIDI, notes, vélocité, octaves, canaux, périphérique USB audio entrée/sortie, monitoring non bouclé ; mode disque distinct, uniquement après sauvegarde. Ces contrôles sont encore à qualifier sur l'OP-1 de l'opérateur. Ne pas importer de nouveaux fichiers Field.

## Complément N77 — verdict « conforme » abusif sur kit illisible

Sur main 5f1e39c, `tools/audit-kits-zones.mts` retourne **exit 0, ok=true, aucun problème** pour un pack JSON sans schéma/format, 24 pads pointant tous vers un seul fichier texte nommé `.wav`, une pochette texte `.jpg`, une table de rôles déclarée correcte, distinct=1 et 19 zones de repli sur 24. Aucun son n'est effectivement décodé. Le résultat est vérifié sur dossier temporaire détruit à la fin ; il ne remet pas en cause individuellement des kits réels, mais le chiffre annoncé 50/50 ne prouve pas une qualification audio. `node --import tsx tools/audit-kit-verdict.mts` reproduit le constat; JSON dans `docs/audits/2027-01-01/kit-verdict.json`.

**Clôture P0** : séparer vérification d'inventaire, validité de schéma, empreintes et décodage réel; qualité des 24 pads, diversité des PCM et rôles réellement mesurés. Fichiers invalides, faux JPG, path-only distinct et zones fallback ne donnent jamais un « conforme pro ». Rapporter précisément le type du verdict; requalifier 50 kits sur copie autorisée. Liens DK05, N38 et N76. Ne jamais modifier les sources dans la recette.
