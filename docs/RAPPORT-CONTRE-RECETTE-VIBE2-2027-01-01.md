# RAPPORT CONTRE-RECETTE VIBE 2 — N77 · N86 · N37 (fix/qualification-kits-vibe2)

> **Tour 3 (contre-recette 60adf13, décodage pochettes)** : les trois faux
> verts pochettes sont fermés par un décodeur maintenu — voir « Tour 3 » en
> fin de rapport. Le bilan 54 kits est rejoué en lecture seule.

Reprise de la branche Vibe 2 (PR #14, tête 4b07c02) sur ordre opérateur.
Contre-recettes lues et rejouées : **45a085d** (`CONTRE-RECETTE-VIBE2-REPRISE-2027-01-01.md`,
harnais `tools/audit-vibe2-counter.mts`) et **a99e476** (`CONTRE-RECETTE-PR12-PR15-2027-01-01.md`,
contrat inter-agents). Fixtures 100 % synthétiques, aucune bibliothèque réelle,
aucun transfert OP-1, aucune fusion, originaux et main non touchés.

Les cinq contre-exemples de la contre-recette 45a085d ont été REPRODUITS sur
4b07c02 avant correction (harnais + variante preuve), puis CORRIGÉS.

---

## N77 — Pochettes : vrai décodage structurel, plus de signature seule

**Défaut reproduit** : un JPEG réduit à 20 octets (signature sans image, sans
EOI) était accepté `coverValid=true`, verdict « qualite », profil « pro ». Les
tests eux-mêmes utilisaient ce faux JPEG comme fixture « verte ».

**Correctif — `tools/audit-kits-zones.mts`** : la pochette est validée par un
**parseur structurel borné** (aucune dépendance externe) :
- JPEG : marche des marqueurs, SOF lu pour les dimensions (non nulles),
  **EOI exigé** après les données entropiques — un fichier tronqué est refusé ;
- PNG : IHDR (dimensions non nulles) + **IEND exigé** — chunk coupé = refusé ;
- WebP : conteneur RIFF/WEBP + chunk VP8X/VP8/VP8L avec canvas non nul ;
- scans bornés (65 536 sauts max) : aucun fichier ne peut faire diverger le parseur.

**Fixture verte corrigée** : les tests utilisent désormais une **vraie image
PNG 1×1** (IHDR + IDAT + IEND, CRC réels) ; le faux JPEG de 20 octets reste
la fixture du contre-exemple, désormais ROUGE. Tests : faux JPEG refusé,
PNG tronqué refusé, VERT inchangé (vraie image + AIF vérifié).

## N77 — AIF enregistré : l'export livré, jamais prétendu testé

**Défaut reproduit** : l'audit matérialisait en mémoire et rendait « qualite »
sans aucun .aif enregistré — « ne pas prétendre avoir testé un export absent ».

**Correctif** : trois niveaux, par kit :
1. **Absent** → verdict plafonné à `materialisable`, observation explicite
   « AIF livré absent — recette vérifiée en mémoire seulement, jamais
   “qualifié” » ;
2. **Présent** → contrôle complet : format OG 16 bits mono 44,1 kHz (conformes
   `readOp1PatchMeta`), durée ≤ 12 s, chunk APPL op-1, type `drum`, 24
   marqueurs, **SSND ENTIER** (marche IFF bornée : un AIF coupé en deux garde
   un APPL intact — l'audio, lui, doit exister au complet), et
   **marqueurs == fenêtres de la recette matérialisée** (comparaison entière
   déterministe, pas une tolérance floue) + nom assaini concordant ;
3. **Divergent** → problèmes nommés → `invalide`.

Un kit « qualite » signifie désormais : recette saine ET export livré vérifié.

## N77 — Identité explicite unique

**Défaut reproduit** : nom interne ≠ nom de fichier, convention d'un autre
kit → exit 0, aucune divergence détectée.

**Correctif** : `identityProblems` (chaque entrée invalide) :
- nom interne du pack ≠ nom du fichier → mensonge d'identité ;
- convention sidecar sélectionnée par **nom EXACT** — le repli sur le premier
  kit de la table est interdit et signalé ;
- rôles embarqués (pack.convention) **comparés au sidecar** — divergence nommée.

## N77 — Schéma avant itération, rapport par kit

**Défaut reproduit** : `pads[0]=null` → TypeError, exit 1, **aucun rapport**.

**Correctif** : l'itération ne démarre que si chaque pad est un objet
(`validatePack` a déjà signalé `pad illisible`) ; le kit invalide reçoit son
rapport, et **les autres kits restent contrôlés** (test : kit cassé + kit
sain dans la même racine → rapport à 2 entrées, l'un invalide, l'autre
qualite, exit 2).

## N37 — Confinement réel, plus lexical

**Défaut reproduit** : une source aliasée (lien) vers l'extérieur passait —
`confined` ne testait que la lexicographie.

**Correctif** : `confinedReal` — résolution **realpath** de chaque composant
(pack, sources, pochette, convention, AIF) contre la racine **réelle** ;
refus des liens/jonctions qui s'échappent ; un fichier absent reste confiné
si son dossier parent résolu l'est (« absent » ≠ « non confiné »). Test :
jonction de dossier vers l'extérieur → `non confinée`, invalide. Le cas lien
symbolique (EPERM sur ce Windows sans mode développeur) reste couvert par la
contre-recette officielle et par la variante preuve (saut documenté).

## N86 — Un rapport ne peut jamais écraser quoi que ce soit

**Défaut reproduit** : `--json` pointant sur le `.pack.json` → exit 0 et le
pack REMPLACÉ par le rapport (SHA différent).

**Correctif — `writeReport`** : cible résolue en **chemin réel** (alias
compris), puis :
- refus si la cible est **dans le stock audité** (les rapports vivent dehors) ;
- refus si **quoi que ce soit existe déjà** à l'emplacement (lstat sans
  suivi de liens : un alias vers un fichier existant ou un lien pendant est
  vu pour ce qu'il est) ;
- création **exclusive** (flag `wx`) : atomique et à l'épreuve de course ;
- refus = exit 1, message `RAPPORT REFUSÉ`, **rien n'est écrit**.

Tests : cible = pack.json → pack intact octet pour octet ; cible dans le
stock → refus ; cible existante hors stock → refus. `--md` suit le même
chemin (même fonction). `tools/audit-kit-verdict.mts` aligné (rapport hors
stock).

## Contrat de lecture SHA — coordination avec la PR #15

La recette inter-agents (a99e476) demandait : « Les deux agents doivent
partager une API single-read vérifiée (bytes et décodage liés), ne pas
contourner en supprimant le SHA. »

**Porté à l'identique depuis la PR #15** dans `src/services/op1Pack.ts` :
- `Op1PackPad.sourceSha256` (+ `SampleItem.sourceSha256`) ;
- `validatePack` refuse un `sourceSha256` malformé ;
- `materializePack` gagne `resolveByHash?` + `sha256Of?` avec vérification
  à chaque ouverture, repli vérifié, sans preuve = `missing`, jamais substitué
  — mêmes noms, mêmes sémantiques, même doc : les deux branches convergent,
  la fusion n'aura pas de conflit de contrat.

**Côté audit** : lecture **unique vérifiée** par fichier (`readOnce`) — les
octets hachés sont les octets décodés, la fenêtre de substitution entre hash
et décodage est fermée par construction ; `sha256Of` alimenté par ce cache
est passé à `materializePack`. Test : pad avec `sourceSha256` + fichier
remplacé au même chemin → `missing` signalé, imposteur jamais décodé.

## Preuves

- `tools/audit-vibe2-counter.mts` (harnais historique 45a085d, recopié
  verbatim dans la branche) : **casse désormais à la première assertion de
  défaut** (exit 2 ≠ 0 attendu — le faux JPEG est refusé) = défauts corrigés.
- `tools/audit-vibe2-counter-preuve.mts` (variante sans arrêt au premier
  échec, tolérante EPERM sur le cas lien) :
  **`ALL_DEFECT_ASSERTIONS_BROKEN=true`** — les quatre assertions de défaut
  exécutables cassent (pochette factice, identité divergente, pad null sans
  rapport, écrasement du pack).
- Tests normatifs : `src/services/kitQualification.test.ts` — **36/36**
  (23 existants mis au nouveau contrat + 13 nouveaux par contre-exemple).
- `tools/audit-kit-verdict.mts` : N77 toujours fermé, rapport hors stock.

## Portes

- vitest : **441/441 au périmètre** (446 total, **5 échecs préexistants** à la
  base 4b07c02 : audioRouting×3, usePlayableEngine, AudioRecorderModal —
  documentés par les contre-recettes, corrigés dans la lignée #12 (4d1170a,
  config JSDOM), « ne pas attribuer automatiquement à Vibe 2 ») ;
- `tsc --noEmit` : **0 erreur** ;
- eslint `src tools` : **0 erreur** (69 warnings, plafond 300) ;
- `npm run build` : **OK**.

## Limites

- Le cas lien symbolique fichier (EPERM sans mode développeur Windows) n'est
  pas exécutable sur ce poste : couvert par la contre-recette officielle et
  par le test jonction (équivalent de sévérité).
- Le verdict « qualite » reste une pré-qualification mesurée : l'audition
  humaine tranche (CONVENTION-KITS-PRO §7).
- Le rapport de stock 54 kits (`RAPPORT-QUALIFICATION-KITS-VIBE2.md`) date de
  l'audit 4b07c02 : à rejouer sur le stock réel par l'opérateur — les
  verdicts changeront (AIF enregistré exigé, pochettes réellement décodées).
- OP-1 original uniquement, aucun Field. Aucune écriture dans un stock réel.

---

# Tour 2 — contre-recette b4d88e6 : l'export enregistré vs la recette (AIF/PCM)

Contre-recette `docs/CONTRE-RECETTE-VIBE2-AIF-PCM-2027-01-01.md` (SHA b4d88e6),
harnais `tools/audit-vibe2-aif-pcm.mts` recopié verbatim dans la branche.
Trois faux verdicts mesurés sur cdbeb4a, tous reproduits puis corrigés :

## 1. PCM SSND entièrement remplacé par zéro → « qualite » (défaut le plus grave)

**Correctif** : le PCM RÉELLEMENT livré est comparé à la recette.
- L'audit matérialise le pack (lecture seule, jamais de régénération de
  l'export livré) et garde **l'AIF de la recette** comme référence ;
- **SHA-256 de l'AIF complet** : l'encodeur OG est déterministe — à recette
  égale, l'export livré doit être identique octet pour octet ;
- SHA divergent → **différentiel canonique explicite** : échantillons PCM
  encodés (nombre d'échantillons différents + écart max), puis réglages APPL
  complets (start, end, pitch, playmode, reverse, volume, octave, tables) ;
- octets divergents sans écart canonique nommé → refusé aussi (encodeur
  déterministe : une différence inexpliquée est un défaut) ;
- ET le **garde OG de la PR #16** (`validateOriginalDrum`, porté verbatim
  depuis `fix/op1-og-drum-transfer-2027-01-01`) refuse au préalable tout pad
  sans signal alternatif : le PCM zéro ne passe même pas la garde.

## 2. FORM AIFF → AIFC accepté

**Correctif** : le garde OG PR #16 (réutilisé, pas réécrit — « pas un
quatrième parseur permissif ») exige AIFF PCM mono 16 bits 44,1 kHz, FORM
cohérent, COMM 18, SSND exact — **AIFC est refusé explicitement**, tout
comme toute cible Field. L'ancien contrôle local (conformes + marche IFF
maison) est retiré au profit du garde.

## 3. PNG IHDR + IEND sans IDAT accepté « coverValid=true »

**Correctif** : le décodeur de pochettes **produit réellement les pixels** :
- IDAT collectés et **dÉcompressés** (zlib borné, 64 Mo max) ;
- scanlines **dÉfiltrÉes** (filtres PNG 0..4, reconstruction complète) ;
- taille décompressée **exacte** attendue (H × (1 + W×octets/pixel)) ;
- dimensions non nulles et bornées (4096×4096) ;
- **pas d'IDAT = invalide** : une structure valide sans image reste invalide ;
- JPEG : SOS exigé avant EOI, scan non vide — pas d'image sans données.

## Preuves (tour 2)

- Harnais `tools/audit-vibe2-aif-pcm.mts` (b4d88e6, verbatim) : **casse à
  la première assertion de défaut** (exit 2 ≠ 0 — le PCM silencieux est refusé).
- Variante `tools/audit-vibe2-aif-pcm-preuve.mts` :
  **`ALL_DEFECT_ASSERTIONS_BROKEN=true`** — baseline sain TIENT (exit 0,
  qualite, matchesRecipe=true), les trois défauts CASSENT.
- Non-régression du tour 1 : `tools/audit-vibe2-counter-preuve.mts` reste
  `ALL_DEFECT_ASSERTIONS_BROKEN=true`.
- Tests normatifs : **42/42** (36 + 6 nouveaux : AIF exact → SHA identique,
  PCM silencieux → garde OG, AIFC → garde OG, réglage APPL changé →
  différentiel canonique, PNG sans IDAT → corrompue, vraie image 2×2 → ok).

## Garde OG PR #16 — portage et convergence

`desktop/op1OriginalGuard.cjs` porté **verbatim** depuis
`fix/op1-og-drum-transfer-2027-01-01` (197 lignes : validateOriginalDrum,
validateDrumConvention, publishNewDrumPair, publishNewSampler) : la branche
Vibe 2 réutilise le même garde que le transfert — pas de divergence de
contrat à la fusion. L'audit y ajoute la qualification (recette vs livré),
le garde reste la référence de forme.

## Portes (tour 2)

- vitest : **447/447 au périmètre** (452 total, mêmes 5 échecs préexistants
  base, corrigés dans la lignée #12) ;
- `tsc --noEmit` : 0 erreur ; eslint : 0 erreur (71 warnings) ; build OK ;
- Aucune écriture dans un stock réel, aucune régénération de l'export livré
  pendant l'audit, aucun transfert, aucun Field.

---

# Tour 3 — contre-recette 60adf13 : décodage réel des pochettes

Contre-recette `docs/CONTRE-RECETTE-VIBE2-POCKET-DECODE-2027-01-01.md` (SHA
60adf13, décodeur de référence indépendant Pillow 13.0.0). Trois faux verts
mesurés sur ad12bed — WebP VP8X seul (30 octets, aucun flux image), JPEG
SOI/SOF/SOS + 1 octet de scan + EOI, PNG au CRC d'IHDR altéré — tous
reproduits, tous corrigés.

## Correctif : décodeur maintenu, pas de parseur artisanal

- **sharp 0.35 (libvips)** ajouté en devDependency : la pochette est
  DÉCODÉE en entier (`.raw()`), pixels produits et comptés exactement
  (`w×h×c`), limites strictes : 8 Mo compressés, 16 M pixels, 64 Mo de
  pixels décodés, `failOn: 'warning'` — JPEG et WebP sont jugés par la
  bibliothèque (libjpeg/libwebp), **aucun parseur artisanal de compression** ;
- **conteneur PNG** vérifié séparément (ce que libvips ne garantit pas
  seul — il tolère une fin tronquée) : CRC de CHAQUE chunk (via
  `zlib.crc32`, maintenu), IHDR en tête et de 13 octets, IDAT contigus,
  IEND finale exacte, aucun octet après IEND ;
- **décodeur indisponible** (sharp absent) → pochette « à vérifier » :
  avertissement + plafond materialisable, JAMAIS invalide sur une preuve
  impossible, JAMAIS qualite sans preuve de décodage ;
- la raison exacte du refus (CRC invalide, flux indécodable, taille
  incohérente…) est portée dans le problème nommé du kit.

## Preuves (tour 3)

- Harnais `tools/audit-vibe2-cover-decode.mts` (60adf13, recopié verbatim,
  Python/Pillow requis) : **accord parfait avec le décodeur de référence** —
  baseline sain accepté par les deux (exit 0 / Pillow 0), les trois faux
  verts refusés par les deux (exit 2, coverValid=false / Pillow 1).
- Tests normatifs : **46/46** (42 + 4 nouveaux : WebP VP8X seul, JPEG au
  flux inexploitable, PNG au CRC altéré, vraie image JPEG encodée par le
  décodeur lui-même).
- Non-régression tours 1 et 2 : `audit-vibe2-counter-preuve.mts` et
  `audit-vibe2-aif-pcm-preuve.mts` restent `ALL_DEFECT_ASSERTIONS_BROKEN=true` ;
  `audit-kit-verdict.mts` vert.
- Le garde OG et le contrôle PCM ne sont **pas touchés** (SHA du garde
  identique à la PR #16, confirmé par la contre-recette).

## Bilan 54 kits rejoué (lecture seule, stock `AZOTHWAVE`)

`tools/audit-kits-zones.mts` sur le stock réel, rapports écrits HORS stock.
Nouveau verdict : **54 kits — 0 qualite, 46 materialisable, 8 invalide**
(précédemment 0/51/3 à 4b07c02) :

- **48/54 kits sans .aif enregistré** → plafonnés materialisable :
  l'export livré est désormais exigé pour prétendre à qualite ;
- **8 invalides, défauts authentiques** : AZ_808_KIT et AZ_BASS_KIT
  (AIF livré cassé : pad sans signal alternatif, table `end` invalide, PCM
  livré plus court que déclaré), AZ_MIX_KIT (export périmé : PCM ≠ recette
  et marqueurs ≠ recette — le pack a changé après enregistrement),
  AZ_CYCDH/GLITCH/GOSPEL/VDX1/VENGE (rôles embarqués ≠ sidecar — mensonge
  d'identité) ;
- **50/54 pochettes réellement décodées** ; les 4 restantes sont absentes
  ou corrompues et le disent.

Rapports : `RAPPORT-QUALIFICATION-KITS-VIBE2.md` / `.json` (régénérés —
l'ancienne version reste dans l'historique Git à ad12bed). Aucune mutation
du stock, aucun transfert matériel, aucune fusion.
