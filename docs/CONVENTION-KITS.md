# Convention des kits batterie AZ (OP-1 disk mode)

> **Le document qui fait foi est [CONVENTION.md](../CONVENTION.md).** Cette page explique seulement comment le programme remplit les pads.

Un kit = un `.aif` 16-bit/44,1 kHz/mono de **12,00 s** (529 200 échantillons,
marqueurs en ticks `× 12,0 / 2³¹`, chunk `APPL/op-1` drum_version 2) + un
`.pack.json` (sources des pads) + une `convention-pads.json` (table du
séquenceur `rythmes`).

## Les kits d'usine, modèle de notre ordre (02/01/2027)

Relevé sur le firmware officiel 246 : 24 kits, dont 14 faits d'échantillons. Chaque touche a été mesurée et écoutée par l'IA (336 sons) ; aucune écoute humaine. Aucun son d'usine n'est copié ici.

| Touche | Trouvé en usine | Durée médiane |
|---|---|---|
| 1, 2 | kick (14/14) | 322 et 377 ms |
| 3, 4 | caisse claire (11/14 et 9/14) | 280 et 240 ms |
| 5 | frappe courte, rimshot | 165 ms |
| 6 | clap (13/14) | 231 ms |
| 7 | tambourin, shaker : son aigu (13/14) | 272 ms |
| 8, 10, 12 | toms, ou autre charleston | – |
| 9 | charleston fermé (14/14) | 157 ms |
| 11 | charleston ouvert, son aigu (13/14) | 299 ms |
| 13, 15 | percussion, variable | – |
| 14 | ride, le plus souvent | 836 ms |
| 16 | crash, le plus souvent | 968 ms |
| 17 à 24 | variable, surtout percussion ; parfois basse ou son joué | 250 à 450 ms |

Un kit d'usine dure de 5,75 à 11,4 s : il ne remplit pas toujours les 12 s. Kicks et caisses claires sont les plus forts (crête vers -0,3 à -1,5 dB), les charlestons plus bas (-6,5 dB), les cymbales aussi (-7 dB).

## Remplissage des 24 pads

L'ordre est dans `PAD_KIND` (`src/services/op1KitPlacement.ts`), le tableau complet dans [CONVENTION.md §4](../CONVENTION.md).

**Un kit de batterie ne contient que de la batterie** (`isDrumSound`, `PAD_KIND`). Le bon instrument va d'abord sur le bon pad ; les règles suivantes ne servent que s'il en manque. La fabrique vérifie en plus le nom et la mesure de chaque son, et range l'ancienne version dans `anciens/`, à effacer une fois les kits validés. `--batterie --sortie <dossier>` prépare les kits hors de la bibliothèque.

Règles, dans l'ordre (`planKitPlacement`) :

1. **Les 6 lignes du séquenceur** (`kick, snare, chat, ohat, clap, tom`) sont
   mesurées et placées sur leurs pads documentés `ROLE_PADS` (kick=1, snare=3,
   clap=6, tom=8, chat=9, ohat=11) — jamais au hasard.
2. **Chaque pad restant reçoit un son réel et utile de sa famille de zone**,
   meilleur candidat d'abord ; si la famille est épuisée, la famille la plus
   proche qui a encore des sons.
3. **S'il manque des sons**, les derniers pads peuvent reprendre la tranche d'un
   autre pad. Le kit reste jouable, mais ces reprises sont comptées comme des
   doublons : il n'est plus « pro ». L'assistant IA, lui, laisse le pad vide et
   le signale.

La table `convention-pads.json` livrée avec le kit est mesurée sur le
composite final (les 6 lignes = les pads retenus, lus dans le fichier qui part).

## Vérification

`fabrique-pack-batterie.mts --check` : 24 marqueurs, 12,00 s, APPL/op-1,
sources toutes résolues. `analyse-machine-op1.mts F:` relit la machine.

## Placement unique et obligatoire (verrouillé)

Quel que soit l'outil qui fabrique un kit — CLI `fabrique-pack-batterie.mts`,
rangement auto du kit builder dans l'app (`autoPopulate24Op1Slots`), ou
l'encodeur de patch (`op1PatchEncoder`) — tous passent par
`planKitPlacement` (`src/services/op1KitPlacement.ts`) et donc par
**`PAD_SUGGESTED_FAMILY`**, la table des zones, exportée et testée
(`op1KitPlacement.test.ts` : « zone convention (locked) » vérifie la table des
24 zones, la cohérence avec `ROLE_PADS`, et qu'un kit synthétique atterrit
zone par zone, 24/24 pads remplis). `fabrique --check` revérifie la structure.

## Mise à jour 2027-01-01 — familles déclarées + convention = pads de rôles

- **La famille déclarée gagne** : le dossier de la bibliothèque triée
  (`01_KICKS`, `02_SNARES`, `03_HATS`, `04_CLAPS`, `05_CYMBALS`, `06_PERCS`,
  `02_BASS_808`, `03_MELODIC`, `04_VOCALS`, `05_FX_TEXTURES`, loops) donne le
  type du son, et donc sa zone — la mesure acoustique seule classe mal certains
  one-shots (un charleston « médium bruité », un bongo « grave-médium »).
  `planOp1Slots` transmet toujours cette famille déclarée à `planKitPlacement`
  (même quand le buffer est mesuré), et chaque rôle est repioché dans la
  famille de son propre pad si le choix global dérape (un tom reste une perc
  sur les pads 8, 10 et 12, jamais une deuxième grosse caisse).
- **La table de convention livrée vaut les pads de rôles** : kick=1, snare=3,
  clap=6, tom=8, chat=9, ohat=11 dès que le pad est rempli, preuve mesurée sur
  la tranche de ce pad (`kitConventionFromSlices` et `planKitPlacement` appliquent
  la même règle — CLI, app et encodeur de patch restent alignés).
- **Audit kit par kit** : `npx tsx tools/audit-kits-zones.mts <bibliothèque>`
  (aussi dans l'app : OUTILS → « Auditer les kits un par un ») vérifie pour chaque
  kit : 24 pads remplis, sources existantes, zone de chaque pad, rôles
  == pads documentés, pochette. L'ancien « 50/50 conformes » ne contrôlait que la
  structure. Contrôle du son, 01/01/2027, 54 kits lus sans modification :
  **0 pro, 10 compacts, 36 brouillons, 8 invalides** ; 13 kits ont 24 sons
  différents, 19 ont leurs six repères confirmés. Causes principales : fichier
  final absent (48 kits), doublons, charleston ouvert qui est en fait un son grave
  (15 kits).

## Évolution professionnelle (01/01/2027)

Voir [AZ DRUM LAB — Convention professionnelle V2](CONVENTION-KITS-PRO-2027-01-01.md) : étude de dix références de fabricants/éditeurs, rôles musicaux précis, budget 24 pads, qualité sonore et 50 signatures AZ, contrôles et cinq défauts du moteur confirmés par fixtures. Le placement reste verrouillé. Les contrôles de qualité sont maintenant dans `kitQualification.ts`. Le contrôle de structure seul ne certifie pas le contenu sonore.

## Une frappe jouable (`hitQuality.ts`)

Un nom et une famille justes ne suffisent pas. La fabrique mesure chaque son et compare huit candidats par touche :

- **Départ** : le silence avant l'attaque est sauté (`sourceStartSec`), le fichier n'est pas modifié. Les anciennes découpes partaient environ 39 ms trop tard.
- **Refus** : son à l'envers ou attaque lente, plusieurs coups, son trop long ou trop faible.
- **IA** (`--avis <avis.json>`, écrit par `avis-tri.py`) : elle écarte un son où elle entend nettement autre chose.
- **Variété** : deux sons presque identiques ne sont pris que s'il n'y a rien d'autre.
- **Fin** : un son raccourci pour tenir dans les 12 secondes s'éteint en 40 ms.

**Le style n'est pas un mot du titre.** « BodyRock » ou « Netherworld » sont des morceaux électro. Les kits joués (`live`) refusent les séries club ; s'il manque des sons, ils prennent de vraies batteries enregistrées (`kin`), comptées dans le style.

## État de la gamme au 02/01/2027

**29 kits refaits dans l'ordre et l'équilibre des kits d'usine**, 24 sons différents chacun, sans découpe et sans écoute humaine. Sur chacun, rimshot, toms, shaker, charleston ouvert, ride et crash portent ce nom dans leur fichier.

| Kit | Sons du style ou parents |
|---|---|
| AZ_808_KIT | 13/24 |
| AZ_ACID_KIT | 20/24 |
| AZ_ACOUSTIC_KIT | 15/24 |
| AZ_BRUSHES_KIT | 13/24 |
| AZ_CLUB_KIT | 22/24 |
| AZ_DANCE_KIT | 19/24 |
| AZ_DISCO_KIT | 14/24 |
| AZ_DNB_KIT | 12/24 |
| AZ_DUBSTEP_KIT | 18/24 |
| AZ_ELECTRO_CLUB_KIT | 19/24 |
| AZ_ELECTRO_KIT | 24/24 |
| AZ_FUNK_KIT | 13/24 |
| AZ_HIPHOP_KIT | 24/24 |
| AZ_HOUSE2_KIT | 19/24 |
| AZ_HOUSE_KIT | 24/24 |
| AZ_JAZZ_KIT | 15/24 |
| AZ_LATIN_KIT | 14/24 |
| AZ_LOFI_KIT | 13/24 |
| AZ_METAL_KIT | 18/24 |
| AZ_MIX_KIT | 24/24 |
| AZ_PERC_KIT | 21/24 |
| AZ_REGGAE_KIT | 14/24 |
| AZ_ROCK_KIT | 13/24 |
| AZ_SF_KIT | 16/24 |
| AZ_TECHNO2_KIT | 19/24 |
| AZ_TECHNO_KIT | 19/24 |
| AZ_TECH_HOUSE_KIT | 18/24 |
| AZ_VUB_KIT | 19/24 |

Un son dont le nom ne dit pas la famille (« Oneshots_34 ») n'entre que si l'IA entend d'abord cette famille.

**AZ_CHIP_KIT** est dans le nouvel ordre, mais fait avant cette règle : l'IA n'y confirme que 4 sons du style, car un bip de console ressemble à une basse. À écouter.

**AZ_FUTURE_HOUSE_KIT n'est pas refait** : sans découpes, il ne reste que 4 sons du style. Il garde l'ancien ordre et ne doit pas aller sur la machine.

**16 anciens kits ratés supprimés de la bibliothèque le 02/01/2027**, à la demande de l'utilisateur : Crackle, Cycdh, Dub, Garage, Glitch, Gospel, Industrial, Minimal, PO, Salsa, Synthwave, Toms, Trance, Vdx1, Venge, World. Leurs sons d'origine restent. Pour refaire un de ces styles : ajouter au moins 12 sons du style, puis lancer la fabrique.

Un « fill » ou un « beat » de la bibliothèque n'est pas une frappe : 161 traînent encore dans `01_DRUMS`. La fabrique les refuse.
