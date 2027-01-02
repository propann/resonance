# Convention des sons, kits et patchs de Resonance

**Version 4 · 02/01/2027. Ce document fait foi.** Si un autre texte du projet dit le contraire, c'est celui-ci qui a raison.
Cible : **OP-1 original**. L'OP-1 Field et l'EP-133 ont d'autres formats (§6).

Les tableaux sont écrits à partir du code. Pour changer une règle : modifier le code, lancer `npm run convention`, relire le résultat. Un test refuse tout écart entre le code, ce document et [`docs/convention-sons.json`](docs/convention-sons.json), la même chose lisible par un programme.

## 0. Pour une IA qui travaille ici

1. **Lire `docs/convention-sons.json`** pour les valeurs. Ne pas les recopier ailleurs, ne pas les deviner.
2. **Le nom et le dossier sont des indices, pas des preuves.** Dans la vraie bibliothèque, on trouve un `AZ_Clap_…` rangé dans les charlestons. Ce qui compte est la mesure du son.
3. **Dans le doute, répondre « à vérifier ».** Ne jamais inventer une note, un tempo, un style ou un son manquant.
4. **Proposer, ne pas appliquer.** Aucun déplacement, renommage ou écrasement sans accord. L'original est toujours conservé.
5. **Un pad sans bon candidat reste vide et signalé.** Pas de doublon, pas de fichier à plusieurs sons, pas de famille « presque pareille ».

Le format de réponse attendu d'un agent est dans [CONTRAT-AGENT-IA-AUDIO.md](docs/CONTRAT-AGENT-IA-AUDIO.md).

## 1. Où ranger un son

Deux grandes familles seulement : les sons seuls et les boucles. Ce qui arrive passe d'abord par `00_RECEPTION`.

<!-- convention:dossiers -->
| Type | Dossier |
| --- | --- |
| `808` | `01_ONE_SHOTS/02_BASS_808` |
| `kick` | `01_ONE_SHOTS/01_DRUMS/01_KICKS` |
| `snare` | `01_ONE_SHOTS/01_DRUMS/02_SNARES` |
| `hihat` | `01_ONE_SHOTS/01_DRUMS/03_HATS` |
| `clap` | `01_ONE_SHOTS/01_DRUMS/04_CLAPS` |
| `cymbal` | `01_ONE_SHOTS/01_DRUMS/05_CYMBALS` |
| `percussion` | `01_ONE_SHOTS/01_DRUMS/06_PERCS` |
| `bass` | `01_ONE_SHOTS/02_BASS_808` |
| `lead` | `01_ONE_SHOTS/03_MELODIC` |
| `pad` | `01_ONE_SHOTS/03_MELODIC` |
| `vocal` | `01_ONE_SHOTS/04_VOCALS` |
| `fx` | `01_ONE_SHOTS/05_FX_TEXTURES` |
| `multi-sound` | `01_ONE_SHOTS/06_KITS_MULTI` |
| `other` | `01_ONE_SHOTS/07_A_VERIFIER` |
| `drumLoop` | `02_LOOPS/01_DRUM_LOOPS` |
| `melodicLoop` | `02_LOOPS/02_MELODIC_LOOPS` |
| `vocalLoop` | `02_LOOPS/03_VOCAL_LOOPS` |
| `textureLoop` | `02_LOOPS/04_TEXTURES` |
<!-- /convention -->

Les kits et patchs finis vont dans `03_HARDWARE/OP-1_DRUM_PATCHES` et `03_HARDWARE/OP-1_SYNTH_PATCHES`.

## 2. Comment nommer un son

`AZ_Type_Nom_Note_BPM.wav`, 64 caractères au plus. Le type est écrit en toutes lettres.

| Partie | Quand | Exemple |
|---|---|---|
| `AZ` | toujours | `AZ` |
| Type | toujours | `Kick`, `Snare`, `Hihat`, `Clap`, `Cymbal`, `Percussion`, `808`, `Bass`, `Lead`, `Pad`, `Vocal`, `Fx`, `Loop`, `Multi-sound` |
| Nom | toujours | `Electro_Rim_03` |
| Note | seulement si elle est **mesurée** ; jamais pour un kick, une caisse claire, un charleston, un clap, une cymbale ou une percussion | `Cm` |
| BPM | seulement pour une boucle dont le tempo est mesuré | `128` |

Le type n'est dit qu'une fois : « Kick Deep » rangé en kick devient `AZ_Kick_Deep`, pas `AZ_Kick_Kick_Deep`.

### Quand le nom d'origine contredit notre classement

`AZ_Clap_VEH3_Percussion_120` : `Clap` est un ancien verdict de l'application, `Percussion` est le mot du fabricant. **Le mot du fabricant l'emporte**, s'il ne nomme qu'une seule famille. Un tom, un conga, un cowbell ou un shaker est une percussion ; un rimshot est une caisse claire.

- `npx tsx tools/audit-rangement.mts <bibliothèque> --out <rapport.json>` liste ces sons, sans rien déplacer.
- `npx tsx tools/corriger-rangement.mts <bibliothèque>` montre la correction ; `--apply` la fait, `--annuler <journal>` la défait. Toujours avec l'accord du propriétaire.

### Ce que l'IA a le droit de décider

`machine-tri.mts --avis` croise deux témoins : le mot du fabricant et l'écoute de l'IA (`avis-tri.py`).

| Nom | IA | Résultat |
|---|---|---|
| dit une famille | lui donne au moins 25 % | rangé |
| dit une famille | entend autre chose | « À vérifier » |
| muet | réseau v7 : kick, caisse claire, percussion à 70 % ; lead, voix à 80 % ; basse à 85 % ; effet à 90 % | rangé |
| muet | moins sûre | « À vérifier » |

Les seuils du réseau v7 voyagent dans son rapport (`alone`). Charleston, clap et cymbale sans nom vont toujours « À vérifier ».

### Les boucles

Une boucle va dans batterie, mélodie, voix ou texture. `corriger-rangement.mts --decisions` accepte `boucle` au lieu de `type`. Un balayage ou une montée (`sweep`, `riser`) n'est pas une boucle : il va dans les effets. Un rythme entier (`Housebeats`, `Fills`) n'est pas un son seul : il va dans les boucles de batterie.

### Les sons proches

`tools/sons-proches.py` écoute les sons seuls rangés et écrit `_MANIFEST/sons-proches.json`. Le bouton « Sons proches » de chaque ligne le lit. **À relancer après un rangement** (`--part 0/1`, puis `--assemble`) : seuls les sons nouveaux sont écoutés.

### Les frappes découpées dans une boucle

Une découpe s'appelle `AZ_Type_<nom de la boucle>_Coupe04.wav`. Le nom de la boucle donne l'origine et le style, **jamais la famille** : un coup pris dans « Rock Beat » peut être un kick ou une caisse claire.

**Une découpe va toujours dans `07_A_VERIFIER`, et n'entre jamais dans un kit.** Écoute humaine du 02/01/2027 : 8 justes sur 29 découpes rangées par l'IA et la mesure, car deux sons tombent souvent ensemble. Seule l'oreille les range.

Un son que personne ne sait nommer va dans `01_ONE_SHOTS/07_A_VERIFIER`, jamais dans la batterie ni dans les effets. Un kit de batterie n'y prend rien.

### Le pack d'origine

Le nom du pack (« Jazz Funk Kit », « Hip Hop Kits ») est gardé en étiquette dans le catalogue (`tags`). Il donne le **style** à la fabrique de kits quand le nom du son ne le dit pas ; il ne donne jamais la famille. `corriger-rangement.mts --decisions` le pose avec `pack`.

### Autres règles d'écoute

Un dossier fourre-tout (« Drums & Percussion ») ne prouve rien. Une boucle sans mot de boucle doit attaquer au moins trois fois ; sinon c'est un son seul. `SFX` désigne un bruitage, jamais une boucle.

Les codes à trois lettres (`KCK`, `SNR`…) sont une option du renommage en masse, pas la règle de la bibliothèque.

## 3. Niveaux

| Où | Règle |
|---|---|
| Son seul rangé | vers **-18 LUFS**, crête réelle au plus **-0,5 dB** |
| Boucle rangée | vers **-14 LUFS**, même crête |
| Pad dans un kit fini | crête au plus **-1 dB**, appliquée au rendu |
| Gain automatique | au plus **12 dB**, en plus ou en moins |

- Le LUFS mesure le volume **ressenti**, selon la norme ITU-R BS.1770. Les cibles -18 et -14 sont **notre choix**, pas une norme.
- Cette norme découpe le son en blocs de 400 ms. Un son plus court est mesuré d'un seul bloc : bon repère pour comparer, pas une valeur officielle.
- Avant le 01/01/2027, le calcul sous-estimait beaucoup les sons graves. Les sons réglés avec lui portent un volume différent ; `verifier-tri` les compte à part.
- Dans un kit, chaque touche vise la crête de sa ligne au §4 (`KIND_PEAK_DBFS`) : kick et caisse claire devant, charlestons, shaker et cymbales derrière. C'est l'équilibre médian des kits d'usine. La fabrique et le remplissage automatique de l'application le font ; un écart de plus de 6 dB est signalé, pas refusé.

## 4. Kit batterie (OP-1 original)

**Le fichier** : AIFF mono, 16 bits, 44 100 Hz, **12 secondes pour les 24 pads ensemble**, soit 0,5 s par pad en moyenne.

**Les pads** : de gauche à droite sur le clavier, qui commence sur un **fa** (F). Les ★ sont les six repères utilisés par le séquenceur de rythmes ; leur place ne bouge jamais.

**L'ordre est celui des kits d'usine de l'OP-1** (firmware officiel 246), depuis la version 4. Une séquence créée sur un kit d'usine se rejoue donc sur un kit AZ : kick, caisse claire, clap et charlestons tombent sur les mêmes touches.

<!-- convention:pads -->
| Pad | Touche | Son attendu | Type | Repère | Crête | Kit d’usine OP-1 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | F | Kick 1 | `kick` | ★ kick | -1,5 dB | Kick 14/14 |
| 2 | F# | Kick 2 | `kick` |  | -1,5 dB | Kick 14/14 |
| 3 | G | Snare 1 | `snare` | ★ snare | -1 dB | Caisse claire 11/14 |
| 4 | G# | Snare 2 | `snare` |  | -1 dB | Caisse claire 9/14 |
| 5 | A | Rimshot | `snare` |  | -3,5 dB | Rimshot ou frappe courte |
| 6 | A# | Clap | `clap` | ★ clap | -3,5 dB | Clap 13/14 |
| 7 | B | Tambourin / Shaker | `percussion` |  | -7 dB | Tambourin, son aigu 13/14 |
| 8 | C | Tom grave | `percussion` | ★ tom | -4 dB | Tom ou 2ᵉ charleston |
| 9 | C# | Hi-Hat Closed | `hihat` | ★ chat | -6,5 dB | Charleston fermé 14/14 |
| 10 | D | Tom médium | `percussion` |  | -4 dB | Tom ou 2ᵉ charleston |
| 11 | D# | Hi-Hat Open | `hihat` | ★ ohat | -6 dB | Charleston ouvert, son aigu 14/14 |
| 12 | E | Tom aigu | `percussion` |  | -4 dB | Tom ou 2ᵉ charleston |
| 13 | F | Perc 1 | `percussion` |  | -4,5 dB | Percussion |
| 14 | F# | Ride | `cymbal` |  | -7,5 dB | Ride, le plus souvent |
| 15 | G | Perc 2 | `percussion` |  | -4,5 dB | Percussion |
| 16 | G# | Crash | `cymbal` |  | -7 dB | Crash, le plus souvent |
| 17 | A | Perc 3 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 18 | A# | Perc 4 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 19 | B | Perc 5 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 20 | C | Perc 6 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 21 | C# | Perc 7 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 22 | D | Perc 8 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 23 | D# | Perc 9 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
| 24 | E | Perc 10 | `percussion` |  | -4,5 dB | Libre, surtout percussion |
<!-- /convention -->

La dernière colonne dit ce qu'on trouve dans les 14 kits d'usine faits d'échantillons. « 11/14 » = 11 kits sur 14. Le relevé vient de mesures et de l'écoute de l'IA, pas d'une écoute humaine ; il rejoint le manuel (§6.6). Détail : [CONVENTION-KITS](docs/CONVENTION-KITS.md).

**Comment choisir le son de chaque touche** :
- Touches 1 à 16 : l'instrument demandé, **dit par le nom du son** (`Rim`, `Tom`, `Ride`, `Crash`, `Shaker`…). Sans son nommé, un son du même rayon que la mesure confirme.
- Les trois toms (8, 10, 12) montent du grave vers l'aigu.
- Touches 17 à 24 : libres en usine. Chez nous : des percussions du style. S'il en manque, une deuxième version d'un kick, d'une caisse claire ou d'un charleston **du même style**. Le manuel y montre des basses ; nous n'en mettons pas, un kit de batterie ne contient que de la batterie.

**Ce que la mesure doit confirmer sur les six repères** :

<!-- convention:roles -->
| Repère | Pad | Ce que la mesure doit dire |
| --- | --- | --- |
| grosse caisse (`kick`) | 1 | grave, grave-médium |
| caisse claire (`snare`) | 3 | grave-médium, médium bruité, perc |
| charleston fermé (`chat`) | 9 | aigu court, aigu long |
| charleston ouvert (`ohat`) | 11 | aigu long, aigu court |
| clap (`clap`) | 6 | médium bruité, grave-médium, perc |
| tom bas (`tom`) | 8 | perc, grave, grave-médium |
<!-- /convention -->

La mesure confirme un son déjà identifié ; elle ne suffit pas à le nommer. Un tom, une basse et un kick peuvent se ressembler.

**Les trois niveaux de kit** :

| Niveau | Conditions |
|---|---|
| **pro** | 24 sons différents, six repères confirmés, pas de crête au-dessus de -1 dB, pas de source abîmée, pochette, fichier final contrôlé |
| **compact** | au moins 18 sons différents, les 24 pads jouables, doublons déclarés |
| **brouillon** | tout le reste : se sauvegarde, ne s'envoie pas comme un kit fini |

« Différents » veut dire **son différent**, pas nom différent : on compare le contenu audio.

**Bien composer un kit** :
- Un style clair, annoncé par le nom du kit, et des sons qui vont ensemble.
- Une variante doit servir : kick sec / rond / lourd, caisse claire / frappe sur le bord. Pas deux fois presque le même son.
- Charleston fermé court, ouvert avec une vraie queue. Ne pas promettre que l'un coupe l'autre : le manuel de l'OP-1 original n'en parle pas.
- **Que de la batterie.** Pas de basse, 808, accord, mélodie, voix, effet ni boucle : ces sons vont dans un patch synthé ou un kit « instrument ». On peut toujours en poser un à la main ; le kit quitte alors le rayon « Batterie ».
- Au moins 12 sons sur 24 dans le style annoncé. Sinon, la fabrique refuse le kit : un « kit reggae » sans son reggae est un faux.
- Si 12 secondes ne suffisent pas : choisir un son plus court ou couper proprement la fin. Ne jamais accélérer un son pour le faire entrer.

Le temps conseillé pour chaque pad et les 50 styles de la gamme sont dans [CONVENTION-KITS-PRO](docs/CONVENTION-KITS-PRO-2027-01-01.md) ; l'ordre de remplissage est dans [CONVENTION-KITS](docs/CONVENTION-KITS.md).

## 5. Patch synthé (OP-1 original)

**Le principe** : un seul son, que l'OP-1 joue plus grave ou plus aigu selon la touche. Il faut donc une note claire et une seule.

| Point | Règle |
|---|---|
| Fichier | AIFF **mono**, 16 bits, 44 100 Hz, **6 secondes au plus** |
| Réglages internes | `type: "sampler"`, `synth_version: 1` |
| Note | `base_freq` = fréquence **mesurée** du son, en hertz ; corrigeable à la main |
| Note introuvable | pas de patch : demander la fréquence, ne pas écrire 440 ou do par défaut |
| Autres réglages | entre 0 et 32 767 |
| Interdits | `root`, `start`, `end`, `loop…` : ils n'existent pas dans ce format |
| Bons sons de départ | basse, 808, lead, nappe, voix tenue ; un son seul, pas une boucle |
| À éviter | accord, mélodie, batterie, fichier à plusieurs sons |

**Ce que montrent les 9 patchs d'usine faits d'un échantillon** (le firmware en a 169 ; les 160 autres sont des moteurs de synthèse, sans son enregistré) :

| Point | En usine | Pour nous |
|---|---|---|
| Durée | de 0,47 à 6 s | prendre la durée utile, ne pas allonger |
| Note du son | une vraie note : do (6 fois), la (2), si (1) | un do est pratique ; toujours la note mesurée |
| Départ | presque tous démarrent en moins de 3 ms | couper le silence devant |
| Attaque (1ʳᵉ valeur `adsr`) | 64 à 1 088 : immédiate | partir de 64 |
| Relâchement (4ᵉ valeur) | 6 080 à 15 808 | partir de 10 000 |
| Octave | de -4 à +3 | la régler pour que le son tombe au milieu du clavier |
| Effet ou mouvement (LFO) | au moins un des deux allumé dans 8 patchs sur 9 | laisser éteint, le régler sur la machine |
| Nom | court, en minuscules | pareil dans la machine |

**Bien préparer le son** : attaque nette dès le début, note stable, pas de silence devant, pas de saturation, fin en fondu. L'OP-1 étire le son vers le grave et le raccourcit vers l'aigu : essayer au moins une octave de chaque côté.

**Instrument trop différent entre grave et aigu ?** Un piano se déforme quand on le transpose loin. L'autre méthode est un **kit batterie** avec une note enregistrée par touche, sur deux octaves. Ce n'est plus un patch synthé : il suit alors les limites du §4, et son nom doit dire « instrument », car il n'a pas les six repères de rythme.

## 6. Autres machines

- **OP-1 Field** : fichiers AIFC stéréo, `synth_version: 3`. Archive et écoute seulement. Ne jamais les convertir en silence, ni les envoyer sur l'OP-1 original.
- **EP-133** : export à part, en WAV numérotés. Un kit OP-1 n'est pas un projet EP-133.

## 7. Ce que font les autres

| Constat | Chez nous |
|---|---|
| Teenage Engineering conseille de garder **le même ordre de pads dans tous les kits**, pour changer de kit sans refaire la séquence. | Fait : c'est l'ordre des kits d'usine. |
| Certains éditeurs donnent **un thème par kit** (afrobeat, human beatbox, jeux vidéo) et décrivent ses sons : « 3 kicks, 3 snares, 2 cross-sticks ». | Thème : oui. Fiche du contenu : affichée sous chaque kit dans le studio batterie (`kitContents`), d'après le dossier de chaque son. |
| D'autres kits sont **spécialisés** : 24 grosses caisses, ou 24 caisses claires. | Accepté, mais pas avec la mention « pro », réservée aux kits complets. |
| Les kits complets proposent **3 kicks et 3 à 4 caisses claires**. | 2 kicks, 2 caisses claires, un rimshot et un clap, comme en usine ; les touches 17 à 24 accueillent d'autres versions. |
| Les vendeurs livrent aussi **les sons séparés**, en WAV. | Les sources restent dans la bibliothèque. |
| Les bibliothèques vendues écrivent **la note et le tempo dans le nom**. | Déjà fait, si la mesure est sûre. |

Détail et sources : [CONVENTION-KITS-PRO §1](docs/CONVENTION-KITS-PRO-2027-01-01.md). Étude faite sur des descriptions et des manuels, **sans écouter ni copier de sons** : elle dit comment les kits sont construits, pas lesquels sonnent le mieux.

## 8. Où chaque règle vit dans le code

| Règle | Fichier |
|---|---|
| Résumé complet de la convention | `src/services/soundConvention.ts` |
| Dossiers | `src/services/proFolderOrganizer.ts` |
| Noms | `src/services/sampleNamingConvention.ts`, `src/services/nameTokens.ts` |
| Niveaux visés | `src/services/audioTargets.ts` |
| Mesure du volume | `src/services/audioLoudnessStandard.ts` |
| Pads, repères, placement | `src/services/op1Composite.ts`, `src/services/op1KitPlacement.ts` |
| Niveaux pro / compact / brouillon | `src/services/kitQualification.ts` |
| Formats OP-1 original | `src/services/hardware/op1og.ts` |

Contrôler les kits d'une bibliothèque, sans rien modifier : `npx tsx tools/audit-kits-zones.mts <bibliothèque>`.
