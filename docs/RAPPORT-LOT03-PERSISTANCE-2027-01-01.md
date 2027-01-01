# RAPPORT DE LOT 03 — Persistance et identité (fix/qualite-conservation)

Base : b72dc57 + LOT 01 (8d9ff6e) + LOT 02 (4e560f0). Date : 2027-01-01.

## IDs traités

| ID | Statut | Preuve | Fichiers |
|---|---|---|---|
| N28 | CORRIGÉ | `LIBRARY_SCAN_TOP = ['01_ONE_SHOTS','02_LOOPS']` — rebuild/manifeste excluent 03_HARDWARE et 00_RECEPTION | src/services/localLibrary.ts |
| N30 | CORRIGÉ | `reconcileManifestSamples` : move reconnu par fileName, rating/favorite/slices conservés, ancien chemin supprimé ; tests 2/2 | src/services/libraryManifest.ts, lot03 test |
| N31 | CORRIGÉ | `validateManifestSnapshot` + validation lignes journal ; machine-tri exit 2 avant toute mutation si invalide ; tests 3/3 | src/services/libraryManifest.ts, tools/machine-tri.mts |
| N38 | CORRIGÉ | verifier-tri re-hache (SHA-256) les fichiers empreints du manifeste/journal ; écart → ligne + exit 1 | tools/verifier-tri.mts |
| N40 | CORRIGÉ | reprise idempotente par SHA depuis l'historique (`fromHistory`) ; doublon intra-run toujours signalé « Doublon SHA-256 » (test d'intégration vert) | tools/machine-tri.mts |
| E06 | CORRIGÉ | `sourceSha256` par pad de pack + `makeHashResolver` (manifeste/journal) en repli dans `materializePack` | tools/fabrique-pack-batterie.mts, src/services/op1Pack.ts, src/types/sample.ts |
| E09 | CORRIGÉ | `removeDuplicateGroups` ne supprime jamais `03_HARDWARE/` ni les sources référencées par un `*.pack.json` | src/services/libraryDedupe.ts |

Restent OUVERT : N32 (master WAV immutable + chunks natifs), N41 (checkpoint journal
dans snapshot, crash à chaque étape).

## Portes

vitest 387/387 (44 fichiers, dont lot03 5/5) · typecheck OK · lint 0 erreur (58 warnings)
· node --test 7/7 + 8/8 · build OK · selftest 15/15.

## Risques / limites

- E06 : le repli par hash n'est résolu que si le manifeste/journal porte l'empreinte
  (contentHash / machine.outputSha256) — à généraliser à toutes les entrées.
- N30 : l'identité par fileName suppose l'unicité du nom dans la racine (sinon le
  premier match gagne) — à renforcer par hash si collision.
