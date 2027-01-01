# AZ DRUM LAB — Convention professionnelle V2

**01/01/2027 · proposition de qualité et cahier de recette · base auditée [`8cf0b6adbbf824281a2df94cc21a2e706ab15cef`](https://github.com/propann/resonance/tree/8cf0b6adbbf824281a2df94cc21a2e706ab15cef)**

> **Le document qui fait foi est [CONVENTION.md](../CONVENTION.md).** Ici : l'étude des concurrents, le temps conseillé par pad et les 50 styles.
>
> **Depuis cette étude, c'est fait dans le code** : DK-01 (durée respectée), DK-02 (plafond après gain), DK-03 (réglages conservés), DK-04 (kit vide ou sources absentes refusés), DK-05 (24 sons différents exigés pour « pro »). Les défauts décrits au §2 sont donc ceux d'avant.

Un kit professionnel est complet, équilibré, immédiatement jouable, reconnaissable par son caractère et fidèle au son choisi. **24 noms ne veulent pas dire 24 sons.** Cette charte complète [CONVENTION-KITS.md](CONVENTION-KITS.md), [GAMME-KITS.md](GAMME-KITS.md) et [l'audit UI](https://github.com/propann/resonance/pull/2). Les positions de pads et le contrat actuel du firmware restent inchangés. Les seuils de qualité et améliorations ci-dessous constituent une cible à implémenter ; ne pas prétendre qu'ils sont déjà livrés. Recherche faite sur les descriptions et manuels officiels, sans écoute, téléchargement ou copie de musique/échantillons concurrents ; aucune bibliothèque privée ni machine ouverte.

## 1. Benchmark : que font les fabricants et éditeurs sérieux ?

| Source vérifiée | Approche | Leçon pour AZ |
|---|---|---|
| [Teenage Engineering OP-1 original, Drum mode](https://teenage.engineering/guides/op-1/original/drum-mode), [fonctionnalités](https://teenage.engineering/products/op-1/original/features) | Un enregistrement limité à 12 s réparti sur 24 touches ; copie/réorganisation d'un emplacement | Optimiser la place occupée, pas la hauteur ou la durée des sons. Cible OG distincte de Field. |
| [OP1 Essentials 02](https://www.op1essentials.com/store/p62/OP1_Essentials_02.html), [manuel de l'éditeur](https://www.op1essentials.com/uploads/2/7/6/8/27689543/user_manual_op1_essentials_02.pdf) | Kits par thème, plusieurs kicks, caisses claires, ensembles de hats, articulations et percussions live, one-shots originaux WAV/AIF | Différences musicales utiles entre pads, variantes de caractère ; une fiche qui identifie chaque son et sa source. |
| [OP-1 Center Drum Machines](https://op1.center/product/drum-machines/) et [collection](https://op1.center/) | Packs préparés pour l'instrument, classés selon genres et sources | Nom, couverture, style et vraie préparation matérielle doivent correspondre. |
| [Flatpack OP-1](https://flatpacksounds.com/pages/op1.html) | Kits synthétisés, batteries analogiques, textures et sons expérimentaux | Réserver des pads à l'identité sonore propre, pas seulement 24 frappes interchangeables. |
| [Samples From Mars](https://samplesfrommars.com/products/all-products-from-mars), [Modular Drums](https://samplesfrommars.com/collections/analog/products/modular-drums-from-mars) | Captures 24-bit, variantes propres/colorées, synthèse modulaire et kits prémappés | Maître original intact, traitement volontaire et traçable, distinction entre bibliothèque et export hardware. |
| [Roland TR-8S](https://www.roland.com/global/products/tr-8s/tech_specs/), [panneau officiel](https://static.roland.com/assets/media/pdf/TR-8S_eng03_W.pdf) | 11 rôles : kick, snare, toms grave/médium/aigu, rim, clap, hats fermé/ouvert, crash/ride ; réglage hauteur et décroissance | Couverture rythmique réelle, clap distinct de snare, articulations de tom et cymbales, niveaux ajustables. |
| [Ableton Live 12 : Drum Racks](https://www.ableton.com/en/manual/instrument-drum-and-effect-racks/) | Un son par note, remplacement et préécoute, groupes de coupure | Remplacement sans changer l'adresse, écoute individuelle vraie, relations open/closed hat. Ne pas promettre un choke group OG non vérifié. |
| [Native Instruments Battery 4](https://www.native-instruments.com/products/battery/), [couches de cellule](https://support.native-instruments.com/support/solutions/articles/69000879956-battery-how-to-load-multiple-samples-into-one-battery-cell) | Kits par style, couleur des cellules par instrument, couches selon vélocité | Soft/hard, sec/coloré, articulations en pads séparés ; ne pas inventer une couche dynamique native OP-1. |
| [Elektron Digitakt II : kits et presets, manuel](https://www.elektron.se/wp-content/uploads/2025/07/Digitakt-2-User-Manual_ENG_OS1.15A_250708.pdf#page=29) | Son et paramètres font partie du preset, kit de 16 pistes, identité de sample | Réglages d'édition réouverts à l'identique, source identifiée par hash, rendu déterministe. |
| [Teenage Engineering EP-133 : workflow](https://teenage.engineering/guides/ep-133/workflow), [modes](https://teenage.engineering/guides/ep-133/modes), [fréquences](https://teenage.engineering/guides/ep-133/system) | Quatre groupes de 12 pads, modes de lecture et coupure, taux propres à la machine | Export séparé du même catalogue en WAV et mapping EP-133 ; ne pas prétendre convertir un kit OG en projet natif non qualifié. |

### Complément du 01/01/2027 : comment les kits et les patchs sont construits

| Source lue | Ce qu'elle dit | Ce qu'on en retient |
|---|---|---|
| [Manuel OP-1 original, §6.6](https://teenage.engineering/guides/op-1/original/drum-mode) (schéma du [PDF](https://teenage.engineering/_img/54b7f9bf8681400300255cab_original.pdf), p. 16) | « it's a good habit to layout your kits in the same order ». Kits d'usine : kick, kick 2, snare, snare 2, rimshot, clap, tambourin ; charleston fermé/ouvert ; ride, crash ; cinq basses à droite. | Un ordre unique pour tous les kits. Le nôtre diffère : c'est écrit dans CONVENTION.md §4. |
| Même page, §6.2 | 12 s pour le sampler batterie, 6 s pour le sampler synthé. | Nos deux limites sont les bonnes. |
| [OP1 Essentials 02](https://www.op1essentials.com/store/p62/OP1_Essentials_02.html) | 10 kits, 16 patchs synthé, 247 sons ; aussi livrés en WAV et AIF. Afrobeat : 3 kicks, 3 snares, 2 cross-sticks, toms, cymbales, charleston, 7 congas. Cream Drums : 3 kicks, 4 snares, 3 jeux de charlestons. Deux kits spécialisés : 24 kicks, 24 snares. | Une fiche par kit qui dit ce qu'il contient. Kit complet et kit spécialisé sont deux produits différents. |
| [Ableton, Drum Racks](https://www.ableton.com/en/manual/instrument-drum-and-effect-racks/) | 16 groupes de coupure : un son en arrête un autre. | Utile pour les charlestons, mais non documenté sur l'OP-1 original : ne pas le promettre. |

**Vu seulement dans des résultats de recherche, pages non lues** (accès refusé ou page absente), donc à confirmer : Splice demanderait du WAV 24 bits, une crête à -1 dB, la note dans le nom des sons accordés et le BPM dans celui des boucles ([règles de nommage](https://creators.splice.com/file-naming)) ; des instruments à plusieurs notes seraient vendus sous forme de kits batterie, une note par touche ([op1tips](https://github.com/ratbag98/op1tips)).

**Non trouvé** : le niveau sonore des kits concurrents et la note de référence de leurs patchs synthé. Ne pas inventer ces valeurs.

La différenciation AZ doit porter sur **le caractère, la jouabilité, le vrai signal final, les réglages conservés et la traçabilité**. Le nombre de presets ou d'images de pochette n'est pas un argument suffisant. Nous n'avons pas comparé la qualité sonore auditive des concurrents : pour revendiquer mieux il faudra une écoute comparative à niveau égal.

## 2. Audit technique : l'existant est une bonne base, mais des portes manquent

Le format visé est .aif mono 16-bit/44,1 kHz, 12 s, 529 200 frames, APPL/op-1 et six rôles fixes. Les 50 noms uniques de la gamme sont dans Git. Vibe rapporte 50 kits contrôlés et 48 pochettes affectées ; aucun des fichiers réels de la bibliothèque n'a été lu par cette étude.

Tests indépendants sur les fonctions réelles du SHA de base, avec sinusoïdes isolées de mesure et entrées fictives uniquement (pas de morceau, pas de sortie audio, AIF et ZIP seulement en mémoire).

| ID | Test | Résultat actuel |
|---|---|---|
| DK-01 | 24 sinusoïdes 440 Hz, durée 0,1 s puis 1 s | Fenêtres 0,5 s ; fréquence estimée par passages à zéro **90 Hz** puis **876,7 Hz**. Le code retime le son entier contrairement à son commentaire. |
| DK-02 | Volume 0, amplitude 0,4 ; amplitude 0,8 et gain +6 dB sans limite post-gain | Volume 0 : PCM crête 0,4. +6 dB : crête 1, **296 544/529 200** échantillons plein niveau. Le plafond de punch en amont ne protège pas de l'écrêtage après gain. |
| DK-03 | Pitch +7, reverse true, loop, volume 1234 ; sauvegarde/relecture du pack | Recette ne conserve que source/gainDb/pad, retour pitch 0, reverse false, one-shot, volume 8192. L'édition ne correspond pas au pack. |
| DK-04 | Pack vide ; 24 sources toutes indisponibles | Structure vide acceptée. AIF avec 24 sources manquantes : **format conforme, 12 s, crête 0, six rôles 0**. Le transfert ne vérifie pas mat.missing avant envoi ; ancien check CLI vérifie le type numérique des lignes, pas leur valeur ou le PCM. |
| DK-05 | Une seule source déclarée grave, non analysée | 24 références, **1 source unique**, 6 rôles 0. Le secours utile en brouillon ne prouve pas la couverture sonore. |

Résultats exacts : [recette Node synthétique](audits/2027-01-01/drumkit-mesures.json). Sources : [op1Composite.ts](../src/services/op1Composite.ts#L121-L242), [op1Pack.ts](../src/services/op1Pack.ts#L108-L155), [materializePack](../src/services/op1Pack.ts#L197-L245), [op1PackTransfer.ts](../src/services/op1PackTransfer.ts#L118-L149), [verifyMaterialized CLI](../tools/fabrique-pack-batterie.mts#L381-L438), [planKitPlacement](../src/services/op1KitPlacement.ts#L479-L611). Voir A01/A02 de la PR UI pour les 24 pads sans PCM et le ZIP vide.

Autres écarts confirmés en lecture de code :
- Le CLI trie les noms puis prélève les premiers quota avant mesure ([L472–543](../tools/fabrique-pack-batterie.mts#L472-L543)). La famille de base choisit 5 kicks, 4 snares, 4 hats, 3 claps, 3 cymbales, 3 percussions, 2 basses. Donc pas de réservation de véritables sons mélodiques/FX/loop aux huit dernières cases ; profils spécialisés parfois beaucoup de boucles et trop peu de percussions.
- La famille spectrale n'est pas un instrument : tom grave, basse et kick peuvent partager une mesure. « Aigu long » ne suffit pas à identifier vocal, note, FX ou loop. La mesure doit qualifier un candidat déjà identifié, jamais inventer un rôle absent.
- Vérifier le gain appliqué une fois : volume hardware APPL, gain source en PCM et niveau de préécoute sont distincts. Re-mesurer le composite après toutes transformations. L'alias/deuxième pad est un choix de recette, pas une preuve de son unique.

## 3. Contrat sonore AZ 24 : positions stables, contenu professionnel

Conserver ROLE_PADS et PAD_SUGGESTED_FAMILY verrouillés. Ne pas remettre en cause le protocole firmware. Ajouter un rôle sémantique et une preuve acoustique par pad, séparés. Exemple de budget temporel **proposé** redistribuable par style :

Les noms de touches ci-dessous comptent à partir de C1 (note MIDI du premier pad dans l'application). Sur le clavier de l'OP-1, le pad 1 est un fa.

**Les pads 15 à 24 ont changé** : ils portent maintenant de la batterie (toms, kick, caisse claire, clap, charlestons, cymbales, percussion), voir [CONVENTION.md §4](../CONVENTION.md). Les lignes 15 à 24 ci-dessous sont l'ancienne proposition.

| Pad | Touche | Rôle | Choix sonore / utilité | Budget |
|---:|---|---|---|---:|
| 1 ★ | C1 | Kick principal | impact sec + assise | 0,30 s |
| 2 | C#1 | Kick variante | rond, soft/analogique | 0,28 s |
| 3 | D1 | Kick accent | plus lourd/court/coloré | 0,38 s |
| 4 ★ | D#1 | Snare principale | attaque + corps | 0,32 s |
| 5 | E1 | Snare variante | ghost, rim/cross-stick ou couleur | 0,36 s |
| 6 ★ | F1 | Clap principal | clair et distinct de snare | 0,22 s |
| 7 | F#1 | Clap variante | humain, sec/coloré ou snap | 0,25 s |
| 8 ★ | G1 | Hat fermé | court, propre | 0,10 s |
| 9 | G#1 | Hat fermé variante | doux/hard ou shaker court | 0,14 s |
| 10 ★ | A1 | Hat ouvert | queue distincte | 0,42 s |
| 11 | A#1 | Cymbale | crash/ride/bell selon genre | 0,62 s |
| 12 ★ | B1 | Tom bas | relance, percussion grave | 0,30 s |
| 13 | C2 | Percussion médium / rim | contretemps, articulation | 0,22 s |
| 14 | C#2 | Percussion haute | shaker/clave/métal/tom haut | 0,24 s |
| 15 | D2 | 808/sub | fondamentale connue | 0,85 s |
| 16 | D#2 | Bass stab variante | note ou enveloppe distincte | 0,65 s |
| 17 | E2 | Stab harmonique A | sec, note documentée | 0,65 s |
| 18 | F2 | Stab harmonique B | complément compatible | 0,65 s |
| 19 | F#2 | Lead accent tonal | note claire ou accent mélodique percussif | 0,55 s |
| 20 | G2 | Vox/chop/objet A | souffle, syllabe ou texture originale autorisée | 0,40 s |
| 21 | G#2 | Vox/chop/objet B | réponse distincte, pas doublon | 0,40 s |
| 22 | A2 | FX transition | court riser/downlifter/texture | 0,60 s |
| 23 | A#2 | FX impact | glitch/noise hit/reverse intentionnel | 0,60 s |
| 24 | B2 | Fill / break court / boucle | fragment original ou autorisé calé, sans accélération implicite | 1,65 s |

★ : six fonctions rythmes (1/4/6/8/10/12). Somme 11,15 s (491 715 frames), réserve 0,85 s (37 485 frames) pour queues/fades, total 529 200. Un son de 100 ms dans une fenêtre 300 ms reste 100 ms + silence. Si budget insuffisant, choisir une version courte, redistribuer, couper proprement la queue ou refuser ; ne jamais déformer involontairement pitch/transitoires. Une mesure à 120 BPM dure 2 s ; le budget 1,65 s exige plus de réserve ou un fragment rythmique complet. Pas de boucle compressée silencieusement.

**Profils** :
- **AZ DRUM PRO** : 24/24 jouables et sources valides, objectif 24 variants/sources distinctes, six ancrages uniques reconnus/confirmés et fonctions couvertes. Un alias/fallback involontaire bloque le label Pro ; une variante créée intentionnellement est distincte par sa transformation documentée.
- **AZ COMPACT / spécialisé** : 24 pads jouables, 18–23 sources distinctes si besoin et alias déclarés ; aucun claim 24 sons uniques. Piano, FX, voix, 808 peuvent rester spécialisés ; si noyau absent, pas de prétention « Drum Pro compatible rythmes ». Pas de renommage des identifiants existants, seulement profil/version explicites.
- **Brouillon** : manque, incertitude, signal non chargé ou silence volontaire. Peut être sauvegardé comme recette distincte, pas vendu ou envoyé comme kit pro.

## 4. Sélection : qualité avant ordre alphabétique

1. **Inventorier** en lecture seule : identifiant, chemin relatif, SHA-256, identité PCM si décodée, taux/durée/canaux, famille et rôle, note/BPM, niveau, provenance/licence. Sources originales intactes ; aucun fichier audio utilisateur exporté dans Git public.
2. **Intention** : choisir style, caractère, référence de niveau et profils CLEAN/COLOR. Former pools par fonction réelle avant mesure spectrale ; mesurer les candidats compatibles, éliminer doublons et fichiers non décodables.
3. **Réserver les six rôles** : type fiable, durée, transitoire et fréquence ; pas de grave générique attribué comme kick parce qu'il est grave. Les variantes contrastent : soft/hard, sec/coloré, queue courte/longue, note distincte. Un kit de style ne doit pas contenir un fallback générique sans avertissement.
4. **Remplir les autres cases par rôle** et non par seul ordre de fréquence ; quand famille mesurée et étiquette divergent, documenter exception. Score de choix déterministe : compatibilité style/rôle, état technique, complémentarité, durée/budget, puis stabilité de tri.
5. Écouter les couples kick/sub, snare/clap, hat fermé/ouvert et percs. Cohérence immédiatement jouable, sans rééquilibrer 24 touches à chaque chargement. Vérifier le mix de frappes combinées sur une machine autorisée plus tard.
6. **Rendre et re-mesurer** le PCM final : alignement, niveau, durées, diversité, six rôles. Une nouvelle source ou un paramètre changeant invalide la qualification.

### Qualité du signal, sans détruire la personnalité

- Masters : garder le taux et profondeur originaux (24 bit si source réelle), les conversions ne créent pas de détail. Traitement non destructif sur copie. DSP maîtrisé avant conversion finale OG ; EP-133 et autres matériels distincts.
- Mesures réelles : crête dBFS, RMS sur partie active, crest factor, DC, clipping, silence, bruit, durée/transitoire, centroïde/fondamentale lorsque pertinente. LUFS n'est pas RMS. La [recommandation EBU R128](https://tech.ebu.ch/publications/r128/) concerne des programmes ; [EBU Loudness](https://tech.ebu.ch/loudness) décrit notamment 400 ms momentary et 3 s short term. Notre -18 LUFS actuel est une préférence interne et pas une norme par one-shot. Un hat de 100 ms mérite RMS actif, crête et écoute de référence, non une compression automatique pour atteindre -14/-18 LUFS.
- CLEAN : gain modéré, dynamique et attaques intactes, notamment Jazz/Brushes. COLOR/PUNCH : compression/enveloppe/saturation volontaires par genre, paramètres persistés et comparaison à niveau égal. Pas de ratio 6:1 imposé à chaque percussion.
- Après **tous** les gains et le downmix : cible de départ crête PCM ≤ -1 dBFS, zéro NaN/Inf, zéro écrêtage involontaire. Mesurer true peak séparément seulement si réellement suréchantillonné. Baisser le gain, jamais compter sur clamp pour équilibrer. Aligner la perception, pas toutes les amplitudes.
- Réglages de départ pour écoute, non standards : kick/snare principaux crête -6 à -3 dBFS, hats/percs secondaires -12 à -6, basse stable, FX selon intention ; marge pour voix simultanées. Ne pas égaliser soft et hard au point de détruire la dynamique.
- Conserver l'attaque ; fade d'entrée très court seulement si clic, fade de sortie adapté à la queue (2–10 ms en fin de one-shot comme départ). Si une résonance longue est écourtée, rapporter la décision. Pas de microfade qui efface systématiquement le punch.
- Mono : mesurer énergie par canal et après somme ; alerte proposée perte >6 dB sur zone active, choix de source/canal/phase après contrôle. Pas de silence dissimulé.
- Taux source → taux cible uniquement par resampling correct sans hauteur involontaire. Basses/notes/accords avec fondamentale connue ou estimée (incertitude), boucles tempo/métrique explicités, éléments non tonals sans note inventée. Une transposition de pad voulue est un réglage différent. Garder la cohérence tonale des stabs de la même famille.

## 5. Les 50 signatures sonores de la gamme

Intentions de sélection, pas un inventaire de sons disponibles. Chaque ligne complète le noyau 24 décrit ci-dessus. Une spécialité peut rester une boîte de sons, mais son profil Drum Pro exige les ancrages. Utiliser uniquement des sons originaux ou une bibliothèque autorisée ; pas de reprise de riffs, hooks, musique de jeu ou phrases protégées.

| Identifiant | Noyau rythmique | Signature / extras |
|---|---|---|
| AZ_808_KIT | Kick grave, snare sèche/clap, hats nerveux | Deux sub/808 accordées, attaque + tenue, stab/FX bref ; kick et 808 complémentaires. |
| AZ_HIPHOP_KIT | Kick poids, snare bois, clap humain, rim/hat doux | Basse chaude, stabs soul originaux, texture bande/vinyle autorisée. |
| AZ_LOFI_KIT | Kick rond, snare douce, hat filtré, shaker | Sub feutrée, accord court, texture analogique séparée du noyau. |
| AZ_HOUSE_KIT | Kick club net, clap large et sec, hats ouverts | Bass stab, accord percussif, FX court ; équilibre polyphonique. |
| AZ_HOUSE2_KIT | Kick organique, snare/clap secs, ride léger | Basse et stabs différents de HOUSE, percs groove. |
| AZ_TECH_HOUSE_KIT | Kick compact, clap minimal, hats courts, rim | Bass stab, micro-textures, glitch propre, peu de queues. |
| AZ_DISCO_KIT | Kick funk, snare/rim, hats/ride articulés | Bass/pluck chaleureux, stabs, percs dance et dynamique. |
| AZ_FUTURE_HOUSE_KIT | Kick bref, clap/snare brillante | Basse rebond, stabs synthé et réponse métallique. |
| AZ_ELECTRO_KIT | Kick analogique, snare bruitée, hats métalliques | Sub et blips FM, lead bref, objet/voix originale, zap. |
| AZ_ELECTRO_CLUB_KIT | Kick incisif, clap puissant, hat club | Basse et stabs plus énergiques, impact contrôlé ; distinct ELECTRO. |
| AZ_TECHNO_KIT | Kick rond/sec, snare/clap techno, ride | Sub/rumble séparé, perc métal, accent minimal. |
| AZ_TECHNO2_KIT | Kick hard à caractère, variante clean, snare métal | Rumble court, bruit industriel, lead/FX ; saturation documentée. |
| AZ_ACID_KIT | Kick sec, clap, hats fermé/ouvert | Deux stabs acid accordés, accent résonant, bruit maigre. |
| AZ_INDUSTRIAL_KIT | Kick profond, snare métallique, clanks | Bass sombre, objets et impacts originaux, filtre coloré. |
| AZ_BASS_KIT | Kick compact, snare claire | Basses de fondamentale connue, variantes stab/texture. |
| AZ_SUB_KIT | Kick agile, éléments hauts légers | Sub courte/tenue, fondamentale et marge de crête. |
| AZ_DUBSTEP_KIT | Kick net, snare massive, hats précis | Basses texturées originales, glitch/reverse, attaque séparée. |
| AZ_DNB_KIT | Kick/snare nerveux, hats/shaker courts | Fill issu de hits autorisés/originaux ; break court sans retiming implicite. |
| AZ_AMBIENT_KIT | Percs douces, kick faible, clap discret | Pad court, souffle/air et impacts suspendus ; spécialisé si nécessaire. |
| AZ_LATIN_KIT | Kick discret, cross-stick/clap, shaker/conga | Bongos/congas alternatifs, clave, accents compatibles. |
| AZ_REGGAE_KIT | Kick rond, rim/snare, hat/shaker | Basse, stabs de contretemps, écho court. |
| AZ_GARAGE_KIT | Kick rebond, snare/clap syncopés, hat/shaker | Bass stab, accord/chop autorisé, hauteur claire. |
| AZ_CLUB_KIT | Kick/clap dominants, hat ouvert clair | Sub et lead simples, transition et impact. |
| AZ_DANCE_KIT | Kick dance, snare/clap rétro | Bass/stabs claviers originaux, FX rétro, aucun hook connu. |
| AZ_VUB_KIT | Kick compact, snare sèche, hats balancés | Bass wobble court et stab UK, variations micro-rythmiques. |
| AZ_CHIP_KIT | Kick/noise drum, snare bruitée, hat synthétique | Bips isolés/pulse/FM, FX 8-bit originaux. |
| AZ_PO_KIT | Kick digital, snare/clap minimal, hats brillants | Accent pocket, glitch/blip et textures originales. |
| AZ_SF_KIT | Kick/impact, snare et perc arcade | Accent sci-fi, hit/laser/objet court, signature rétro indépendante. |
| AZ_VOX_KIT | Noyau bouche/perc original si approprié | Souffles et syllabes propres/autorisées, pas de phrase d'artiste. |
| AZ_FX_KIT | Petits impacts, noyau spécialisé | Glitch, noise sweep, riser/downlifter, claquement objet. |
| AZ_JAZZ_KIT | Kick naturel, snare/rim, ride/hat, tom et ghost | Soft/hard, percs et accord bref ; dynamique préservée. |
| AZ_ACOUSTIC_KIT | Kick naturel, snare/cross-stick, hats, crash, tom | Articulations, room contrôlé, stab live isolé. |
| AZ_TRANCE_KIT | Kick serré, clap et hats brillants | Sub note, stabs/lead trance originaux, transition courte. |
| AZ_METAL_KIT | Kick précis, snare live, ride/crash, tom | Variantes forte/faible, impact et stabs guitare autorisés. |
| AZ_TOMS_KIT | Six ancrages si Drum Pro, tom grave/médium/aigu | Tom supplémentaire, conga/bongo et notes de percussion. |
| AZ_PERC_KIT | Noyau compact, rim/clap, shaker/perc | Métal/bois/peau/objet, variantes d'articulation. |
| AZ_BRUSHES_KIT | Kick doux, snare brosses, rim et ride | Sweep bref, ghost, queue naturelle, traitement CLEAN. |
| AZ_SALSA_KIT | Kick/tumba, clap/cross-stick, hats/ride | Clave, campana, conga, accents timbales. |
| AZ_CRACKLE_KIT | Kick/snare propres, variante patinée | Crackle et objets analogiques autorisés, séparés du noyau. |
| AZ_ORCHESTRAL_KIT | Impact bas, snare, cymbales, tom percussif | Stabs originaux/licenciés, textures acoustiques. |
| AZ_GOSPEL_KIT | Kit live chaud, clap humain, hats articulés | Accord clavier/voix originale autorisée, réponse, note racine. |
| AZ_GLITCH_KIT | Noyau sec, snare digitale, hat granuleux | Microperc, dataperc, reverse/FX, variations réelles. |
| AZ_DUB_KIT | Kick deep, rim/hat, perc espacée | Sub courte, stab humide/sec, écho en hit séparé. |
| AZ_SYNTHWAVE_KIT | Kick rond, snare gated-style, hats rétro | Bass/stabs synthé originaux, bruit/FX. |
| AZ_FUNK_KIT | Kit live, kick rond/ghost snare, ride et shaker | Basses percussives et stabs originaux, dynamique. |
| AZ_ROCK_KIT | Kick/snare live, hats, toms/crash | Rim, ride et variantes, guitare courte autorisée. |
| AZ_WORLD_KIT | Percussions graves/aiguës, kick/clap adaptés | Bois/peau/métal, stabs originaux, provenance réelle. |
| AZ_GUITAR_KIT | Noyau Drum Pro si version mix, sinon spécialisé | Muted/pluck, notes et stabs accordés, pas de riff protégé. |
| AZ_PIANO_KIT | Noyau léger si mix, sinon spécialisé | Notes isolées, attaques différentes et accords originaux. |
| AZ_MIX_KIT | Six meilleurs ancrages testés, cohérence | Sélection transversale équilibrée, rôle utile de chaque pad. |

Pour chaque kit, dresser l'inventaire de candidats et de manques par rôle, preuve des sources et licence. Ne pas réimporter des sons déjà présents. Si un kit manque de matière, le documenter, non le remplir de doublons fictifs.

## 6. Recette et stockage : la qualité ne doit pas disparaître à la réouverture

Distinction **recette sauvegardée** (brouillon possible), **rendu contrôlé** (source/PCM/markers vérifiés), **transféré/testé sur instrument** (preuve matérielle). Ne pas assimiler ces statuts.

Proposition de schéma pack V2, rétrocompatible lecture v1 et noms AZ : pour chaque pad, rôle attendu + rôle mesuré, source relative et SHA-256, hash PCM, alias éventuel, gain source, volume matériel, pitch/reverse/playmode, point IN/OUT source et nombre de frames audio, bornes du slot, fades, métriques avant/après, note/BPM, profil traitement. En tête target, version encodeur/convention, style, nom, version, date, hash du rendu PCM+marqueurs (distinct des métadonnées), total/uniques/prêts/manquants/muted, provenance/droits, cover relative. Pas de transmission de fichiers privés par le rapport.

- Préécoute et export utilisent le même pipeline et la même recette. Même source/hash + mêmes paramètres → même PCM et marqueurs. Si hash source change, statut obsolète, recheck.
- AIFF OG : 529200 frames mono 44,1k 16 bits, durée exacte 12 s, 24 marqueurs valides, APPL, aucune tranche non intentionnellement silencieuse, ni overlap illégal. Les alias firmware sont documentés et testés instrument avant promesse de lecture native par marqueur égal.
- Chaque rôle pro est dans 1..24, six ancrages distincts, sources décodées et métrique réelle. Toute source manquante ou PCM vide accidentel bloque export/envoi pro ; brouillons ouvrables et conservés, silence intentionnel déclaré. Ne pas confondre nombre de marqueurs avec diversité des sons.
- Volume matériel APPL et gain PCM ne s'appliquent pas deux fois ; préécoute doit reproduire le comportement documenté de la machine. DSP prévisualisé, puis relecture du fichier rendu et de chaque tranche.
- Revoir le check CLI : code retour non nul pour manque/écrêtage/silence/role absent/dup non autorisé ; aucun touché sur le stock. Vérification du congé et de l'identité du fichier avant matériel. Comparer les sources autorisées sans les republier.

| Recette rouge→vert | Résultat attendu |
|---|---|
| Sinusoïdes 440 Hz 0,1/1 s, budget supérieur/inférieur | Fréquence 440 ± tolérance mesurée ; silence de marge, pas squeeze ; queue coupée proprement si nécessaire. |
| 24 fenêtres, taux 44,1/48/96 kHz, longs sons | 529200 frames exactes, bornes toutes valides ; impossible → diagnostic explicite. |
| Volume 0, gain +6/+12 dB | Contrôles cohérents, 0 vraiment silencieux en audition prévue, aucun clipping involontaire PCM. |
| Pitch/reverse/loop/volume personnalisés | Paramètres et rendu conservés sauvegarde/relecture ; v1 lu sans perte du comportement prévu. |
| 1 ou 24 sources absentes, pack vide | Pas de badge prêt ni de bridge.sendPack ; message précis pad/source. |
| 1 source répétée | 24 références, 1 distinct, non pro ; alias signalés. |
| Données de manifeste sans PCM | Résolution à la demande ; export bloqué tant que sources nécessaires non chargées. |
| Type ambigu ou manque de six ancrages | Ne pas inventer une preuve : rapporter le manque/exception. |
| Changement de fichier source | Hash changé → qualification invalidée, jamais substituer le mauvais son. |
| Vérificateur CLI sur copie | Échec avec code retour et contrôle nommé pour source manquante, PCM silencieux ou roles 0. |

## 7. Comparaison objective : comment savoir si nous faisons mieux ?

Portes hors score : format, durée, validité PCM, absence de clipping accidentel, 24 emplacements prêts selon profil, source/licence, absence d'informations fictives, conservation des réglages. Une porte rouge bloque le statut Pro.

| Axe | Note /100 |
|---|---:|
| Couverture réelle, diversité / alternatives utiles | 25 |
| Cohérence du caractère et intention du genre | 20 |
| Qualité transitoires, queues, hauteur préservée | 20 |
| Équilibre des niveaux / dynamique / jeu polyphonique | 15 |
| Fidélité technique de réouverture/export | 15 |
| Fiche, provenance, ergonomie et mapping | 5 |

Seuil de départ proposé : 85/100 + toutes portes vertes, à calibrer sur 3 pilotes. Mesures et écoute humaine distinctes, aucune note d'écoute sans audition. Comparaison A/B à niveau égal, même monitoring, même ordre de rôles, versions avant/après. Si l'opérateur dispose de concurrents légalement accessibles, il pourra fournir les extraits/fichiers qu'il choisit pour étude interne ; pas de récupération externe de leurs sons. Comparer la documentation et les méthodes d'abord, puis les seuls sons autorisés. Tester ensemble kick+sub, snare+clap, hat fermé/ouvert et percs, absence de coupure non voulue, différences utiles et facilité de jeu.

### Première vague pilote

- **AZ_HIPHOP_KIT** : mix complet chaud, choix d'alternatives, texture distincte de l'attaque.
- **AZ_TECHNO_KIT** : kick/sub, énergie et headroom des frappes combinées.
- **AZ_JAZZ_KIT** : articulation et dynamique CLEAN, pas de punch imposé.
- Puis 808, REGGAE, chaque famille à la suite. Mesurer l'état des 50 kits avant remplacement de masse ; s'il manque un son, noter le rôle et vérifier le stock, pas combler silencieusement.

## 8. Ordre opérationnel Vibe

Lire la convention, l'audit UI et l'implémentation actuelle. Une fois le moteur/contrôle corrigé, relever dans la bibliothèque autorisée, en lecture seule, les 50 recettes et leur SHA, total de pads/sources distinctes/résolues/manquantes, famille, six rôles, niveau et durée du rendu temporaire. Rapport agrégé par kit, liste des rôles à compléter, candidats autorisés, version du moteur. **Pas** de --apply, --machine, purge, déplacement ni remplacement sur le stock ; ne pas se fier à l'ancien --check seul.

Préparer trois pilotes sur copies séparées, conserver les versions et pochettes existantes. En Git uniquement rapports non sensibles, code de test et captures expurgées ; aucun son propriétaire. Si une porte est rouge, corriger et rejouer le test avant statut prêt. Opérateur valide le son, et la recette physique se fait plus tard sur le matériel exact, après sauvegarde. Réunion des versions via PR normale. L'objectif est un kit de qualité réellement jouable, pas un chiffre spectaculaire.
