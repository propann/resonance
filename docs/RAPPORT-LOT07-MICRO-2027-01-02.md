# RAPPORT LOT 07 — Microphone : session annulable et sans fuite (N19, N20)

**Branche** : `fix/qualite-conservation` (D:\PROJETS\resonance), base `c3092b9` (LOT 06).
**Date** : 2027-01-02. **Ordre** : ORDRE-MISSION-RESONANCE-REMISE-EN-QUALITE-2027-01-01.md §4 « lecture/édition/MIDI/micro » — derniers P0 ouverts du registre.
**Périmètre** : drivers factices (style audit 03), aucun micro réel, aucun accès matériel.

## IDs traités

| ID | Statut | Défaut (audit 03) | Correction | Preuve verte |
|---|---|---|---|---|
| N19 | CORRIGE_CANDIDAT | `new MediaRecorder(stream)` en échec après `getUserMedia` OK → tracks jamais arrêtés | `src/services/micSession.ts` (nouveau) : session à token, `finally` de cleanup — pistes, recorder, timers libérés sur **chaque** exception (ctor, start, getUserMedia) | `micSession.test.ts` 7/7 : ctor throw / start throw / getUserMedia rejet → `track.stop()` appelé, 0 timer actif, erreur remontée |
| N20 | CORRIGE_CANDIDAT | permission résolue après fermeture du modal → capture démarre tardivement, piste non arrêtée | token de session invalidé par `stop()`/`dispose()` pendant l'attente : aucun démarrage tardif, tracks arrêtées, `start()` résout `false` | 7/7 : dispose() puis resolve → `createRecorder` jamais appelé, tracks stoppées ; idem via stop() |

**Câblage** : `AudioRecorderModal.tsx` utilise `createMicSession` (remplace mediaRecorderRef/timerRef) ; `onStream` branche le scope live, `onStopped` décode (relayé par `rec.onstop` après flush du dernier chunk, avec secours si `stop()` échoue).

## Suites (2027-01-02)

- `npm test` : **437/437** (52 fichiers) — dont micSession 7/7
- `node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs` : **7/7**
- `npm run typecheck` : 0 erreur · `npm run lint` : 0 erreur (warnings préexistants) · `npm run build` : OK

## Limites / risques restants

- Composant non testé en DOM réel (pas de harness React pour ce modal) : la logique testée est dans `micSession`, le composant n'est qu'un câblage mince. Recette manuelle Chromium restant à faire (branchement micro réel = matériel, **STOP avant opération physique** selon l'ordre).
- **Tous les P0 du registre sont désormais CORRIGE_CANDIDAT** (openP0 = []). Restent les P1/P2 ouverts (transport N07–N12, waveform/MIDI N16–N18, rack N21–N23, N25/N26, E12 anti-repliement, E03/E15 packaging, UI-Axx/Qxx/Dxx…).

## Rollback

`git revert` du commit LOT 07 ou retour à `c3092b9`. Aucun état externe modifié.
