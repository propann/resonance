# Contre-recette indépendante — conservation, tri, kits (lots 03–04)

01/01/2027. PR #7, SHA audité `bae9617336701677b1afe7aec806d54073deb226`, lots 03 (`d40eff9`) et 04. L'audit ne modifie pas cette branche. Fixtures synthétiques (sinus isolé, impulsion, DC), pont disque simulé et répertoires temporaires exclusivement. Aucun stock réel, matériel OP-1, fichier musical, ni transfert.

## 1. Ce qui progresse

Sur Node v24.24.0, les 12 tests ciblés de Vibe (lot03 5/5 et lot02b 7/7) passent : refus DC/NaN, niveaux par canal, détection annulation mono, centroïde FFT, ZCR et confiance nulle pour mot-clé. Le contrôle N76 (`--check` seul ne régénère pas) passe. Les deux autres tests Node lot04 échouent sur Linux : le code convertit le nom de pochette en minuscules pour le chercher, puis ouvre ce nom au lieu du nom réel. Fixture AZ_TEST_KIT.jpg -> az_test_kit.jpg inexistante. Le test négatif retrouve les problèmes PCM mais n'obtient pas le diagnostic « pochette invalide », car la lecture échoue d'abord. 1/3 Node, pas 3/3 portable.

## 2. Contre-exemples reproduits, à maintenir ouverts

| ID | Observation réelle | Critère de sortie |
|---|---|---|
| N30 / P0 | A et B ont le même basename, des hash différents et des notes 5/1. A déplacé récupère 1 au lieu de 5. Dans l'ordre B puis A, B disparaît de la liste (1 ligne au lieu de 2). L'hydratation perd aussi l'empreinte. | ID persistant + SHA des octets, pas basename. Exact chemin seulement si identité confirmée, match unique sur hash/ID; ambiguïté à résoudre; aucune suppression d'une autre entrée. Tester permutations, renommage réel, collision, changement racine et même chemin remplacé. |
| N31 / P0 | Le validateur de snapshot accepte chemin ../../, nom ../, paire vide et clé en double : zéro erreur pour quatre entrées. Le journal CLI vérifie seulement objet; le lecteur renderer est moins strict. | Un schéma partagé versionné snapshot/journal, confinement relatif, noms non vides et valides Windows/Linux, doublons/IDs détectés, empreintes structurées, préflight sous verrou avant toute mutation. Migration explicite des anciens formats; pas de perte de l'index. |
| E06 / P0 | Pad avec SHA attendu accepte le PCM de remplacement à l'ancien chemin sans appeler le résolveur. Si absent, accepte aussi le chemin de repli non vérifié. Une empreinte 'not-sha' passe validatePack. Le CLI indexe des hashes déclarés sans re-hacher; preview/transfer desktop ne passent pas le résolveur. | Vérifier les octets à CHAQUE ouverture avant décodage (direct et repli); hash trouvé ne vaut pas hash mesuré. Propager l'identité au renderer, préécoute, CLI et transfert. Refus explicite ou réparation guidée des anciennes références sans hash; ne jamais substituer silencieusement le son. |
| E09 / P0 | Doublon dont les bytes sont passés de la valeur initiale à [9] alors que le survivant vaut [5] : appel remove et fichier simulé supprimé. Pack illisible ignoré, protection fail-open. Le commentaire promet revalidation SHA, mais pas de re-hachage avant remove, pas de verrou couvrant la transaction; purge index par chemins demandés au lieu des suppressions confirmées. | Relire manifeste et inventaire des références avant action; échec d'inventaire = aucune suppression. Verrou commun + re-hachage des deux chemins + removeFileIfSha256 avec racine vérifiée, transaction/rejeu durables. Garder copies référencées, protéger tous formats de packs, tests fichier changé/absent/refus suppression/pack illisible. |
| N43 / P1, tri auto bloqué tant que non qualifié | Même PCM sinus 440 Hz dans deux racines temporaires, nom kick_fixture.wav vs vocal_fixture.wav : deux propositions de classement distinctes (Kick et Vocal), les deux exit 0. Le lot04 remet la confiance acoustique à 0, mais machine-tri utilise toujours le verdict nominal pour la cible. | Les indices nominaux ne doivent jamais autoriser le classement automatique sans corroboration; exporter statut à vérifier, hypothèse, provenance, confiance calibrée et résultats du moteur indépendant. Preuve dry-run puis copy-only. |
| N77 / P0 / DK05 | Répertoire sans kit : exit 0. Kit de 24 offsets DC distincts, format/target/version invalides, convention portant un autre nom et distinct=999, JPEG de 2 octets, aucun AIF : exit 0, « 1 conformes », 5/24 zones. | Refuser zéro kit si une collection est attendue. Schema complet (validatePack + convention liée au bon nom), vérifier PCM audible, mono, DC, niveau, distinct réel et source SHA. Décoder image, dimensions et identité; comparer pack sauvegardé, AIF et positions pads. Une différence de famille est exposée et justifiée, non masquée. Séparer « technique » et qualification Pro par écoute. |

N31/E06/E09 : constats supplémentaires sur lecture de code explicitement distingués des observations du harnais. Aucun incident réel présumé. N32/N41 sont toujours ouverts. N28/N38/N40 restent à contre-tester, pas clôturés par les 12 tests.

## 3. Mission de correction coordonnée

- **Agent tri / Vibe 1** : corriger N30/N31/E06/E09 avant toute action destructive; traiter la décision N43 (score nul => proposition, jamais application automatique). Utiliser l'empreinte de contenu réellement présent, séparée du hash de l'original avant transformation. Conserver métadonnées en cas de déplacement certifié. Éviter la refonte du studio.
- **Agent kits / Vibe 2** : propriétaire unique de l'audit kits, N77/DK05; intégrer les améliorations du lot04 sans écraser ses propres tests. Corriger casse Linux/Windows par résolution du nom réel et remplacer magic bytes par des petites images réellement décodables; vérifier les 24 pads effectivement audibles et l'AIF enregistré. Ne pas modifier le moteur du trieur.
- **Agent IA GPU** : PR #13 indépendante, qualification CLAP2 sur copies autorisées, abstention et comparaison avec baseline DSP; aucun déplacement automatique.
- Ne pas recopier le registre historique réduit de la PR #7 sur le registre maître (168 entrées). Reporter les preuves par ID et SHA.
- Conserver le candidat #12 UI/OP-1 original. Aucun Field, aucune fusion/deploy en attente de qualification.

## 4. Rejouer

Sur un worktree du SHA audité, copier le seul harnais depuis la PR #6 :
```bash
node --import tsx tools/audit-vibe-lots03-04.mts
npx vitest run src/services/lot02b-contre-recette.test.ts src/services/lot03-persistence.test.ts
node --import tsx --test tools/lot04-audit-kits.test.mjs
```
Le harnais caractérise les anomalies actuelles : son exit 0 signifie reproduction, pas conformité. Lors de la correction, écrire les tests normatifs inverses, puis rejouer sur une copie.
Preuve : [JSON](audits/2027-01-01/vibe-lots03-04-review.json).
