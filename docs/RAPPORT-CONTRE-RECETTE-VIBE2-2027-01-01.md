# RAPPORT CONTRE-RECETTE VIBE 2 — N77 · N86 · N37 (fix/qualification-kits-vibe2)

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
