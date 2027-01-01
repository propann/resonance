# Recette inter-agents : PR #12, #14 et #15 — 01/01/2027

## Candidat commun #12

`4d1170afe636da241d8ba1740bc23f84c58dbc70` publié, arbre vérifié. Les cinq échecs signalés par Vibe2 ont été reproduits sur `bbd1e39` avec Node 26.14.0 : 405/410, stockage navigateur indéfini; Node 24.24.0 : 5/5 ciblés. Correction de la configuration de test JSDOM, pas de stockage Node sur disque. Deux tests supplémentaires N87 ont reproduit une notification d'inventaire tardive (succès obsolète et rejet obsolète) écrasant le statut de sortie audio actuel; correctif sur #12. **413/413** sur les deux runtimes + 2/2 Node desktop; tsc 0, lint 0 erreur/66 avertissements, build vert. [Rapport #12](https://github.com/propann/resonance/blob/4d1170afe636da241d8ba1740bc23f84c58dbc70/docs/CONVERGENCE-STUDIOS-OP1-2027-01-01.md). Aucun test matériel ni Electron Windows.

## Vibe2 #14

SHA `4b07c02b1e2e88d0f57133526ca521b224982da3`, non fusionné. Dans un worktree de test, reprendre uniquement les cinq fichiers code/tests/config de #12 (sans modifier #14 distant) : **436/436** Vitest sur Node 26.14.0, dont les 23 tests de qualification kits. Le problème des cinq tests préexistants est levé. Le verdict 54 kits du stock reste un rapport agent. Les contre-exemples [N86/N77/N37](CONTRE-RECETTE-VIBE2-REPRISE-2027-01-01.md) restent ouverts et bloquent la validation de la chaîne. Pas de « Pro » automatique. Ne pas traiter les 436 tests comme une preuve de conformité complète.

## Nouvelle PR #15 conservation

`bf9dbb872190901f907a0f5474f8c482d0c77bf7`, base `bae9617`. Les 21 tests de conservation passent indépendamment, et son harnais `audit-vibe-lots03-04-preuve.mts` démontre que les huit anciennes assertions de défaut N30/N31/E06/E09/N43 cassent bien (corrections réelles). Excellent progrès, mais les critères suivants doivent encore être satisfaits avant intégration.

| ID | Nouvelle contre-recette sur bf9dbb8 | Critère de sortie |
|---|---|---|
| N30 | Une ancienne ligne étoilée disparaît, deux nouvelles lignes partagent son hash : note 5 héritée par les deux, malgré ambiguïté du déplacement. | Correspondance biunivoque et unique des anciens/nouveaux ID; ambiguïté explicite, ne pas dupliquer automatiquement l'historique. Préserver les sons non sauvegardés au changement de racine. |
| N31 | Nom Windows `..\\escape.wav` et `CON.wav` acceptés (zéro erreur). Deux chemins équivalents `/A` et `/A/` non détectés comme doublon. | Unifier normalisation canonique et casse selon support, refuser séparateur Windows et noms réservés; schéma partagé par snapshot/journal/rebuild/renderer. Le journal CLI vérifie encore seulement objet, constat statique. |
| E06 | Deux lectures indépendantes : décodage des bytes remplacés, puis hash de bytes originaux revenus entre temps. Le mauvais buffer est accepté, missing=0. | Lire une seule fois les bytes capturés, vérifier SHA de CES bytes avant de décoder; cache indexé par identité (pas nom seul). Même contrat CLI, desktop et qualification. Preview/transfer passent un résolveur undefined : le remappage desktop reste à faire (lecture statique). |
| E09 | Pont simulé listant les packs renvoie EACCES; un pack présent référence la copie. Le code assimile l'échec à aucun dossier : aborted=null, suppression confirmée d'un son référencé. | Aucun inventaire inaccessible assimilé à absence. Stat ciblé sous bail et racine vérifiée; tout EACCES/erreur bloque. Inventaire + manifeste avant mutation sous verrou; pas de suppression de repli sans removeFileIfSha256; pack conforme et identité des références. |

Harnais [JSON](audits/2027-01-01/pr15-identity.json) ; `node --import tsx tools/audit-pr15-identity.mts` depuis le SHA #15 exact. Observations sur données fictives/pont mémoire uniquement. Aucun fichier réel modifié. Les cas historiques corrigés ne sont pas effacés : critères élargis ci-dessus. N43 : test identique ancien cas à vérifier réussi, calibration indépendante de la vraie reconnaissance reste due.

### Contrat inter-agents à raccorder

La signature `materializePack` sur #15 ajoute vérification SHA, alors que le CLI #14 ne fournit pas son paramètre sha256Of. Constat de code, pas encore recette de fusion : dès qu'un pack porte sourceSha256, les pads risquent d'être refusés faute de vérificateur. Les deux agents doivent partager une API single-read vérifiée (bytes et décodage liés), ne pas contourner en supprimant le SHA. #13 fournit IA locale, aucun appel dans la chaîne sans validation. Les agents restent sur leurs branches; aucun merge global avant contre-exemples corrigés. N28/N37/N38/N40/N41 restent ouverts et documentés.
