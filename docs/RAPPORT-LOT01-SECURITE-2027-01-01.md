# RAPPORT DE LOT 01 — Sécurité des données (fix/qualite-conservation)

Base : b72dc57 (PR #6). Branche : fix/qualite-conservation. Date : 2027-01-01.

## IDs traités

| ID | Statut | Preuve | Fichiers |
|---|---|---|---|
| E07 | CORRIGÉ | Préflight fabrique avant purge ; test réel : machine factice + sentinelle `user-original.aif` + kit sans sources → « aucune purge effectuée, machine intacte », sentinelle intacte | tools/fabrique-pack-batterie.mts |
| E08 | CORRIGÉ | `clean()` ne supprime plus les audio non convertis → quarantaine `.quarantaine/` + SHA-256 ; test lot01-safety | tools/reception-downloads.mts |
| E10 | CORRIGÉ | Extraction en staging neuf, code retour + inventaire vérifiés, publication atomique, `done` seulement après succès ; 2 tests lot01-safety | tools/reception-downloads.mts, tools/safe-fs.mts |
| S02 | CORRIGÉ | `replaceVerified` : copie vérifiée + relue + empreinte avant tout retrait de l'original ; 2 tests | tools/safe-fs.mts, tools/reception-downloads.mts |
| E14 | CORRIGÉ | `op1:sendPack` valide l'AIF (FORM/COMM/APPL op-1 + JSON + 24 marqueurs + SSND) avant écriture, refuse l'écrasement sans `allowOverwrite`, écrit en tmp + rename + relecture SHA-256 | desktop/main.cjs |
| N06 | CORRIGÉ | `TOOLS.*.destructive` + `tools:run` exige `opts.confirm` ; ToolsMenu : case « Confirmer les actions destructives » obligatoire, label ⚠ | desktop/main.cjs, desktop/preload.cjs, src/services/toolsBridge.ts, src/components/ToolsMenu.tsx |
| N37 | CORRIGÉ | `assertInside` / `assertNoSymlinkComponents` (safe-fs) + verifier-tri refuse liens fichiers et dossiers ; 2 tests | tools/safe-fs.mts, tools/verifier-tri.mts |
| N46 | CORRIGÉ | machine-tri refuse le DC seul (acPeak < 1/32768 après retrait du DC) avant transformation ; test acPeak | tools/machine-tri.mts, tools/safe-fs.mts |
| S01 | PARTIEL | verrou commun sur le nouveau code seulement ; anciennes voies à migrer | tools/safe-fs.mts |
| S05 | PARTIEL | validation AIF + empreinte côté transfert ; transaction paire pack+convention + garde racine covers à finaliser | desktop/main.cjs |

Restent OUVERT (lots suivants, non traités ici) : E09, N28, N30, N31, N32, N38, N40, N41.

## Tests / portes

- `npm run typecheck` : OK
- `npm run lint` : 0 erreur (57 warnings)
- `npm test` (vitest) : 377/377
- `node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs` : 7/7
- `node --import tsx --test tools/lot01-safety.test.mjs` : 8/8
- `npm run build` : OK
- `npx electron desktop/fs-selftest.cjs` : 15/15

## Rollback

branche dédiée ; revert du commit de lot suffit. Aucun stock réel touché
(tests sur fixtures : /tmp factices).

## Risques restants

- E07 : le préflight double le temps de génération en mode --machine (build en mémoire x2).
- E08 : la quarantaine peut grossir si des conversions échouent en série — à purger manuellement après vérification.
- S01/S05 partiels : les anciennes voies d'outils n'ont pas encore le verrou commun ni la transaction paire.
