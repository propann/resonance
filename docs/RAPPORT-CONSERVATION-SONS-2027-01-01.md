# RAPPORT CONSERVATION DES SONS — N30 · N31 · E06 · E09 · N43 (fix/conservation-fiabilisation)

Mission : « Fiabilité du tri et conservation des sons » (ordre du 2027-01-01).
Base : **bae9617** (tête de `fix/qualite-conservation`, PR #7). Branche dédiée :
`fix/conservation-fiabilisation`. Contre-recette de référence : 3888407
(`docs/CONTRE-RECETTE-VIBE-LOTS03-04-2027-01-01.md`), harnais recopié dans
`tools/audit-vibe-lots03-04.mts` (il n'était PAS ancêtre de la base).

Périmètre respecté : aucun stock réel touché, aucun transfert OP-1, aucune
fusion, pas d'UI, pas de moteur IA GPU, pas d'audit kits (N77 → PR #14).
Fixtures et ponts simulés uniquement.

---

## N30 — L'identité d'un son est son empreinte, pas son nom

**Défaut (contre-recette, harnais L25)** : un son déplacé (`01_KICKS/same.wav`
→ `06_PERCS/same.wav`) perdait note/favori — la réconciliation identifiait la
ligne par son chemin ; l'ordre d'hydratation changeait le résultat (1 ligne
au lieu de 2).

**Correctif — `src/services/libraryManifest.ts`** :
- l'hydratation porte l'empreinte du snapshot (`contentHash` → `sourceSha256`,
  validée 64 hex) : l'identité voyage avec les octets, pas avec le nom ;
- `reconcileManifestSamples` décide dans cet ordre : (1) même chemin + même
  empreinte → survie ; (2) même chemin + empreinte différente → remplacement,
  les métadonnées NE passent PAS ; (3) empreinte identique UNIQUE et ancien
  chemin DISPARU du set hydraté → déplacement, métadonnées suivies ;
  (4) empreinte multiple → ambiguïté, aucune fusion ; (5) repli basename,
  candidat unique ET disparu seulement ;
- le garde « ancien chemin disparu » (règles 3 et 5) distingue un DÉPLACEMENT
  d'un VRAI DOUBLON : deux copies présentes ne fusionnent jamais au hasard.

**Preuve** : harnais rejoué → il CASSE (`5 !== 1` à la ligne 25 : il attendait
la valeur du défaut). Tests normatifs
(`src/services/conservation-regression.test.ts`, 6 cas) : déplacement récupère
SA note (5), homonyme garde la sienne (1), ordre indifférent (2 lignes),
octets remplacés → note 0, vrais doublons → aucune fusion, renommage réel →
identité conservée.

## N31 — Le snapshot est validé intégralement avant toute mutation

**Défaut (harnais L27)** : un snapshot piégé (`../../outside`, vide, doublon)
était accepté (0 erreur).

**Correctif — `validateManifestSnapshot`** :
- confinement strict : chemin absolu interne, pas `..`, pas `\`, pas de
  caractère de contrôle dans le nom (refusé, c'est le but même) ;
- `fileName` valide non vide, doublon `(path, fileName)` refusé,
  `contentHash` 64 hex, type connu.

**Preuve** : harnais CASSE (7 erreurs détectées là où il en attendait 0).
Tests : les 4 entrées piégées refusées ; un snapshot sain passe (chemin avec
`_` accepté — bug de charset corrigé au passage).

## E06 — Octets vérifiés à chaque ouverture, jamais substitués

**Défaut (harnais L39)** : `materializePack` décodait n'importe quels octets
sans vérifier le SHA déclaré ; un resolveur de repli substituait silencieusement
un autre fichier.

**Correctif — `src/services/op1Pack.ts`** :
- nouveau paramètre `sha256Of?` : les octets sont vérifiés à CHAQUE ouverture,
  directe comme par repli ;
- sans vérificateur + empreinte déclarée → `missing` (jamais substitué) ;
- `validatePack` refuse une empreinte malformée ;
- appelants câblés : `op1PackTransfer.ts` (WebCrypto), `tools/fabrique-pack-batterie.mts`
  (`makeShaVerifier`).

**Preuve** : harnais CASSE (`missing.length` 1 ≠ 0 ; resolveur consulté sans
preuve ne décode plus). Tests : 4 cas dont le repli non conforme refusé et
l'empreinte malformée.

## E09 — Dédoublonnage revérifié sous verrou, le doute conserve

**Défaut (harnais L40-59)** : un doublon dont les octets avaient changé était
supprimé sur la foi du scan ; un pack illisible ne bloquait rien.

**Correctif — `src/services/libraryDedupe.ts`** :
- `collectProtectedPackSources` FAIL-CLOSED : pack illisible → transaction
  ANNULÉE, zéro suppression ;
- transaction sous bail de mutation (`acquireLibraryMutation`) : re-hash du
  survivant ET de chaque doublon juste avant l'action ; octets divergents,
  fichier illisible ou suppression refusée → conservé avec raison ;
- suppression via `removeFileIfSha256` quand le pont le propose ;
- purge du manifeste sur les suppressions CONFIRMÉES seulement ;
- **verrou corrigé en production** : le bail est TRANSMIS aux écritures du
  manifeste (`held`) — le verrou du pont n'est pas réentrant, le code d'origine
  l'aurait repris et gélé la transaction pour toujours ;
- **bundle corrigé** : hachage via WebCrypto (`hashFileContent`), plus
  d'import `node:crypto` dans un module du bundle UI.

**Preuve** : harnais CASSE (`files.has(doublon modifié)` true ≠ false ;
transaction avortée sur pack illisible). Tests : 9 cas — vrai doublon vérifié
supprimé, survivant changé conserve le groupe, pack illisible annule tout,
fichier absent au moment de l'action conservé, suppression refusée conservée,
bail pris UNE fois/relâché (régression du gel), échec d'écriture du manifeste
(suppression vérifiée tient, snapshot intact, verrou libéré), manifeste muté
pendant sa lecture refusé proprement.

## N43 — Un nom n'est pas une preuve acoustique

**Défaut (harnais L60-88)** : le même PCM était classé `[kick]` ou `[vocal]`
selon son NOM — mots-clés à fausse confiance.

**Correctif — `tools/machine-tri.mts`** :
- après la passe générique : un verdict de confiance ≤ 0 n'est plus classé
  automatiquement — corroboration exigée : boucle MESURÉE, ou (durée < 1,2 s)
  courbe `classifyDrumByCurve` ≥ 0.85 ET du même type ;
- à défaut ou en contradiction : **« À vérifier »** — le son reste en place,
  section dédiée dans le rapport CLI, exit 1 (révision humaine requise) ;
- `machineTri.integration.test.ts` normé en conséquence : seul le kick
  corroboré par sa courbe est déplacé ; les sinus nommés « Snare »/« Pad »
  restent en 00_RECEPTION, octets strictement intacts, journal 1 entrée,
  `--rebuild-manifest` reflète le disque (3 entrées dont 2 sans bloc `machine`).

**Preuve** : harnais CASSE (plus aucun `[kick]`/`[vocal]` sur nom seul).
Test normatif : même PCM, deux noms → la MÊME décision « À vérifier ».

## Contrat agent IA audio

`docs/CONTRAT-AGENT-IA-AUDIO.md` — contrat stable v1 adopté SANS attendre les
recherches GPU : entrée (PCM, empreinte, mesures, verdict nominal explicite),
sortie (`hypothesis`/`confidence` calibrée/`evidence`/`status`), arbitrage
final dans le moteur, garanties (lecture seule, dégradation propre, coût borné).
Le test N43 « même PCM, deux noms » est la porte de non-régression du contrat.

## Preuve d'ensemble

`tools/audit-vibe-lots03-04-preuve.mts` (dérivé du harnais, sans arrêt au
premier échec) : **chaque assertion de défaut du périmètre casse** —
`ALL_DEFECT_ASSERTIONS_BROKEN=true` (exit 0). Seule N77 (audit kits) ne casse
pas : hors périmètre, elle appartient à la PR #14.

## Portes

- vitest : **415/415** (46 fichiers, 0 échec) ;
- `tsc --noEmit` : **0 erreur** ;
- eslint `src tools` : **0 erreur** (59 warnings, plafond 300) ;
- `npm run build` : **OK** ;
- harnais `audit-vibe-lots03-04.mts` rejoué : échoue dès N30 comme attendu.

## Registre et limites

- `docs/REGISTRE-ANOMALIES.json` NON TOUCHÉ : 129 entrées dans cette lignée
  (base PR #7). Le registre maître à 168 entrées vit dans la lignée
  contre-recette (3888407) — aucune fusion effectuée (interdite ici) ; la
  consolidation des registres relève de l'opérateur.
- La calibration fine de la confiance (corpus de référence) reste à mesurer
  sur corpus humain indépendant — aucun score de précision revendiqué.
- N77/DK05 (audit kits) et l'agent IA GPU : hors périmètre, autres PR.
- OP-1 original uniquement ; aucun format Field.
