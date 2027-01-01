# Contre-recette CLAP2 : recherche, déduplication et API

PR #17, SHA `e2c2e2d4ca236492e87d93283aa17286ac033104`, 1er janvier 2027. Les selftests réels `propose_api.py --selftest` et `clap2_search.py --selftest` passent. La contre-recette introduit des hypothèses différentes : vecteurs manquants, index périmé, scope étranger, contenu identique et structure multi-son. Pas d'exécution de modèle réel ; seul le moteur d'analyse et encodeur texte sont remplacés dans le test CLI ; le chargement, l'index, la déduplication et la production du JSON sont réels. Aucun fichier du stock, ni poids ni morceau fourni.

| ID | Constat | Preuve |
|---|---|---|
| N93 | L'API attribue le cosinus d'un ancien fichier au nouveau SHA, et accepte un index d'un autre modèle/révision/taxonomie/racine. | CLI sur une impulsion temporaire : cosinus 1,0 attaché au nouveau SHA ; search_topk contient l'ancien SHA. |
| N94 | La déduplication mélange les identités de lignes quand des embeddings sont absents. | Fixture 4 lignes : 1 paire exacte et 1 paire de voisins disjointes, 2 clusters attendus, 1 obtenu. |
| N95 | Deux matrices denses N×N (dans dedup_report puis à nouveau propose_api) et boucles Python quadratiques. | Constat statique : à 106 181 entrées, une matrice float64 = 90 195 238 088 octets / **84,001 Gio**. Non allouée pour le test. |
| N96 | Deuxième convention OG incompatible, source en double, multi-son accepté comme pad. | 6 touches divergentes 18/19/20/21/23/24, deux copies du même SHA choisies, multi-son accepté. |
| N97 | slice_proposal affirme proposer des marqueurs, mais ne renvoie que le nombre d'onsets. | Fixture 8 onsets : proposed_slices=8, aucune région ni borne. |

## Décisions d'intégration

- Un index doit être borné, validé par schéma strict et scope (modèle, poids, révision, taxonomie, prétraitement, dimension, racine attendue). SHA interne ≠ confiance. Vérifier SHA des octets sources avant émission de résultat utilisable ; chemin seul n'est pas une identité. Zéro vecteur, NaN, mauvais format/dimension, entrée divergente ou dupliquée : refus explicite. À chaque résultat périmé, abstention et réindexation ; ne jamais attribuer l'ancienne similarité à la nouvelle source.
- Utiliser identifiants stables pour exact/voisins, distinguer paire proche et composante transitive. Ne jamais confondre proximité cosinus et égalité PCM. Tester index clairsemé et fichier modifié entre analyse et recherche. Ne pas tronquer les SHA dans les identités.
- Pas de matrice dense ; un pipeline seul, candidats top-k ou voisinage borné, pagination/annulation, RAM/VRAM mesurées à plusieurs tailles, estimation réaliste du passage à 100k. Si recherche approchée : rappeler son caractère approximatif et mesurer rappel. Pas de suppression du stock.
- La convention unique et le plan de pad sont dans PR #21 au SHA `837f73f6373aa458f9c8b0a12ca04079cdb09f27` : `OP1_DEFAULT_CATEGORIES`, `assistantKitProposal`. L'API Python produit des candidats, pas un deuxième plan. Export compatible `mono-native-f32le-rate-v1` avec trames source/rate/segment, SHA fichier et provenance ; champs de labels humains/modèle distincts, chapeau hat explicite, seuil d'abstention et validité. Pour découpe, réutiliser les régions natives de la chaîne oneShotPlan ; un compteur d'onsets n'est pas une tranche découpable.
- Le studio sait déjà importer, changer une alternative, revenir au son initial, sauvegarder en copie avec relecture SHA, sans autoriser l'envoi matériel. Ne pas abaisser ces garde-fous pour adapter le JSON.

## Mesures communiquées par Vibe 1, non reproduites ici

Corpus v3 test n=433 : small 41,2 %, medium 43,9 %, large 43,4 % de précision des propositions, couverture 25–29 %. Texte small p@10 FR 4,2 %, EN 35,0 %. Quasi-doublons small F1 0,894 au seuil 0,932. L'API applique 0,98 en dur : adapter seuil/version au banc ou afficher clairement le nouveau seuil non qualifié. Les labels de répertoire sont faibles ; le test indépendant doit être humain, gelé, à trois partitions. Pas de promesse de tri automatique ni 98 %. Le chiffre v2 et celui v3 ne sont pas directement comparables.

## Rejeu

Copier `tools/audit-clap2-proposal-contract.py` dans le checkout PR17, à côté des outils concernés. Python + NumPy ; aucun GPU requis.
```sh
python tools/propose_api.py --selftest
python tools/clap2_search.py --selftest
python tools/audit-clap2-proposal-contract.py
```
[Preuve JSON](audits/2027-01-01/vibe1-clap2-proposal-contract.json) : test actuel rouge sur N93, N94, N96 et N97 ; N95 statique calculé. N88–N92 restent ouverts selon la précédente contre-recette. Ajouter des assertions de conformité sur post-correctif et garder le stock en lecture seule. Pas de fusion ni déploiement.
