# Carte timbrale 3D — Signal Lab

Base main : 5f1e39c20283d1be1efba538e9c950d24809c2ef.

La carte utilise Canvas 2D pour rasteriser une projection perspective d'un véritable volume 3D. La caméra tourne sur deux axes (yaw/pitch), sans moteur 3D supplémentaire. Chaque point porte un identifiant de sample. Ce n'est pas un embedding perceptuel ou une classification automatique.

## Axes
- X : passages à zéro par échantillon, taux dans [0,1] ; indice de rugosité, **pas** une mesure de fréquence fondamentale.
- Y : facteur de crête pic moins RMS, en dB (champ historique dynamicRangeDb), transformé par v/(v+12). Ce n'est pas la plage dynamique d'un enregistrement.
- Z : durée en secondes, transformée par v/(v+1). Les deux transformations comprimées sont strictement croissantes et évitent de plaquer toutes les grandes valeurs sur une frontière.
- Couleurs : familles existantes, pas des mesures. Les coordonnées ne sont pas inventées par type. Le centroid historique est approximé à partir du taux de passages à zéro, donc n'est pas utilisé comme axe indépendant.

Exclusion : les manifestes signalés non mesurés et les champs historiques dépourvus de preuve de mesure (centroid nul/non fini sans indicateur explicite), durées nulles et valeurs incohérentes ne sont pas placés. Calcul existant sur canal 1. Pas de calcul massif lors de l'ouverture.

## Usage
Glisser pour tourner ; Maj+glisser ou mode Déplacer pour translater ; molette/boutons pour zoomer ; Recentrer réinitialise la caméra. Le clic sélectionne le point proche (une orbite ne sélectionne pas) ; les flèches tournent, Maj+flèches déplacent, Entrée sélectionne le point suivant, Espace écoute. La liste de points, le filtre par famille et la recherche donnent un accès clavier direct. Survol purement informatif ; écoute explicite par le transport existant, y compris via le résolveur de fichier autorisé.

Le bouton Analyser ne lit que le sample nommé : mesure existante sur le buffer résolu et mise à jour en mémoire de session (pas d'écriture du fichier ou du manifeste). Un changement de source ou de sample pendant l'analyse invalide la demande. Les mesures de la session peuvent être perdues lors d'un rechargement du manifeste : persistence à étudier séparément, sans masquer le statut.

Budget fixe de 5 000 points, échantillonnage déterministe réparti dans la liste filtrée, inclusion du point déjà sélectionné. Compteurs explicites des résultats mesurés/non représentés/affichés. Le filtre peut isoler n'importe quel résultat avant l'échantillonnage. Pas de promesse de FPS sur la machine utilisateur.

## Recette
```sh
npm run typecheck
npm run lint -- --quiet
npm test
npm run build
# Pour recette navigateur : npm run dev -- --host 127.0.0.1 --port 3197
python3 tools/recipes/timbre-3d.py --browser /chemin/chromium --url http://127.0.0.1:3197
```
Python Playwright et Chromium locaux requis pour la recette. Fixtures synthétiques uniquement, impulsion PCM de test (pas de musique), aucun accès au stock. L'application réelle est ouverte via le bouton carte de la sidebar. Pas de qualification Electron/matériel.

Résultats : typecheck, lint (quiet) et build réussis ; 393 tests dans 44 fichiers. Chromium : état vide et 81 fixtures, recherche/famille, orbite, recentrage, sélection par clavier et souris, tooltip, audition d'une impulsion et mesure individuelle. 106001 mesures synthétiques : 5000 points affichés, sélection forcée dans la limite et recherche du dernier résultat. Aucun pageerror. Capture hors dépôt. Écoute physique et persistance après relance non qualifiées.
