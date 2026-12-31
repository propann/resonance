# SIGNAL LAB — Collection graphique AZ et illustrations

**Complément de direction artistique, 31/12/2026.** Ce catalogue décrit les futures déclinaisons graphiques de la gamme de packs décrite dans [GAMME-KITS.md](GAMME-KITS.md). Il ne fabrique pas les kits, ne change pas les noms, n'implique pas que tous existent physiquement, ne copie pas les couvertures et n'atteste aucune licence audio. La [charte](DIRECTION-ARTISTIQUE.md) et le [design system](DESIGN-SYSTEM-SIGNAL-LAB.md) régissent l'application ; ce fichier définit l'univers illustratif qui donne de la personnalité à la collection.

### Inventaire existant — ne pas redessiner inutilement

Le [rapport de réception du 31/12 sur main, `4e36c0f`](https://github.com/propann/resonance/blob/4e36c0fa92b339ce53b1a8a0c575a141dcc5f49b/docs/CONTINUATION.md#L1204-L1221) indique **48 pochettes affectées sur 50 kits**, avec deux manques : `AZ_GUITAR_KIT` et `AZ_PIANO_KIT`. AFRO, DRILL et TRAP sont des pochettes orphelines rapportées, pas des motifs à supprimer. Cet état provient du rapport Git, pas d'un inventaire Drive indépendant actualisé.

Les 50 briefs ci-dessous sont une nomenclature et une réserve créative, **pas une commande de remplacement de 50 images**. Avant toute production, vérifier les fichiers existants, leurs identifiants et leur provenance dans la bibliothèque. Si les deux manques sont confirmés, commencer uniquement par GUITAR et PIANO (famille H LIVE), comparer leurs miniatures de 128 px au côté de la collection existante, puis valider les visuels avant intégration. Préserver les couvertures déjà utilisables et les sources ; aucun déplacement, import ou écrasement de fichiers audio n'est nécessaire pour cette tâche.

## 1. L'univers

Les références d'inspiration fournies associent plans d'ingénierie, cassettes, machines de rythme, vinyle, encodeurs, arcs de mesure, bois et papier. On réinterprète ces ingrédients en **une gamme de disques/boîtes de sons imaginaires** : chaque objet a une personnalité différente, mais provient du même laboratoire.

- La coque de Resonance est stable et sobre. Les jaquettes portent l'expression, la couleur, le genre et l'imaginaire. Elles forment une collection, pas cinquante mini-applications.
- La pochette suggère un univers sonore par le dessin. Ne pas représenter un graphe comme mesuré s'il s'agit d'une illustration ; un signal décoratif peut être dessiné avec une mention « illustration » dans le document de production.
- Chaque kit a son identifiant **exact** AZ_*. On ne rebaptise pas un pack pour rendre sa pochette plus jolie, et on n'invente pas de titre de morceau, de marque de synthé ou d'artiste.
- Même cadrage, grille, typographie et règles de marges ; un motif principal identifiable, un ou deux accents max ; le plus petit aperçu doit rester identifiable.
- Illustrations originales, influence design industriel et sérigraphie. Ne pas copier la façade, le logo, les caractères ou la composition exacte d'un appareil propriétaire, d'une pochette commerciale ou d'un artiste.

## 2. Gabarit de pochette maître

Plan de construction carré (exemple en proportion d'une source 2048 × 2048 px) :

```text
┌──────────────────────────────────────────┐
│  marge 8%                               │
│  AZ / COLLECTION          [KIT / TYPE]  │ ← bande repère discrète
│                                          │
│  TITRE DU KIT                           │ ← 13–24% de la hauteur
│  sur 1 à 3 lignes                        │
│ ┌──────────────────────────────────────┐ │
│ │      MOTIF CENTRAL ORIGINAL          │ │ ← 48–56% de la hauteur
│ │      trame discrète / repères         │ │
│ │      graphique par famille           │ │
│ └──────────────────────────────────────┘ │
│  AZ_NOM_KIT   |   marque / édition       │ ← signature, pas de fausse mesure
│  marge 8%                               │
└──────────────────────────────────────────┘
```

Deux compositions autorisées :
- A : grand titre en haut ou à gauche, motif occupant la moitié basse ; plus adaptée aux dessins concrets cassette/instrument.
- B : titre et zones géométriques modulaires (2×2 ou 3×2 maximum), comme une planche de circuits ou une boîte sérigraphiée ; plus adaptée techno/glitch.

Dans les deux cas, **même zone de sécurité 8 %**, bandes et lignes alignées sur grille 8/16. Pas d'illustration au-dessus du titre, sauf si une composition exceptionnelle reste lisible. Texte principal sans condensé extrême ; graisse 700, corps de titre environ 9–13 % du côté de la source selon longueur du nom. IBM Plex Sans/Condensed possible en phase graphique si la licence et la lisibilité sont vérifiées ; aucun texte IA généré illisible. Le nom long peut être divisé sur deux lignes, mais le nom de fichier d'origine reste exact (ex. AZ_TECH_HOUSE_KIT).

Palette : 1 couleur de fond + encre + un accent principal + un accent secondaire discret. Un éventuel matériau de texture (papier, plastique, bois) reste en retrait et ne réduit pas la lisibilité. Les grands titres utilisent encre #202321 sur neutre clair, ou ivoire #FCFAF4 sur neutre sombre. Tout contraste différent est mesuré avant validation. Les familles illustratives ci-dessous ne sont pas des couleurs de statut de l'application.

Échelles de vérification : master 100 %, aperçu 256 px, vignette 128 px, petite icône 64 px. À 64 px, le motif doit identifier la famille même si le nom complet est lu dans le texte adjacent de l'app. À 128 px, le titre principal doit rester identifiable. Aucun nom ne tire sa lisibilité d'une zone seulement visible dans le master.

## 3. Dix familles de couleurs éditoriales

Couleurs choisies sRGB, **pas** des prélèvements déclarés exacts des références. Des variantes d'accent au sein d'une famille sont possibles ; les codes du tableau fixent les familles de départ.

| Code | Famille | Fond de jaquette | Encre/titre | Accents du motif | Matière / caractère |
|---|---|---|---|---|---|
| A TAPE | Hip-hop / Lo-fi / poussière | #E9DECC | #202321 | #B9654F corail, #496B6A bleu-soie, #947252 bois | cassette, bande, analogue chaleureux |
| B GROOVE | House / garage / disco / funk | #F2ECE0 | #202321 | #D1A43B moutarde, #257A7A pétrole, #F26B21 orange | cercles et répétition rythmique, grille claire |
| C CIRCUIT | Électro / techno / acid / trance | #F5F2E9 ou #202321 | #202321 ou #FCFAF4 | #1684DB bleu, #F26B21 orange, #969C94 inox | traits, arcs d'ingénierie et abstraction précise |
| D LOW | Bass / sub / breaks | #1E242F | #FCFAF4 | #79B8EB bleu froid, #C3ACEA violet, #F0A46D orange doux | masse, compression visuelle, oscillations et noir mat |
| E AIR | Atmosphères / effets / orchestral | #191F21 | #FCFAF4 | #64D9BC vert signal, #83A9CA bleu brume, #C7B79A sable | lignes ouvertes, espace, nappes, spectres abstraits |
| F HANDS | Percussions / world / reggae / dub | #EDE3CD | #202321 | #B86345 terre cuite, #6F8554 olive, #D3AA54 miel | bois, peau, formes frappées, rythme organique |
| G PIXEL | 8-bit / pocket / arcade / glitch | #F5F2E9 | #202321 | #005CAA bleu technique, #F26B21 orange, #14985B vert | grille, pixels maîtrisés, cellules et signaux en escalier |
| H LIVE | Jazz / rock / acoustique / instruments | #ECE7DB | #202321 | #496777 bleu ardoise, #8F6447 bois, #A14F51 bordeaux | instruments, dessins de matière, gestes d'ensemble |
| I VOICE | Voix / chœurs | #F1E5DD | #202321 | #8F5467 prune, #D38E81 corail, #476B78 ardoise | superposition, respiration et matière vocale abstraite |
| J INDEX | Best-of transversal | #FCFAF4 | #202321 | #1684DB, #14985B, #F26B21 sur cases limitées | grille de laboratoire, échantillonnage de la collection |

Les alternatives clair/sombre sont des compositions de pochettes, pas des thèmes UI. Sur motifs saturés, réserver le nom à une bande neutre contrastée. Les familles de kits et familles des types de sample sont deux systèmes différents : un kit hip-hop peut contenir un FX mais sa jaquette reste A TAPE.

## 4. Catalogue des 50 couvertures : brief individuel

Noms tirés de [GAMME-KITS.md](GAMME-KITS.md) à la base auditée. La gamme réelle peut évoluer : la liste et les noms actuels sont la référence de génération, le calcul du nombre de packs vient de la bibliothèque. **Chaque ligne ci-dessous est une proposition de dessin, pas un état « image déjà générée ».** On conserve une couverture existante conforme avant d'en redessiner une.

| Identifiant exact | Famille | Motif directeur (original) | Accent de reconnaissance |
|---|---|---|---|
| AZ_808_KIT | D LOW | gros disque/onde basse et graduations concentriques | violet |
| AZ_HIPHOP_KIT | A TAPE | boîte à rythmes et bobines de bande, blueprint technique | terre cuite |
| AZ_LOFI_KIT | A TAPE | cassette crème, ruban et petits arcs dessinés | corail |
| AZ_HOUSE_KIT | B GROOVE | motif de quatre impulsions et disque central | moutarde |
| AZ_HOUSE2_KIT | B GROOVE | double train de pulsations / deux cercles décalés | pétrole |
| AZ_TECH_HOUSE_KIT | B GROOVE | plan abstrait noir, arcs de contrôle, impulsion isolée | orange |
| AZ_DISCO_KIT | B GROOVE | plateau stylisé et spirale de facettes, sans marque | miel |
| AZ_FUTURE_HOUSE_KIT | B GROOVE | volumes géométriques en diagonale, deux impulsions | bleu pétrole |
| AZ_ELECTRO_KIT | C CIRCUIT | circuits imprimés abstraits et oscillateur | bleu |
| AZ_ELECTRO_CLUB_KIT | C CIRCUIT | grille compacte de pas, bandes asymétriques | orange |
| AZ_TECHNO_KIT | C CIRCUIT | rond central et quatre divisions strictes | graphite/orange |
| AZ_TECHNO2_KIT | C CIRCUIT | grille doublée, impacts visuels denses | bleu électrique |
| AZ_ACID_KIT | C CIRCUIT | courbe en escalier et résonance stylisée | orange profond |
| AZ_INDUSTRIAL_KIT | C CIRCUIT | trames hachurées, barres d'acier abstraites | inox |
| AZ_BASS_KIT | D LOW | anneaux larges et masse basse sombre | bleu froid |
| AZ_SUB_KIT | D LOW | une seule onde ample avec repère central | violet clair |
| AZ_DUBSTEP_KIT | D LOW | forme ondulée découpée en larges segments | orange doux |
| AZ_DNB_KIT | D LOW | rangées alternées et rapides de repères percussifs | bleu froid |
| AZ_AMBIENT_KIT | E AIR | lignes espacées, orbite et brume graphique | vert signal |
| AZ_LATIN_KIT | F HANDS | percussion ronde et arcs de pulsation abstraits | terre cuite |
| AZ_REGGAE_KIT | F HANDS | impulsions espacées, contretemps évoqués graphiquement | olive |
| AZ_GARAGE_KIT | B GROOVE | cellules décalées, rythme en deux niveaux | pétrole |
| AZ_CLUB_KIT | B GROOVE | groupes de pas et fader central stylisé | orange |
| AZ_DANCE_KIT | B GROOVE | disque et rectangles en mouvement diagonal | moutarde |
| AZ_VUB_KIT | B GROOVE | deux cellules basculées, grille irrégulière abstraite | pétrole |
| AZ_CHIP_KIT | G PIXEL | waveform carrée, petits pixels et matrice 8×8 | bleu |
| AZ_PO_KIT | G PIXEL | objet de poche original, grille de touches dessinée | vert |
| AZ_SF_KIT | G PIXEL | deux silhouettes de formes symétriques style versus, sans IP tierce | orange |
| AZ_VOX_KIT | I VOICE | contours de bouche abstraits et fragments de spectre | corail |
| AZ_FX_KIT | E AIR | modulation en plusieurs courbes, plan sonore abstrait | vert signal |
| AZ_JAZZ_KIT | H LIVE | cymbale, balai et bois illustrés sobrement | ardoise |
| AZ_ACOUSTIC_KIT | H LIVE | peau, bois et microphone générique en dessin technique | bois |
| AZ_TRANCE_KIT | C CIRCUIT | arcs successifs et motif ascendant | bleu |
| AZ_METAL_KIT | H LIVE | peau/toms, contours angulaires, graphite | bordeaux |
| AZ_TOMS_KIT | F HANDS | trois tambours de tailles différentes | miel |
| AZ_PERC_KIT | F HANDS | petites percussions et repères d'impact | terre cuite |
| AZ_BRUSHES_KIT | H LIVE | tracés de balais, lignes souples sur papier | ardoise |
| AZ_SALSA_KIT | F HANDS | percussions et motif de cellules syncopées abstraites | miel |
| AZ_CRACKLE_KIT | A TAPE | surface de vinyle, points et grain de bande | bois |
| AZ_ORCHESTRAL_KIT | E AIR | arcs de familles instrumentales abstraits, espace et couches | sable |
| AZ_GOSPEL_KIT | I VOICE | faisceaux de formes vocales en superposition | prune |
| AZ_GLITCH_KIT | G PIXEL | matrice interrompue, formes géométriques disjointes | bleu |
| AZ_DUB_KIT | F HANDS | bande avec échos concentriques et répétitions décroissantes | olive |
| AZ_SYNTHWAVE_KIT | C CIRCUIT | grille horizontale et courbe type oscillateur, sans perspective kitsch | bleu froid |
| AZ_FUNK_KIT | B GROOVE | forme de disque et barres de groove asymétriques | moutarde |
| AZ_ROCK_KIT | H LIVE | peau et éléments de kit acoustique en plan original | bordeaux |
| AZ_WORLD_KIT | F HANDS | constellation de formes de percussion et matières | terre cuite |
| AZ_GUITAR_KIT | H LIVE | cordes et sillet stylisés, plans techniques | bois |
| AZ_PIANO_KIT | H LIVE | touches abstraites et grille d'accords visuelle | ardoise |
| AZ_MIX_KIT | J INDEX | quatre cases graphiques de la grammaire commune, sans logo TE | trio AZ |

La famille B utilise pour Tech House une abstraction noir/orange issue de R03, même si d'autres pochettes B ont du pétrole ou du moutarde. La famille D accueille les formes basses/breaks, pas une promesse de contenu musical spécifique. Les courbes et cellules sont **des compositions graphiques originales**, pas des transcriptions de rythmes ou de morceaux. Les choix sont volontairement différents en silhouette : les pochettes doivent être reconnues sans se fier uniquement à la couleur.

## 5. Illustrations fonctionnelles et direction de dessin

Un dessin = un rôle identifié. Le même objet peut produire une série de vignettes dans les guides, mais pas un faux bouton interactif.

### 5.1 Style

- Vectors/illustration 2D et semi-vectorielle, perspective légère 3/4 pour les objets éditoriaux. Dans un schéma de commande, vue de face/orthographique.
- Contour graphite franc, coins contrôlés, matières chaudes (crème/blanc cassé, bois, métal satiné, plastique), ombre de contact peu marquée. Les traits de plan peuvent être plus fins et plus désaturés que ceux des objets.
- Contraste fort de silhouette et détail uniquement à l'intérieur ; que le support soit un fond ivoire ou graphite, la forme reste lisible. Pas de fond photo ni de contours sales d'IA, pas d'effet sticker blanc sur les vrais pictogrammes.
- Pas de mots pseudo-techniques aléatoires. Le texte en SVG/textes vectoriels ou par une composition typographique distincte, jamais imprimé par hasard dans le dessin. Éviter les logos et les marques d'appareil ; si le guide doit faire référence au matériel, utiliser le texte identifiant la cible réelle et un schéma original validé.

### 5.2 Liste d'assets graphiques à concevoir (documents de travail)

| ID | Sujet | Format cible recommandé | Où |
|---|---|---|---|
| I01 | Dossier de sons + motif de signal | SVG original ou PNG transparent 512² | premier démarrage / dossier absent |
| I02 | Bibliothèque vide, petites fiches et disque | SVG/PNG 512² | état vide bibliothèque |
| I03 | Cassette crème (sans marque) | PNG alpha 1024² | catégorie TAPE/guide |
| I04 | Magnéto à bobines + appareil de rythme original | PNG alpha 1024² | guide fabrication |
| I05 | Vinyl original sur plateau générique | PNG alpha 1024² | collections groove |
| I06 | Boîte à rythmes abstraite / pads | PNG alpha 1024² | catégorie drums |
| I07 | Casque + signal abstrait | PNG alpha 768² | écoute et préécoute |
| I08 | Module générique + boutons | SVG/PNG 768² | aide atelier DSP |
| I09 | Circuit/échelle de mesure | SVG 640×360 ou PNG | aide analyse |
| I10 | Schéma import → vérifier → ranger | SVG 1200×400 | premier démarrage/guide |
| I11 | Schéma kit : source → pads → fichier | SVG 1200×400 | guide kit |
| I12 | Schéma appareil local / câble / transfert (sans promesse) | SVG 960×540 | guide hardware |
| I13 | Placeholder de couverture vierge (motif anneau/grid) | SVG ou PNG 512² | cover absente |
| I14 | Signe Resonance, version claire et sombre | vectoriel + PNG 16/24/32/48/128/256/512 | concept marque à valider |
| I15 | Planche d'icônes de catégories originales | 7 glyphes SVG 24×24 | uniquement si Lucide ne suffit pas |
| I16 | Bannière documentaire SIGNAL LAB | 1920×640 | README / guide, pas un écran de travail |

Les sources déjà existantes doivent être inventoriées (**sans les remplacer**) avant la production : logo, icône Electron, bannière SVG et fichiers de pochettes dans la bibliothèque. Cette liste est un brief, non une demande de fabriquer de nouvelles versions aujourd'hui. Les références envoyées par l'utilisateur ne sont pas ajoutées au dépôt public ; si des fichiers ont été déposés volontairement dans la bibliothèque privée, conserver leur provenance et vérifier leur droit d'utilisation. 

### 5.3 Exemple de brief réutilisable pour une génération graphique future

> Créer une illustration originale carrée pour une pochette de collection sonore Resonance AZ : style design industriel rétro-moderne, surface papier ivoire, encre graphite, grille de construction fine, repères d'ingénierie, un motif technique central lisible réduit, deux accents maximum de la famille indiquée. Matériaux mats, géométrie simple et chaleureuse. Préserver une marge de 8 % et une zone libre pour le titre posé séparément. Pas de logo, pas d'appareil reproduit à l'identique, pas de titre d'artiste, pas de texte illisible, pas de dégradé néon, pas de watermark. Le dessin ne contient aucun enregistrement, ni morceau, ni motif musical reproduit. 
>
> Préciser ensuite : identifiant exact du kit, famille, motif principal du tableau, codes de couleurs et composition A/B. Ne pas demander une imitation d'une pochette commerciale ou d'un artiste.

Exemple pour AZ_TECH_HOUSE_KIT : gabarit B, papier #F5F2E9, graphite et orange #F26B21 ponctuel, cercles et arcs de graduation de type plan, composition précise. Pas de faux affichage de BPM. Ex. AZ_LOFI_KIT : gabarit A, papier #E9DECC, cassette originale dans une matière crème, corail #B9654F, bleu-soie #496B6A, titres posés à part. Ce sont deux déclinaisons de la même collection, pas deux styles d'application.

## 6. Production, export et rangements

La contrainte existante de [POCHETTES-KITS.md](POCHETTES-KITS.md) reste normative sur les fichiers déjà utilisés par les packs :

| Fichier | Convention |
|---|---|
| Master | AZ_NOM_KIT.png, carré sRGB natif, ≤5 Mo ; 3000² uniquement si la source native le permet |
| Web | AZ_NOM_KIT.jpg, cible 1500² qualité 90 et ≤300 Ko, sRGB, pas d'upscale |
| Emplacement bibliothèque | 03_HARDWARE/OP-1_DRUM_PATCHES/covers/ |
| Référence pack | champ cover relatif existant ; pas de stockage de gros PNG dans le JSON |
| Miniature UI future | 128/256 px selon usage, dérivée localement, cache invalidable à changement du fichier ; ne modifie pas master ni convention |
| Source/archives | conservées hors build, si elles sont autorisées et accessibles à l'équipe ; provenance et type documentés |

Si qualité/dimensions/poids de la source ne permettent pas cette convention simultanément, signaler le cas et demander/arbitrer le format plutôt que convertir silencieusement. Pour les illustrations transparentes, alpha vérifié sur fond blanc **et** sombre ; contours propres ; pas de métadonnée personnelle. Pour un master SVG, vérifier que les vecteurs sont réellement compatibles avec l'outil d'affichage : ne pas embarquer de script, de ressources en ligne ou de police distante.

Noms proposés pour les futures illustrations non-pochette : `illustration_<sujet>_v01`, `icon_<sujet>_v01`, `schema_<usage>_v01`. Ce sont des conventions graphiques à valider, pas de chemins code ou d'assets déjà créés. Priorité aux visuels existants conformes. Aucun répertoire de la bibliothèque ne doit être déplacé durant la DA.

Fiche de suivi par visuel : identifiant exact, famille, source (propriétaire/autorisée/originale), date, taille, résolution native, alpha oui/non, sRGB, master, dérivé, poids, test vignette 64/128, contraste, validation opérateur. Les dessins IA n'établissent ni une licence d'échantillon audio ni une preuve de compatibilité hardware. Noter la provenance légalement partageable, pas de chemins personnels ni de données sensibles dans le dépôt public.

## 7. Critères avant raccordement

- [ ] Inventaire des couvertures déjà disponibles comparé au vrai pack manifest ; ne pas régénérer les visuels corrects.
- [ ] Aucun kit fictif ni alias de nom ; les 50 briefs correspondent chacun à un nom déclaré aujourd'hui.
- [ ] Contraste et silhouette validés sur fond clair/sombre, vignettes et master ; nom visible séparément du texte dessiné.
- [ ] Aucun logo tiers copié et aucun texte/mesure trompeurs ; images sources/actifs vérifiés avant publication.
- [ ] Cohérence d'un ensemble d'au moins six cartes issues de familles différentes : mêmes structures, pas de galerie disparates. Écoute et état restent des composants UI au-dessous/à côté de l'art.
- [ ] Aucune image à charger en réseau ni dans tous les résultats audio par défaut ; galerie locale, format léger, cache.
- [ ] Fiche pack distingue source, couverture, recette, préécoute réelle, format produit, export et état matériel ; toute information non mesurée reste non renseignée.
- [ ] Faire valider au moins quatre familles pilotes (A TAPE, C CIRCUIT, D LOW, F HANDS) avant de décliner le reste ; pas de rework complet en parallèle.

**Résultat attendu :** des pochettes qui ont du caractère et une application qui demeure neutre, réactive et lisible. La décoration exprime le genre, le signal exprime ce que font réellement les sons.
