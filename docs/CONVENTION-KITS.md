# Convention des kits batterie AZ (OP-1 disk mode)

> **Le document qui fait foi est [CONVENTION.md](../CONVENTION.md).** Cette page explique seulement comment le programme remplit les pads.

Un kit = un `.aif` 16-bit/44,1 kHz/mono de **12,00 s** (529 200 échantillons,
marqueurs en ticks `× 12,0 / 2³¹`, chunk `APPL/op-1` drum_version 2) + un
`.pack.json` (sources des pads) + une `convention-pads.json` (table du
séquenceur `rythmes`).

## Remplissage des 24 pads (règle pro, inspirée des kits concurrents)

Les 24 pads sont remplis **par zones de familles**, du grave vers l'aigu
(miroir de `OP1_DEFAULT_CATEGORIES` dans `src/services/op1Composite.ts`) :

| Pads (1-based) | Zone | Famille visée |
|---|---|---|
| 1–3 | Kicks | `grave` |
| 4–5 | Snares | `grave-médium` |
| 6–7 | Claps | `médium bruité` |
| 8–10 | Hi-hats (fermé ×2, ouvert) | `aigu court` / `aigu long` |
| 11 | Cymbale | `aigu long` |
| 12–14 | Percussions | `perc` |
| 15–16 | Toms | `perc` |
| 17–19 | Kick, caisse claire, clap | `grave`, `grave-médium`, `médium bruité` |
| 20–21 | Charleston fermé, ouvert | `aigu court`, `aigu long` |
| 22–23 | Cymbales | `aigu long` |
| 24 | Percussion | `perc` |

**Un kit de batterie ne contient que de la batterie** (`isDrumSound`, `PAD_KIND`). Le bon instrument va d'abord sur le bon pad ; les règles suivantes ne servent que s'il en manque. La fabrique vérifie en plus le nom et la mesure de chaque son, et ne remplace rien sans garder l'ancienne version dans `anciens/`. `--batterie --sortie <dossier>` prépare les kits hors de la bibliothèque.

Règles, dans l'ordre (`planKitPlacement`) :

1. **Les 6 lignes du séquenceur** (`kick, snare, chat, ohat, clap, tom`) sont
   mesurées et placées sur leurs pads documentés `ROLE_PADS` (kick=1, snare=4,
   clap=6, chat=8, ohat=10, tom=12) — jamais au hasard.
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
**`PAD_SUGGESTED_FAMILY`**, la table des zones ci-dessus, exportée et testée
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
  sur le pad 12, jamais une deuxième grosse caisse).
- **La table de convention livrée vaut les pads de rôles** : kick=1, snare=4,
  clap=6, chat=8, ohat=10, tom=12 dès que le pad est rempli, preuve mesurée sur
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
