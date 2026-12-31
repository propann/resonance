# SIGNAL LAB — Manuel de design system Resonance

**Complément DA-01 · 31/12/2026 · documentation à valider avant implémentation**  
À lire avec la [direction artistique principale](DIRECTION-ARTISTIQUE.md) (analyse des dix images, benchmark, état du dépôt et architecture) et le [catalogue visuel AZ](DA-POCHETTES-AZ.md). Ce manuel transforme l'intention en règles suffisamment précises pour qu'un designer et plusieurs agents réalisent la même application. Il ne valide pas des fonctionnalités nouvelles.

## 1. L'effet recherché : la vie vient du signal

La surface d'un instrument de studio peut rester immobile, mais lorsqu'une main agit, ou qu'un son est joué, elle répond immédiatement. C'est l'effet recherché : **un outil calme au repos, expressif dès qu'il travaille**.

| Pilier | Expression visuelle | Résultat pour le musicien |
|---|---|---|
| Précision | Alignements, graduations, unités, chiffres mono, curseurs nets | Il sait ce qu'il modifie et de combien |
| Chaleur | Ivoire mat, graphite, pochettes analogiques, illustrations originales | Envie de parcourir et de jouer |
| Réponse | Tactilité mesurée, indicateurs, vraie onde et vraie activité | Chaque geste reçoit un retour clair |
| Simplicité | Un seul langage de composants et une action principale par zone | Moins de recherche et de changements de fenêtres |
| Confiance | Étapes et mesures réelles, état local identifiable, erreurs lisibles | Pas de doute sur le son ou le fichier manipulé |

Un écran est réussi si, en trois secondes, on repère le dossier actif, le son sélectionné, le bouton d'écoute et le prochain geste. Le regard se pose d'abord sur **le contenu audio**, ensuite sur les outils. Les décors ne dominent jamais le travail.

### Trois distances de lecture

- À distance : silhouette du panneau clair, îlot de mesure noir, un accent orange/bleu, séparation des grandes zones.
- À une longueur de bras : nom de sample, valeur, état de lecture, paramètres, groupes du rack.
- De près : graduations, unités, références, provenance et libellés de diagnostic. Ces détails ne sont pas indispensables au premier geste.

### Interdits de style

Pas de cartes en verre, texture industrielle sur chaque bouton, reflets chromés, gros halos synthwave, RGB arc-en-ciel, titres de 48 px dans le workspace, faux écrans rétro animés, emoji à la place des actions, pagination qui fait perdre la sélection, décoration imitant un curseur. Pas de « cockpit de vaisseau » ni de skin d'une marque tierce. Rien ne bouge simplement pour remplir du vide. Pas de son automatique de clic, de boot ou de notification : un outil audio doit respecter le silence.

## 2. Atlas des couleurs — rôles de l'interface

Les catégories de couleurs ont des responsabilités **distinctes**. Une valeur sRGB commune n'autorise pas de changer son rôle. Les noms ci-dessous sont un vocabulaire de conception, pas du code ou des variables CSS livrées. Le futur système devra centraliser ces rôles, plutôt que réutiliser des hex dispersés.

### 2.1 Architecture des surfaces (Atelier clair)

| Token descriptif | Hex | Destination |
|---|---|---|
| surface.paper | #F5F2E9 | fond de fenêtre |
| surface.panel | #FCFAF4 | table, champs, panneaux principaux |
| surface.rail | #E9E5DB | rail dossiers et bandeau secondaire |
| surface.hover | #EEEAE0 | survol neutre |
| surface.pressed | #E2DED3 | pressé neutre |
| surface.ink | #202321 | action primaire pleine ou encre |
| surface.ink-hover | #363A36 | action primaire survolée |
| surface.ink-pressed | #121614 | action primaire pressée |
| text.primary | #202321 | titres et texte courant |
| text.secondary | #595D59 | légendes, unités, chemins secondaires |
| text.inverse | #FCFAF4 | sur fond graphite |
| border.decorative | #C8C5BA | lignes de séparation sans fonction |
| border.control | #85877E | contrôle, poignée ou limite indispensable |
| selection.foreground / focus | #005CAA | signe actif et focus visible |
| selection.surface | #DFEDF9 | sélection : jamais fond seul |
| success.foreground | #127044 | résultat effectivement réussi |
| success.surface | #E0F2E7 | fond d'état positif |
| action.hardware | #B84608 | action hardware/destination |
| action.hardware-ink | #A63C06 | petit texte sur surface orange claire |
| action.hardware-surface | #FBE8D9 | contexte d'édition/fabrication |
| warning.foreground | #825604 | attention (limite ou étape manquante) |
| warning.surface | #F6EBD4 | fond d'attention |
| error.foreground | #A22D2E | problème confirmé, action destructive |
| error.surface | #F9E4E2 | fond d'erreur |
| art.blue | #1684DB | couleur franche d'illustration |
| art.green | #14985B | couleur franche d'illustration |
| art.orange | #F26B21 | couleur franche d'illustration |

Règle par écran : environ 70–80 % neutres clairs, 15–25 % surfaces ou tracés graphite, généralement moins de 5 % d'accents UI saturés. Ceci est une **hiérarchie visuelle**, pas une statistique obligatoire de pixels. Dans la galerie AZ, les couvertures peuvent être beaucoup plus colorées car elles sont le contenu.

### 2.2 Écran et mesures : contraste du signal

| Token descriptif | Hex | Usage |
|---|---|---|
| display.bg | #191F21 | écran de mesure |
| display.text | #DAE5DF | valeur et titre |
| display.muted | #B2C3C0 | axes, légendes |
| display.grid | #394542 | grille de contexte non essentielle |
| display.grid-strong | #687873 | repère fonctionnel, axe zéro |
| display.signal | #64D9BC | onde réelle au repos comme en mouvement |
| display.marker | #FF9A4D | tête de lecture, limite/trim actif |
| display.selection | #93C9FF | contour de sélection, poignées |
| display.danger | #FF9F9F | saturation ou erreur réellement mesurées |
| display.reference | #E3D8AE | cible/repère de comparaison, avec libellé |

Toutes les lignes indispensables sont lisibles sur graphite. Les zones translucides sont secondaires : un trait opaque et/ou une hachure définit leurs bornes. La grille de contexte reste en retrait. Ne pas dériver une trace d'un dessin statique. Séparer lecture de la mesure : si le buffer n'est pas chargé, on lit « Pas encore analysé » au lieu de dessiner une fausse onde.

**Contrastes vérifiés numériquement** (luminance relative sRGB, couleurs solides, approximation d'affichage à deux décimales) : encre/survol 13,21:1 ; encre/pressé 11,80 ; ivoire/graphite survol 11,08 ; ivoire/graphite pressé 17,49 ; bleu/fond bleu 5,66 ; vert/fond vert 5,26 ; orange foncé #A63C06/fond orange 5,40 ; ambre/fond ambre 5,41 ; rouge/fond rouge 5,84 ; contour contrôle/panel 3,49 ; display.text/display.bg 12,91 ; repère fort/display.bg 3,59 ; sélection/display.bg 9,56. Les valeurs d'alpha, les épaisseurs de trait et les antialiasings seront vérifiés sur le rendu. Le contour décoratif n'est pas un substitut à un contour fonctionnel.

### 2.3 Les couleurs des données ne sont pas les couleurs d'état

Dans la table, la carte timbrale, les listes de pads ou les légendes, une famille sonore peut avoir une pastille colorée. Elle ne modifie pas la couleur de sélection, de réussite ou d'erreur. Le texte courant reste graphite/ivoire ; les formes et abréviations portent le sens.

| Famille | Couleur données clair | Couleur données écran sombre | Forme / identifiant |
|---|---|---|---|
| Batterie et percussion | #155A96 | #79B8EB | carré, DRM |
| Basses et 808 | #694B8B | #C3ACEA | losange, BAS |
| Instruments mélodiques | #3D6D45 | #99CD96 | cercle, MEL |
| Voix | #A14F51 | #F0A5A6 | triangle, VOX |
| FX et textures | #8A611E | #EAC07D | croix/étoile géométrique, FX |
| Boucles | #496777 | #A0CBD9 | barre/rect. arrondi, LOOP |
| Autres / multi-sons | #5D625C | #BCC3BA | contour neutre, AUT |

Ratios minimum calculés sur Paper : 4,92:1 (famille FX), sur Display : 7,84:1 (batterie). Pour une représentation de données, la forme et l'étiquette restent obligatoires même si la couleur est suffisamment contrastée.

Correspondance du type réel de la bibliothèque, proposition graphique uniquement :
- DRM : kick KCK, snare SNR, hihat HAT, clap CLP, cymbal CYM, percussion PER. Tous utilisent le bleu de famille avec des codes distincts.
- BAS : 808, bass.
- MEL : lead, pad. Un type futur n'existe dans la palette que lorsqu'il existe dans le modèle.
- VOX : vocal ; FX : fx ; LOOP : loop ; AUT : multi-sound, other.
- Les rôles du kit (kick, snare, tom, clap, hats, cymbales, etc.) sont issus de la donnée effective. Aucun rôle n'est attribué par la couleur. La convention de nommage reste celle de CONVENTION.md, pas celle des abréviations purement visuelles ci-dessus ; garder le nom de fichier exact à côté.

Sur la carte : une sélection = contour bleu ou blanc selon surface, avec anneau et libellé. Un point joué = forme accentuée par un anneau distinct tant que l'audition est réelle. On n'interprète pas les distances comme score de similarité si le calcul n'existe pas. Pas de mélange « vert = sample mélodique donc échantillon valide ».

### 2.4 Trois rendus prévus, sans multiplication de thèmes

| Surface | Atelier clair | Session nuit (ultérieur) | Contraste renforcé futur |
|---|---|---|---|
| Coque | #F5F2E9 | #202421 | neutre uni |
| Panel | #FCFAF4 | #292E2B | blanc/noir uni selon préférence |
| Texte | #202321 | #F5F2E9 | contraste maximal |
| Mesure | #191F21 | #111716 | mêmes couleurs, lignes/étiquettes renforcées |
| Focus | #005CAA | #85C4FB | double repère contour + contraste |
| Décoration | faible | faible | supprimable |

Un mode sombre change des rôles et non la disposition. L'accessibilité ne doit pas nécessiter de changer la peau en jeu de couleurs vif. Pas de gradient sur les textes, pas de mode alternatif avant qualification de la base claire. Les thèmes de l'onde existants restent une demande utilisateur distincte du thème de fenêtre.

## 3. Grammaire physique : l'instrument sans skeuomorphisme excessif

### 3.1 Silhouette

Un module de laboratoire est une plaque rectangulaire découpée : en-tête sérigraphié, contrôles alignés, espace de signal, fin de groupe horizontale. L'instrument n'est pas dessiné en perspective dans le workspace. Les surfaces sont franchement plates pour laisser place au texte ; seule la commande tactile (bouton, knob, pad) possède une micro-profondeur.

| Échelle | Dimensions de référence |
|---|---|
| Marge minimale entre icône et texte | 8 px |
| Espacement entre paramètres contigus | 12 px |
| Groupe fonctionnel | 16 px intérieur, 24 px entre groupes si écran large |
| Angle | 4 px pour petit bouton/entrée, 6 px pour groupe, 8 px pour carte, 10 px pour fenêtre |
| Trait de cadre | 1 px, 2 px si focus/repère de graphe |
| Guide de construction éditorial | grille 32 px, origine alignée sur marge, traits ≤1 px |
| Ombre de commande pressable | 0–1 px de décalage, jamais d'ombre permanente sur fond sombre |
| Illustration en carte | cadre 1 px ou aucun, aucun dégradé derrière un titre |

### 3.2 Iconographie et labels

Famille Lucide, déjà utilisée dans le projet : taille optique 16 px pour action courante, 18–20 px pour action principale, 12 px seulement sur repère secondaire. Les icons ont un trait de même épaisseur, avec pictogramme reconnaissable à une couleur. Les glyphes audio usuels ne changent pas de signification.

| Fonction | Pictogramme | Texte associé |
|---|---|---|
| Ouvrir une bibliothèque | dossier | Connecter le dossier |
| Importer | flèche entrante / dossier | Importer |
| Lire / interrompre | triangle / pause | Écouter / Pause |
| Stop | carré | Arrêter |
| Boucle | flèches cycliques | Boucle |
| Rec | cercle rouge statique | Enregistrer |
| Sélection de zone | crochets / deux poignées | Zone |
| Découpe | ciseaux | Découper |
| Enregistrer un résultat | fichier + coche | Enregistrer dans la bibliothèque |
| Export | flèche sortante | Exporter |
| Appareil | USB + nom de cible | OP-1 détectée / non détectée |
| Vérifier | coche/cercle | Vérifier |
| Erreur | croix/cercle | Échec |
| Favori | étoile contour/pleine | Ajouter / Retirer des favoris |
| Retirer du rack | X en contexte | Retirer le module |
| Supprimer fichier | corbeille | Supprimer… |
| Réglages | sliders/engrenage | Réglages |
| Liste / Carte | rangées / points avec axes | Bibliothèque / Carte timbrale |

Les labels ci-dessus proposent le vocabulaire visible : ils ne modifient pas les fonctions de lecture/pause/stop existantes. Vérifier les raccourcis d'après les gestionnaires réels. « Supprimer » n'est jamais utilisé pour une action qui désélectionne simplement le fichier. Les illustrations dessinées de boutons ne remplacent pas une véritable commande. Le logo wordmark et l'emblème doivent avoir une version monochrome et des contreformes claires.

## 4. Composants et états — contrat visuel

### 4.1 Boutons, transport, onglets

| Composant | Base / pressé / focus | Règle de contenu |
|---|---|---|
| Primaire | 36 px haut, #202321 fond, #FCFAF4 texte ; hover #363A36, pressé #121614 | Un verbe, 2–3 mots max ; une seule action dominante par zone |
| Secondaire | 36 px, surface panel, border.control, hover/pressed neutres | Bouton visuellement moins fort que le primaire |
| Tertiaire | 32 px, surface transparente, texte + icône | Pour actions fréquentes de barre, pas pour un avertissement essentiel |
| Destructif | contour rouge + texte ; plein rouge uniquement dans dialogue de confirmation | Ne jamais juxtaposer à lecture sans séparation |
| Toggle | 32–36 px, bord clair, label fixe ; état actif = fond bleu pâle, trait et coche/repère | État verbalisé on/off par contrôle et accessible |
| Transport global | lecture centrale de 36–40 px, précédent/suivant 32 px, état courant | Toujours au même endroit ; lecture du sample nommé, pas du dernier son au hasard |
| Onglet | 36 px, underline 2 px + font 600 | Libellé stable, pas de changement de largeur après sélection |
| Bouton icône | cible 28–36 px, visuel 16–20 px | Nom accessible + tooltip, focus visible |
| Désactivé | encre secondaire, contour neutre, pas de hover | L'explication reste accessible à proximité |
| Occupé | largeur stable, texte « … en cours », indicateur simple | Pas de clignotement, pas de seconde action possible si impératif |
| Focus | anneau 2 px bleu + espace 2 px, non masqué | Focus clavier distinct de sélection et lecture |

Les coins d'un vrai bouton sont mats. Le pressé n'est pas un déplacement de toute la rangée ; au plus 1 px sur le contenu, et 0 px en mouvement réduit. Le menu contextuel reste aligné sur l'ancre.

### 4.2 Encodeur rotatif, slider, valeurs

Proposer des contrôles tactiles sans rendre une action plus difficile que son input actuel.

**Knob principal** Ø44 px (compact Ø32, détaillé Ø56), anneau extérieur avec 8–12 graduations discrètes, index opaque sur le disque, arc actif 270° de −135° à +135° pour une plage continue quand la représentation convient à la valeur. Déport du texte : nom au-dessus, nombre et unité mono en dessous. Pas de disque réaliste ni de traits si la valeur n'est pas mesurable. Uni- et bipolaire distingués par le centre et l'arc signé ; un angle ne traduit pas un paramètre discret sans ses crans.

```text
        FILTRE
       ╭──┬──╮
    · ╱  ▄│   ╲ ·       ← graduations contextuelles
     │   ●     │        ← index réel + arc actif
    · ╲       ╱ ·
       ╰─────╯
      1,20 kHz           ← valeur réelle, accessible séparément
```

- Drag : réponse visuelle directe au changement de valeur, sans transition qui retarde l'index. Sens, min/max, pas et scale conformes au descripteur existant ; pas de mappage générique en Hz pour une valeur qui est en %.
- Boutons de réglage fin, clavier ou édition de valeur au champ quand le mécanisme est supporté ; sinon les documenter comme amélioration d'accessibilité distincte. N'utiliser des modificateurs que s'ils sont réellement raccordés. Curseur à souris avec zone de prise généreuse ≥40×40 autour du knob.
- Le retour à une valeur de référence est explicite et correspond au défaut du moteur (ne pas inventer 0 ou 50). Les valeurs changées s'entendent et se lisent selon le vrai moteur ; interface et DSP ne doivent pas diverger.
- Slider horizontal pour plages où on compare plusieurs gains/paramètres, vertical seulement si l'espace le favorise (fader de volume ou VU distinct). Track 4–6 px, thumb 12–16 px, zone de prise 32 px, trait de référence 1 px, pas de gros dégradé. À la saisie clavier, unités lisibles.
- Quatre groupes de commandes peuvent évoquer les encodeurs R08 : bleu, vert, blanc neutre, orange. **Ce ne sont pas des fonctions universelles**. Si un groupe est coloré, le nom fonctionnel et l'ordre sont stables dans ce contexte ; on ne confond pas vert de paramètre et badge « vérifié ».

### 4.3 Pads, steps, clavier

| Élément | Dimensions | États |
|---|---|---|
| Touche/pad compact | min 28×36 px, 4 px espacement | vide = contour ; assigné = code/nom ; sélectionné = contour ; joué = marqueur réel |
| Pad détaillé | 48–64 px, titre 12–14 px, numéro 12 mono | état identique et miniature optionnelle seulement si utile |
| Pas séquenceur | 24–32 px, coupure marquée aux groupes de 4 | actif, inactif, sélectionné, lecture réelle séparés |
| Clavier dessiné | grille fidèle à la cible réellement supportée | note/numéro selon mapping vrai ; état jeu/assignation distinct |
| Jauge temps kit | hauteur 8–12 px + nombre | réservé à la durée/budget mesuré, limite et restant explicités |

Action clavier sur pad = déclenchement si ce sont les raccourcis existants ; sélectionner dans le builder ne doit pas automatiquement déclencher l'assignation ou l'écriture. Pad vide n'a pas d'animation lumineuse. Le playhead du séquenceur suit l'horloge réelle ; en stop, aucun balayage. En cas de déclenchement rapide, ne pas accumuler d'animations. Les sections OP-1 et EP-133 restent distinguées, jamais faux mapping universel.

### 4.4 Fenêtres et panneaux

- Barre d'en-tête 48–56 px, icône/titre court, aide secondaire, actions contextuelles alignées à droite, Fermer accessible. Une seule coquille et un seul masque d'arrière-plan.
- Zone de contenu : scroll vertical indépendant, marge 16 ou 24 px, pas de scroll horizontal hors table/éditeur nécessitant des coordonnées. Pied fixe seulement pour les actions qui doivent rester visibles ; il ne recouvre pas le focus.
- Petit dialogue de confirmation 400–480 px max de large, moyen 640–800, éditeur complet sur la surface entière. Ne pas faire une page entière pour une alerte.
- Menu : 28–36 px par ligne, libellé à gauche, raccourci réellement existant à droite, séparateurs de groupe, action destructive séparée. Alignement stable.
- Fermeture : focus restitué au bouton d'origine, contenu non sauvegardé préservé ou signalé selon comportement réel. Ne pas ajouter un faux « enregistrer automatiquement » par simple relooking.
- Inspecteur latéral : un bouton d'ouverture visible, bord fin, largeur redimensionnable, déploiement animé éventuellement, aucune perte de sélection en fermant. Si le futur mode rétractable n'est pas encore implémenté, ne pas présenter cette capacité comme active.

### 4.5 Badges, valeurs et microtextes

Exemples de formulation (à alimenter par l'état réel) :

| Situation | Badge | Texte utile, pas marketing |
|---|---|---|
| Dossier non disponible | ○ Dossier non connecté | Connectez le dossier de travail. |
| Dossier connecté | ✓ Dossier actif | Nom et chemin, accessibles sans tronquer la donnée |
| Analyse en attente | … À analyser | Valeur indisponible jusqu'à l'analyse. |
| En cours | … Analyse | Fichier actuel, progression et total connus |
| Mesure calculée | Mesuré | Valeur et unité ; date/provenance si pertinente |
| Erreur | × Échec | Cause et action possible |
| Kit prévu | Recette | Références .pack.json, pas encore un fichier audio produit |
| Kit produit | Fichier prêt | Rendu local et son empreinte si disponible |
| Appareil absent | ○ Non détecté | Condition de détection ; bouton actualiser si vrai |
| Transfert réussi | ✓ Transféré | Seulement si retour vérifié de l'opération |
| Matériel à vérifier | ! Non qualifié sur appareil | Ne jamais afficher une coche de test matériel à partir d'une simple sauvegarde |
| Valeur inconnue | — | Motif et jamais zéro par convention |

La microcopie parle français simplement. « Écouter le pack », « Exporter les tranches », « Vérifier le format », « Affecter au pad », « Connecter le dossier » sont meilleurs que « BOOST PRO », « ENGINE READY », « MAGIC AUTO » ou « SUCCESS DSP ». Conserver noms et extensions réels. Un pourcentage ne s'affiche que si le dénominateur est connu ; indéterminé = « en cours » et pas de barre à 95 % fictive.

## 5. Composition et densité : spécifications mesurables

Toutes les tailles ci-après sont des cibles de maquettes en **pixels CSS** à zoom 100 %. Pas de dimensions imposées au pixel matériel ou de verrouillage de redimensionnement. Elles affinent la section 6 de la charte ; les préférences sauvegardées de l'utilisateur restent prioritaires sous réserve que la zone centrale reste utilisable.

| Fenêtre de contenu | Menu / bandeau / statut | Colonne gauche | Séparateurs | Centre | Atelier droit |
|---|---|---:|---:|---:|---:|
| 1920×1080 | 28 / 60 / 28 | 272 | 16 | 1296 | 336 |
| 1440×900 | 28 / 60 / 28 | 248 | 16 | 864 | 312 |
| 1280×720 | 28 / 60 / 28 | 220 | 16 | 764 | 280 |
| 1024×768 | 28 / 60 / 28 | 212 | 8 | 804 | tiroir à la demande |
| Petite fenêtre <1024 | bandeau adaptatif, overflow d'actions dans menu | rail 56 ou tiroir | 8 le cas échéant | reste disponible | tiroir à la demande |

Pas de barre d'outils qui change de hauteur au démarrage d'une lecture. Au lieu de tasser les libellés sous 10 px, ouvrir un menu secondaire et maintenir Importer/Lecture/Recherche/Dossier accessibles. Si une fenêtre est très étroite sous fort zoom, préférer empiler ou ouvrir les panneaux à la demande, conserver accès au clavier. Cette section n'est pas la promesse d'un support smartphone.

### 5.1 Centre : découpe du plan de travail

| Hauteur disponible (hors menu/bandeau/statut) | Carte sample | Écran onde | Barre d'édition | Prise horizontale | Table restante |
|---|---:|---:|---:|---:|---:|
| 784 px (900 total) | 44 | 224 | 44 | 8 | 464 |
| 604 px (720 total) | 44 | 160 | 40 | 8 | 352 |
| 964 px (1080 total) | 48 | 280 | 44 | 8 | 584 |

Ces dimensions comprennent l'en-tête de sample/zone ; la table réserve une rangée header fixe, un count/filter strip, puis les résultats. Lors du resize, ne pas perdre l'identité de la sélection, ni remettre l'onde à zéro. En 1440×900, viser au moins 10 rangées confortables de 36 px visibles à côté de l'onde. Le défilement horizontal nécessaire reste local à la table.

### 5.2 Hiérarchie de table

Ordre recommandé à conserver/configurer : lecture/favori/sélection, mini-onde, nom de fichier, type, note/BPM, genre, LUFS, actions. Largeurs de référence (redimensionnables) :

- Lecture/sélection 56–84 px au total selon présences des commandes.
- Onde 100–124 px et hauteur 20–24, aucun asset décoratif.
- Nom 200–340 px selon fenêtre ; élargir avant de réduire le texte. Chemin disponible au focus/tooltip/détail.
- Type 68–92 px ; note/BPM 88–112 px ; genre 80–104 ; LUFS 78–100 ; actions 84–116 px. Le centre étroit autorise un scroll de table et une présentation compacte de colonnes secondaires ; ne pas masquer une action sans alternative.
- Rangée confort 36 px, compact 30 px, focus/lecture/survol ne changent jamais la hauteur. Séparateur fin, pas systématiquement zebra à contraste fort. Horizontalité des chiffres ; aucun texte de mesure en italique.

### 5.3 Vues atelier

Stack de modules dans la colonne : header 36, premier groupe de contrôles 64–80, détails repliés quand non requis, footer actions 40–48. Si 10 modules actifs, scroll interne, header stable ; pas de grille de 3 colonnes de mini-knobs illisibles sur 300 px. En page moteur large, un grand bloc de visualisation (320–400 px) et un bloc de paramètres compact, clavier au-dessous. Pas de dessin d'appareil entier qui occupe l'espace si seuls quatre paramètres sont interactifs.

## 6. Une interface vivante : chorégraphie et animation

**Principe : l'action a une conséquence, la conséquence a une forme.** Références : [Carbon Motion](https://www.carbondesignsystem.com/building-blocks/foundations/motion/overview), [Apple HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion), [Material Easing and duration](https://m3.material.io/styles/motion/easing-and-duration). Nous reprenons l'idée d'un mouvement utilitaire rapide et d'un mouvement expressif réservé à un moment significatif ; les durées ci-dessous sont une proposition propre à Resonance.

| Moment | Mouvement proposé | Durée / règle |
|---|---|---|
| Survol bouton/lien | couleur ou contour ; pas de déplacement | 80–120 ms |
| Appui | 1 px de pression locale ou contraste direct | 40–60 ms, interruption immédiate |
| Focus clavier | apparition du contour | immédiat |
| Toggle / onglet | changement de couleur et repère | 80–120 ms, contenu utilisable immédiatement |
| Sélection d'un sample | rangée sélectionnée + changement du vrai contenu | 80–120 ms ; aucun fade de la table entière |
| Knob/fader/splitter drag | valeur, index et taille suivent le geste | direct ; zéro retard d'animation |
| Petit groupe plié/déplié | réduction/extension ordonnée | 120–160 ms |
| Dropdown | opacité + translation locale ≤4 px | 120–140 ms |
| Tiroir atelier | déplacement de panneau limité, contenu stable | 160–220 ms ; ne pas retarder la première interaction |
| Dialogue | opacité, très léger déplacement ≤4 px | 140–180 ms ; sortie 100–140 ms |
| Toast de réussite | apparition locale, coche stable | 120 ms ; aucun confetti |
| Traitement en tâche de fond | indicateur d'activité ou actualisation de la vraie progression | tant que tâche réelle ; stop à fin/erreur |
| Lecture | tête de lecture, point joué, VU/signal | horloge réelle, aucun tween de durée fixe indépendante |
| Pression d'un pad | indication de lecture déclenchée et libellé | dès l'évènement confirmé, cesse à la fin ou stop |
| Écriture terminée | badge vert + notification textuelle | 120–180 ms, pas de rebond |
| Échec | badge rouge + cause persistante | immédiat, aucune secousse de fenêtre |

Courbes de référence pour une future réalisation : standard douce (0,2 / 0 / 0 / 1), arrivée décélérée (0 / 0 / 0,2 / 1), sortie accélérée (0,4 / 0 / 1 / 1). Elles concernent uniquement l'interface, jamais les timecodes, l'horloge ou un traitement audio. Pas d'animation élastique ou overshoot d'une valeur numérique. Les transitions se terminent en position stable, sont annulables par la nouvelle interaction et n'interdisent pas le clavier.

### 6.1 Scénarios de vie concrets

**Repos (aucun sample)** : surface claire, petit schéma de dossier ou onde théorique explicitement illustrée, étape « Connecter le dossier » ; aucun faux VU.

**Exploration rapide** : l'utilisateur change de ligne au clavier ; la sélection est instantanée, l'onde se charge, l'état de lecture correspond au buffer en cours. Quand l'analyse n'est pas disponible, placeholder stable. Pas de saut de hauteur des lignes.

**Audition** : la tête orange traverse l'écran de mesure sur la vraie position, le niveau réagit au son, la mini-onde de la ligne courante porte un symbole de lecture. À Stop la tête cesse ; le signal représenté reste lisible. VU sans entrée = silence/état neutre, pas d'animation artificielle.

**Découpe** : la zone est bleue, les bornes deviennent oranges/bleues selon la prise active, les valeurs changent en direct lorsque la poignée est déplacée ; aucune transition de pos/largeur qui gêne le geste. Après extraction, nouveau fichier seulement si l'opération a réussi ; le journal l'indique.

**Rack** : un changement de gain se voit sur l'index et s'entend selon le moteur, le VU de sortie reflète l'effet réel. Bypass devient neutre et libellé « Bypass ». Un module ajouté prend sa place ; l'ordre de la chaîne reste lisible. Pas de courant lumineux simulant un routing absent.

**Kit** : affectation d'un son = nom et rôle du pad actualisés ; jauge de durée change sur le résultat réel, une limite dépassée est immédiatement signalée. Écoute = le pad concerné se marque. Une fabrication locale réussie affiche « Fichier prêt » ; l'envoi matériel reste un autre état. Une illustration de bobine qui tourne est admissible dans un guide/démonstration clairement identifié, pas pour simuler un traitement ou un transfert.

**Longue curation** : compteur réel, fichier en cours, journal ; on peut continuer là où l'application le permet. Le badge reste compact, sans accaparer l'attention. Succès partiel et erreurs séparés. Pas de notification pour chaque sample d'un lot de milliers.

### 6.2 Performances et accessibilité du mouvement

- Respecter la préférence de réduction du mouvement ; transitions décoratives 0–50 ms ou absence, pas de translation de panneau si inutile. Les métriques et le playhead fonctionnels restent lisibles ; s'ils peuvent être masqués/figés sans interrompre l'audio, proposer le contrôle comme amélioration dédiée.
- Au repos, viser zéro repaint périodique imputable au décor. Au playback, limiter le redraw à la tête, VU ou zones qui changent ; ne pas redessiner toute la table ni le spectrogramme si une couche statique suffit. Le dossier et le canvas audio actuels ont une roadmap de performance ; aucune garantie de fps n'est donnée avant mesure.
- Les animations visuelles ne doivent pas perturber le graphe audio : mesurer rendu, CPU et mémoire sur une bibliothèque de test importante, pendant lecture et drag. Objectif de conception : 60 fps quand possible pour le geste, comportement correct à 30 fps et mouvement réduit ; ce n'est pas un benchmark acquis.
- Ne pas afficher d'animation décorative continue >5 s, ni de flash rapide, ni de parallaxe. Les indications longues sont liées à une activité réelle et doivent pouvoir être consultées autrement. Références W3C : [Pause/Stop/Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide), [Animation from Interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions), [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39.html). WCAG 2.3.3 est un objectif additionnel de confort, pas une déclaration de conformité AA.
- Le silence est un état visuel valide. Aucun effet sonore d'UI ajouté. Le son reste celui du sample, du moteur, du rack ou de la vraie entrée audio autorisée.

## 7. Data design : mesurer, ne pas décorer les chiffres

| Représentation | Design | Alerte de vérité |
|---|---|---|
| Waveform | trait net, ligne zéro, axe temps, marqueurs | exact buffer/position, pas d'animation préparée |
| Mini-ondes | représentation réduite, teinte neutre/lecture active | réutiliser la donnée disponible, ne pas redécoder chaque ligne |
| VU | barres en segments ou continues, graduation et valeur | niveau mesuré ; pas de seuil de clipping inventé ni de « vert » allumé au silence |
| Spectrogramme | chaud/froid contrastés avec légende et axes | la valeur de fréquence/intensité doit correspondre à la méthode réelle |
| Pitch / F0 | trace et état d'indétermination | pas de note « C » par défaut si non mesurable |
| Loudness | LUFS avec unité, écart à cible déclarée et statut | cible du profil réel (pas une norme universelle copiée depuis la DA) |
| Gain envelope | ligne cyan/bleu de sélection, points accessibles | préserver les maths, les bornes, le zoom et la fréquence d'échantillonnage |
| Carte timbrale | catégories par couleur + forme, axes exacts | pas de distance IA ou cluster inventé |
| Pack timer | nombre total, restant ou dépassement, barres | limite tirée de la cible et durée du composite réel |
| Progression batch | barre déterminée si total connu, sinon indéterminée | indiquer le nombre confirmé, non « 100 % » avant résultat |

Pour le spectrogramme : une proposition de rampe graphique à valider est graphite #151B1B → bleu pétrole #16465A → vert de signal #2D9A86 → ivoire chaud #F4E3B0. Ne modifier ni les échelles, ni les unités, ni les bins FFT. Le rôle du rouge reste erreur ou alerte, pas magnitude par défaut. Si l'utilisateur distingue les trois bandes par couleur existante, offrir légende et séparation visuelle (traits pleins/tirets/superposition selon support) ; ne pas changer les calculs pour se conformer à l'esthétique.

## 8. Hiérarchie des écrans secondaires et états vides

| Vue | L'élément à mettre en avant | Le reste |
|---|---|---|
| Dossier déconnecté/première ouverture | Illustration originale de dossier + phrase + bouton Connecter | lien Aide et liste d'étapes facultative, pas de carrousel |
| Aucune sélection | panneau onde neutre, instruction courte | table reste utilisable |
| Carte timbrale | zones réelles, axe/filtre, sample sélectionné | détails latéraux à la demande |
| Slicer | onde et marqueurs, tranches | réglages avant action extraire |
| Atelier | chaîne réelle et entrée/sortie | modèles et presets repliables |
| Moteurs | modèle courant + panneau réglages + clavier | autres moteurs dans un rail/catalogue, support réellement vérifié |
| Enregistreur | source/permission/état et mesure, temps | format destination, Arrêter/Enregistrer distincts |
| Curateur | progression, original/destination, erreurs | options avancées repliées, journal |
| Renommage par lot | aperçu avant/après des noms | règles et conflit, action explicite |
| Conversion | format entrée/sortie, aperçu, destination | paramètres secondaires, compte-rendu réel |
| Dédoublonnage | groupes, fichiers concernés et critères mesurés | choix avant suppression, pas de corbeille silencieuse |
| Patches | liste des patches, aperçu du rack | enregistrer/charger selon état réel |
| Kits | cible, durée, pad sélectionné et édition | bibliothèque de packs, guide |
| Galerie | couverture AZ, titre et écoute | fiche avec données, export/envoyer selon état |
| Guide/documentation | étapes numérotées, schémas, encadré « À vérifier » | sources techniques identifiées |
| Erreur de moteur, disque, fichier ou export | cause et prochaine action | détail repliable ; message persistant si bloque le parcours |

Un état vide ne doit pas devenir une page décorative qui cache le moyen de travailler. Une illustration compacte (128–200 px max à l'intérieur d'un panneau vide) peut humaniser l'aide et rester hors du graphe/du tableau. Ne pas annoncer une action « Réessayer » ou « Annuler » lorsque le backend ne l'offre pas. Les fenêtres secondaires héritent du même vocabulaire visuel et du même transport là où c'est pertinent.

## 9. Grille des maquettes et livrables visuels nécessaires

On ne code pas encore. Le designer/agent doit rendre des maquettes **en cohérence**, puis faire valider les choix avant de déclarer les tokens définitifs.

| ID | Planche à produire | Format | État minimum à montrer |
|---|---|---|---|
| DA-A | Charte visuelle (wordmark, couleurs, matériaux, type, grille, repères) | 1920×1080 ou A3 paysage | couleurs exactes et exemples de contraste |
| DA-B | Composants interactifs (état normal/hover/focus/pressé/désactivé) | 1920×1080 | boutons, inputs, onglets, chips, knobs, slider, pads, badges |
| DA-C | Bibliothèque | 1440×900 + 1280×720 | dossier actif, liste dense, onde en sélection, atelier visible |
| DA-D | Bibliothèque étroite + état vide | 1024×768, 2 compositions | navigation, atelier rétracté à la demande, accès aux commandes |
| DA-E | Carte timbrale + Slicer | 1440×900 chacun | axes, points, sélection, marqueurs, valeurs et gestes |
| DA-F | Rack + page moteurs | 1440×900 chacun | module actif/inactif, paramètres, clavier, vrai VU |
| DA-G | Kit OP-1 et destination EP-133 | 1440×900 chacun | timeline/jauge, pads, états, cible distincte, export/envoi différenciés |
| DA-H | Galerie + fiche pack | 1440×900 chacun | visuels existants source autorisée ou placeholders clairement nommés, lecteur, métadonnées |
| DA-I | Curateur, lot de renommage, erreur et guide | 4 états de modal | progression réelle à matérialiser dans la recette, contraste et actions |
| DA-J | Kit d'illustrations et icône | planche 1536×1024, plus exports séparés adaptés | dessin original, transparence, pas de marques tierces, un langage commun |
| DA-K | Session Nuit (option ultérieure) | 1440×900 | même écran que DA-C, aucune réarchitecture |

La planche A est une feuille de spécification, pas un écran de démarrage. B est une bibliothèque de composants, pas un nouveau menu. C à I utilisent les mêmes tokens et mesures. Les maquettes de données doivent porter la mention « exemple » dans la documentation : l'implémentation ne doit jamais reprendre un compteur ni une mesure fictive. Pour tout mockup, noter résolution, état et nom de version, puis vérifier sa lisibilité réduite à 50 %.

## 10. Critères pour arbitrer les futures propositions

### Test de cohérence de chaque écran

1. Si je cache les pochettes, est-ce encore reconnaissable comme SIGNAL LAB ?
2. La sélection, le focus, la lecture et l'erreur se différencient-ils même en niveaux de gris ?
3. Est-ce que le premier geste possible se comprend sans lire un long mode d'emploi ?
4. Le son, l'onde, la table ou la chaîne ont-ils plus de place que la décoration ?
5. Une action secondaire a-t-elle un emplacement cohérent, sans bouton qui change de place ?
6. Les valeurs et états affichés viennent-ils de la vraie source ? Qu'est-ce qui est un exemple ou une estimation ?
7. Les marges, couleurs, textes et commandes reprennent-ils les règles de ce manuel ?
8. Au repos, toute animation est-elle réellement utile ? Pendant un geste, la réponse suit-elle le geste ?
9. À fort zoom ou fenêtre étroite, est-ce que toutes les actions demeurent accessibles ?
10. La navigation et le relooking préservent-ils le dossier, la sélection, les réglages, les données audio et les handlers déjà validés ?

**Notation proposée :** utilité/lisibilité 30 %, cohérence identité 25 %, qualité du signal et de la manipulation 20 %, densité adaptée/accessibilité 15 %, esthétique éditoriale 10 %. Aucune note ne compense un état faux ou une régression métier. Préférer une maquette simple qui passe ces tests à une planche spectaculaire et impraticable.

## 11. Ordre pour les futurs agents

- Lire la charte, ce manuel et le catalogue des pochettes. Les trois documents forment la spécification graphique ; en cas de doute métier, consulter les docs et le code du dépôt.
- Premier lot : produire A/B/C/G, faire valider la silhouette et la palette. Pas de changement de code d'application lors de cette phase.
- Après accord, centraliser les tokens, convertir composants de base et écrans **par lot**, conserver la compatibilité des handlers, raccourcis, chemins, stores, rendus et formats. Toute exception documentée dans le rapport.
- Une couleur nouvelle nécessite un rôle ; un composant nouveau nécessite un besoin ; une animation nouvelle nécessite un événement réel ou une raison d'orientation. Pas de nouveau style par écran.
- Donner preuves visuelles de l'état statique, focus/hover, état lecture, état erreur et écran réduit, et tests existants. Ne pas dire « fonctionnel » pour une maquette. Les opérations hardware restent réservées à une qualification séparée.

**Ce document ne modifie ni le système audio, ni la bibliothèque, ni l'interface réelle.** Il sert à guider la création visuelle et à rendre les décisions comparables entre les agents.
