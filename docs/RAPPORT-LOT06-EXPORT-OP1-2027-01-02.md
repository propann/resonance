# RAPPORT LOT 06 — Export OP-1 AIFF : validité réelle (N13, N14, N15)

**Branche** : `fix/qualite-conservation` (D:\PROJETS\resonance), base `a555d10` (LOT 05).
**Date** : 2027-01-02. **Ordre** : ORDRE-MISSION-RESONANCE-REMISE-EN-QUALITE-2027-01-01.md §4 « LOTS SUIVANTS — exports OP-1/EP-133 », priorité P0 restantes du registre.
**Périmètre** : fixtures synthétiques / buffers mockés uniquement. Aucune écriture sur stock réel, aucun transfert OP-1, aucun déploiement.

## IDs traités

| ID | Statut | Preuve rouge | Correction | Preuve verte |
|---|---|---|---|---|
| N13 | CORRIGE_CANDIDAT | `lot06-op1-export.test.ts` : source 48 kHz/0,1 s encodée → header 44,1 kHz sur **4800 frames** (durée annoncée 0,1088 s) ; taux 0/NaN accepté | `op1og.ts` : `resampleMono()` (linéaire pur) + `monoAtOp1Rate()` — les deux encodeurs (`encodeOp1DrumPatch`, `encodeOp1SamplerPatch`) resamplent réellement vers 44 100 Hz ou refusent un taux invalide | 10/10 : 48 kHz → 4410 frames / 0,1 s conforme ; 44,1 kHz inchangé ; taux invalide → throw |
| N14 | CORRIGE_CANDIDAT | SSND tronqué (ou chunk coupé mi-fichier) → `conforms=true` malgré l'erreur reconnue | `readOp1PatchMeta` : suivi SSND, `conforms` exige désormais `!error && SSND présent && SSND couvrant frames×canaux×bits/8` + 44,1 kHz/16 bits/mono/APPL | 10/10 : patch valide conforme ; SSND tronqué → conforme=false + error ; brouillon silence reste structurellement conforme |
| N15 | CORRIGE_CANDIDAT | quick-kit d'une source silencieuse → AIF 12 s « conforme » pic 0 via la voie moteur | `op1Composite.ts` : porte commune exportée `assertAudibleExport()` (peak PCM réel < 1/32768 → refus) ; appelée par `buildOp1QuickKit` (voie moteur/quick-kit) avant l'encodage. Le brouillon `materializePack` (sources manquantes) garde son AIF structurel, marqué non-ready — distinction brouillon / sortie prête préservée | 10/10 + `op1Pack.test.ts` 9/9 (patch silence = brouillon conforme mais `ready=false`, `requireReadyPack` throw) |

Note : le mock de `op1QuickKit.test.ts` a été complété (`assertAudibleExport: vi.fn()`) car il mocke tout le module `op1PatchEncoder` — aucune assertion métier modifiée.

## Suites (2027-01-02)

- `npm test` : **430/430** (51 fichiers)
- `node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs` : **7/7**
- `npm run typecheck` : 0 erreur · `npm run lint` : 0 erreur (warnings préexistants) · `npm run build` : OK

## Limites / risques restants

- N13 : le resampling reste linéaire (E12, anti-repliement, P1 restant hors lot) ; la recette Chromium réelle (décodage 96 kHz + export) reste à faire en recette app.
- N15 : la porte couvre la voie quick-kit/moteur ; `materializePack` produit volontairement des AIF brouillons (non-ready) — ne pas "corriger" ce comportement, il est testé.
- Restent ouverts : P0 **N19, N20** (micro), puis P1 transport/MIDI/rack (N07–N12, N16–N18, N21–N26…), E12, E03, E15…

## Rollback

`git revert` du commit LOT 06 ou retour à `a555d10`. Aucun état externe modifié.
