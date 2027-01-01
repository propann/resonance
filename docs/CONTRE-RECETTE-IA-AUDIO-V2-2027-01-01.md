# Contre-recette indépendante IA audio v2 — 1er janvier 2027

Candidat PR #17 : `4abc94958cd4d30eb329505141cbc1176f11a1f5`. Aucun changement dans la bibliothèque réelle, aucun poids téléchargé, aucune classification GPU exécutée ici. Tests Linux sur impulsions générées en répertoires temporaires. Pour le CLI hybride, seule l'inférence est simulée : les lectures, la création de cache, la validation de tête et les écritures sont le code réel. Le constructeur de corpus est exécuté sans simulation.

## Résultats positifs

- Ancien harnais `audit-hybrid-proposal-safety.py` : safe=true. Le rapport existant est refusé, le WAV extérieur via lien n'est pas analysé en mode --dir, le cache .tmp prévisible ne touche pas la source.
- Ancien harnais `audit-corpus-collisions.py` : 0 chemins dupliqués, 0 SHA divergents, 0 PCM identique traversant calibration/test ; originaux inchangés.
- Le rapport agent indique 759 train / 379 calibration / 379 test. Le score de propositions small est 0,750, medium 0,781, large 0,793 avec couverture avoisinant 28 %. Ce sont des valeurs communiquées par l'agent, pas reproduites ici. Le test gelé est distinct du jeu précédent, donc ne pas comparer naïvement les pourcentages. Le seuil 98 % n'est pas atteint. Les labels de répertoire ne remplacent pas une vérité terrain d'écoute.
- Selftest complet impossible dans cet environnement : PyTorch absent. Ne pas compter ce test comme réussi.

## Défauts résiduels reproduits

| ID | Cas réel sur fixture | Résultat observé |
|---|---|---|
| N88 | --cache-dir désigne un sous-dossier de --dir | CLI termine normalement et crée embeddings-small.json dans le stock |
| N89 | WAV symbolique dans le corpus source, vers un autre répertoire | Le constructeur copie le contenu extérieur dans le corpus, exit 0 |
| N90 | Le chemin labels.json du corpus pointe sur un WAV source temporaire | Le constructeur retourne 0 et remplace les octets du maître par du JSON ; SHA change |
| N91 | Deux lignes même groupe, partition train/calibration, champ split=calibration pour les deux | Le validateur historique accepte ; il ne valide pas les trois partitions |
| N92 | Tête proprement checksummée, mais autre modèle/révision/poids/taxonomie | L'interface CLI la transmet à set_head ; aucun rejet fondé sur la provenance |

La preuve JSON contient uniquement des empreintes de fixtures. Les deux derniers tests prouvent une absence de contrôle, pas une erreur numérique particulière de CLAP. Un vrai test de parité CPU/GPU froide reste nécessaire : le test partagé utilise les mêmes embeddings en cache.

## Contrat de correction

1. Refus **avant** construction du moteur et avant mkdir de toute sortie, cache, head et répertoire corpus situé dans le stock, ou parent/alias dangereux. Racines distinctes sur chemins canoniques, refus des reparse points, liens et fichiers existants non attestés ; écriture exclusive ou publication atomique dans une racine d'état vérifiée. Le constructeur doit refuser tout lien en composants source et sortie ; relecture bornée unique. Les deux manifestes et la tête entraînée ne doivent jamais écraser de fichiers via un lien. Le contrat concerne aussi run-ia-bench.py.
2. Validation stricte partition train/calibration/test sur toutes les entrées, champs split/partition cohérents, SHA et groupes indépendants sur TROIS ensembles ; refuser mode legacy pour qualification v2. Conserver des fixtures de même PCM à emballages distincts. Aucune tête qualifiée avec ensemble de calibration utilisé pour l'entraînement.
3. Un chargeur de tête commun à CLI/bench qui valide provenance complète et compatible avec le modèle actif (révision et poids), version taxonomie/DSP, dimensions, valeurs finies, classes et seuils ; hash vérifié ne suffit pas. Même modèle et même tête pour les parcours CPU/GPU ; comparer aussi les décisions d'embeddings calculés à froid séparément.
4. Rapport proposition enrichi d'une provenance vérifiable par le studio : source SHA-256, native rate/frames, bornes source, empreinte `mono-native-f32le-rate-v1` conforme PR #21, head SHA, poids/révision/taxonomie, statut abstention. Aucun tri automatique ; aucun export physique à partir d'une simple proposition. Garder PR #21 en revue vérifiée, ne pas adapter en affaiblissant sa lecture unique.

## Rejeu

Copier `tools/audit-hybrid-v2-boundaries.py` dans le checkout du SHA à contrôler (à côté de hybrid_tri.py). Python, NumPy et SoundFile requis, aucun modèle nécessaire.
```sh
python tools/audit-hybrid-proposal-safety.py
python tools/audit-corpus-collisions.py
python tools/audit-hybrid-v2-boundaries.py
```
Le dernier harnais observe les défauts ; après correction les cinq indicateurs doivent être faux, les sources intègres et les refus explicites. Le refus du constructeur est attendu si un chemin dangereux est présent ; tester aussi un corpus ordinaire qui réussit. Voir [preuve JSON](audits/2027-01-01/vibe1-hybrid-v2-boundaries.json).

Aucune fusion ni déploiement. N88–N92 restent ouverts jusqu'à une contre-recette verte sur les frontières complètes.
