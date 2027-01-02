# RAPPORT LOT 05 — Signal et source native (E01, E16, N32, N41)

**Branche** : `fix/qualite-conservation` (dossier `D:\PROJETS\resonance`), base `bae9617` (LOT 04).
**Date** : 2027-01-02. **Ordre** : `ORDRE-MISSION-RESONANCE-REMISE-EN-QUALITE-2027-01-01.md` §3 « Signal et source native (E01/E16 avant tout traitement qui retire des sources) » + persistance machine-tri (N32/N41).
**Périmètre** : fixtures synthétiques uniquement. Aucun fichier de bibliothèque utilisateur, aucun OP-1, aucune purge, aucun déploiement.

## IDs traités

| ID | Statut | Preuve rouge | Correction | Preuve verte |
|---|---|---|---|---|
| E01 | CORRIGE_CANDIDAT | `src/services/lot05-e01-trim.test.ts` : impulsion droite seule → export 1 frame **nulle** (peak 0) | `audioConverter.ts` : seuil de trim calculé sur le **max de tous les canaux**, jamais canal 0 seul | 5/5 (droite seule, gauche seule, stéréo, antiphase, silence → 1 frame nulle attendue) |
| E16 | CORRIGE_CANDIDAT | audit chaîne intégrale : WAV 96 kHz décodé à 44,1 kHz (horloge contexte), curateur nommait 48 kHz sans envoyer le taux à l'encodeur | `src/services/wavHeader.ts` (parseur d'en-tête pur) + `audioEngine.decodeAudioData` décode via `OfflineAudioContext` au **taux réel du fichier** quand il diffère du contexte ; `AutoCuratorModal` : métadonnée source = `buffer.sampleRate` (réel), `audioBufferToWavBlob` reçoit `sampleRate: targetSampleRate` **explicitement** | `wavHeader.test.ts` 3/3 + `lot05-e16-decode.test.ts` 3/3 (96 k → 96 k, 48 k → 48 k, 44,1 k → contexte) |
| N32 | CORRIGE_CANDIDAT | `lot05-machine-tri.test.ts` : WAV avec chunk LIST/INFO/INAM `AUDT` → source **supprimée** après normalisation | `wav-node.mts` : `wavChunkTags()` ; `machine-tri.mts` : chunks ancillaires détectés → master **jamais supprimé**, entrée journalisée avec `machine.masterKept` + `sourceSha256` + `outputSha256` | 4/4 (master conservé + dérivé vérifié + reprise idempotente « déjà trié » ; WAV simple toujours déplacé) |
| N41 | CORRIGE_CANDIDAT | crash simulé entre publication snapshot et retrait journal → entrée fantôme ressuscitée au rechargement | `src/services/manifestJournal.ts` (nouveau) : `journalCheckpoint {offset, sha256}` écrit dans le snapshot (schemaVersion 2) à la compaction (`localLibrary.compactManifest`, `machine-tri --rebuild-manifest`) ; lecteurs (`localLibrary.loadManifestState`, chargement machine-tri) ne rejouent que les octets **au-delà** du checkpoint, préfixe hashé vérifié | `manifestJournal.test.ts` 7/7 + `libraryManifestStorage.test.ts` 12/12 (crash fantôme, migration legacy schemaVersion 1, préfixe altéré refusé) + `lot05-machine-tri.test.ts` (rebuild écrit le checkpoint, crash restauré idempotent) |

## Contrat partagé modifié (avec test de migration)

Snapshot manifeste : `schemaVersion` 1 → 2, champ optionnel `journalCheckpoint`. Migration testée : snapshot v1 sans checkpoint = offset 0, tout le journal rejoué (comportement historique). `validateManifestSnapshot` accepte 1 et 2 et valide le checkpoint.

## Suites (2027-01-02, branche locale)

- `npm test` (vitest) : **420/420** (50 fichiers)
- `node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs` : **7/7**
- `npm run typecheck` : 0 erreur
- `npm run lint` : 0 erreur (warnings préexistants uniquement)
- `npm run build` : OK (30 s)

## Limites / risques restants

- E16 : le resampling vers la cible reste linéaire (`resampleBuffer`, E12 anti-repliement = P1 restant, non traité ici) ; la lecture du taux réel couvre le WAV — l'AIFF OP-1 passe par `parseOp1AiffPatch` (inchangé, hors périmètre).
- E16 : vérification Chromium réel du décodage 96 kHz à faire en recette app (hors tests Node mockés).
- N32 : le dérivé normalisé ne réécrit pas les chunks ancillaires (master conservé à la place) — la perte est annoncée via `masterKept`, conforme au critère « jamais destruction du master ».
- N41 : un journal tronqué/modifié sous le checkpoint (hash préfixe invalide) bloque la lecture avec erreur explicite — comportement voulu, pas de repli silencieux.
- Restent ouverts (lots suivants) : E12, N13/N14/N15 (export AIFF OP-1), N19/N20 (micro), N07–N12/N16–N18/N21–N23/N25/N26 (transport/MIDI/rack), N24, etc.

## Rollback

`git revert` du commit LOT 05, ou retour au SHA `bae9617` (LOT 04). Aucun état externe modifié (pas de stock réel touché, pas de service, pas de déploiement).
