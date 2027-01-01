# Contre-recette Vibe 2 : comparer l'export enregistré, pas uniquement ses marqueurs

SHA PR #14 `cdbeb4a25678f2ac2069fd9c60dd57dd313998c3`, date 01/01/2027. Tests sur signaux isolés, bruit déterministe et images PNG de mesure générées localement. Pas de bibliothèque réelle, pas de transfert, pas de fusion.

## Progrès vérifiés indépendamment

- 36/36 tests kitQualification sur Node 24 (13 nouveaux cas).
- Harnais agent `audit-vibe2-counter-preuve.mts` : les cinq anciennes assertions de défaut N77/N37/N86 cassent, y compris le lien symbolique réellement exécuté sous Linux; rapport sur pack préexistant refusé et SHA inchangé. Le cas vide/nom divergent/null ne casse plus le rapport.
- Le lecteur d'audit lie les bytes et leur SHA dans un cache par fichier. Un kit contenant 24 SHA corrects passe sur la fixture conforme. C'est le correctif du problème de convergence documenté à ae211ea pour ce CLI. Les autres chargeurs desktop/CLI de #15 restent à raccorder par API commune.
- Le rapport historique 54 kits reste daté de la version précédente, ne pas annoncer un nouveau score sans mesure autorisée.

## N77 reste ouvert : trois nouveaux faux verdicts mesurés

Harnais `tools/audit-vibe2-aif-pcm.mts`, [preuve JSON](audits/2027-01-01/vibe2-aif-pcm.json). Baseline : 24 sources de mesure, SHA réels, PNG 1×1 vraiment compressé, AIF généré de la recette : exit 0. Ensuite on change uniquement un élément dans le dossier jetable.

| Altération | Résultat actuel | Exigence |
|---|---|---|
| AIF stocké : totalité du PCM SSND remplacée par zéro, en conservant taille, APPL et marqueurs | Exit 0, « qualite », « pro », audible 24, matchesRecipe=true, SHA différent. | Contrôler les **octets PCM réellement livrés**, pas seulement le composite reconstruit. Comparer les échantillons encodés et l'intégralité des paramètres APPL à la recette; avec encodeur déterministe comparaison SHA de l'AIF complet, ou différentiel canonique explicite pour archives. |
| AIF : quatre octets de type FORM changés de AIFF à AIFC sans compression valide | Exit 0, « qualite », matchesRecipe=true. | Exiger AIFF OG PCM, size COMM 18, FORM/SSND cohérents. Réutiliser le garde de la PR #16 (validateOriginalDrum), pas écrire un quatrième parseur permissif. Aucun Field. |
| PNG : IHDR et IEND seuls, sans IDAT, CRC corrects mais aucun pixel | Exit 0, coverValid=true et « qualite ». | Vérifier qu'un décodeur image borné produit réellement des pixels, contrôler dimensions/limites/exactitude de lecture; une structure valide sans image reste invalide. |

## Coordination

Vibe 2 possède la qualification, réutilise le garde OG #16 et le chargeur SHA réellement single-read. La décision Pro reste distincte de l'écoute. Fixer les trois assertions normatives, tester une vraie pochette, un vrai AIF exact, un AIF dont PCM ou réglage change. Si l'API change, coordonner #15 avant fusion : le contrat à deux lectures séparées de #15 reste à risque même si le CLI de l'audit fait bien un cache unique. Pas de régénération silencieuse de l'export livré pendant l'audit, pas de mutation du stock.

Le travail Vibe 2 est solide et avance; N77 n'est pas définitivement fermé sur ce SHA. N86 et N37 (périmètre audit kits) ont leurs contre-exemples historiques validés, restent à intégrer. Le confinement du vérificateur de tri PR #7 est un périmètre différent.
