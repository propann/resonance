# Sons similaires — pilote d'échange d'embeddings

Base PR #16 : `38a6ca96c2894ac3426eb5d774191266331f5c10`.

## État réel
CLAP2 / générateur de vecteurs non qualifié dans ce lot. Aucun modèle, poids, dataset, cache Vibe ou contenu de bibliothèque privée téléchargé ni importé. Aucun appel réseau, aucun classement, aucune estimation de confiance. La provenance de l'index chargé est déclarative : sa validation syntaxique ne prouve ni son modèle ni sa qualité sémantique. `synthetic` reste marqué fixture ; `unqualified` reste non qualifié. Les deux états sont seuls autorisés.

Depuis la carte timbrale 3D de l'accueil, choisir « Sons similaires », charger explicitement un JSON local, sélectionner un son de la bibliothèque, puis « Chercher les voisins ». L'index est en mémoire durant cette ouverture du panneau. Pas de persistance/indexation automatique. Le filtre famille/recherche existant et l'explorateur partagé délimitent les chemins candidats. La carte reste physique (ZCR, facteur de crête, durée) ; anneaux pointillés violets sur les candidats déjà visibles, **aucun point créé, aucune projection sémantique fictive**. Un candidat sans mesure peut apparaître dans les résultats, jamais sur la carte.

## Schéma d'échange pilote v1

Exemple syntaxique entièrement fictif (pas de vecteurs ou SHA réellement mesurés) :

```json
{
  "schema": "resonance-embeddings-pilot/1",
  "provenance": "synthetic",
  "identity": {
    "model": "fixture-only",
    "revision": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "taxonomy": "fixture-v1",
    "preprocessing": "fixture-v1",
    "dimension": 3
  },
  "rows": [
    {
      "path": "01_ONE_SHOTS/01_DRUMS/01_KICKS/fixture.wav",
      "sha256": "1111111111111111111111111111111111111111111111111111111111111111",
      "vector": [1, 0, 0]
    }
  ]
}
```

- Identité unique de l'espace : identifiant modèle, révision immuable (40/64 hex), version taxonomie, version prétraitement, dimension. Une ligne ne peut pas remplacer cette identité. Les vecteurs de modèles/révisions/taxonomies/prétraitements ou dimensions différents ne sont pas comparables.
- SHA-256 `path` = octets complets du fichier original, pas le nom ou la représentation PCM décodée. Chemin relatif exact dans la bibliothèque autorisée ; pas de chemin absolu, traversée, URL, caractère de contrôle ni doublon (même casse/normalisation Unicode).
- Vecteurs réels finis, dimension 2 à 2048, norme non nulle, normalisation numériquement stable. SHA dupliqué avec vecteurs différents = refus de tout l'index. Taille JSON 16 Mio, max 20 000 lignes et 2 millions de composantes ; ce n'est pas encore un index 106k × 512. Import du cache privé/format inconnu impossible par construction.
- Top 20 exact (cosinus signé entre -1 et +1), ties déterministes par chemin, doublons de contenu exclus par SHA, référence exclue. Ce score ne représente ni probabilité de même classe ni précision.

## Contrôle des sources
La recherche vérifie d'abord le SHA de la référence sur les octets du disque (lecture explicitement déclenchée et bornée à 64 Mio en pré/post contrôle), via le pont Electron déjà autorisé. Un cache audio par chemin n'est jamais preuve de cette empreinte. Les résultats restent **candidats à vérifier** : le fichier indexé d'un voisin peut avoir été remplacé. Cliquer Sélectionner ou Écouter revalide ses octets et refuse la différence ; seul le buffer décodé de ces octets vérifiés alimente la sélection et le transport partagé. Aucune lecture globale des candidats, aucun déplacement/écriture des sources, aucun accès dans un navigateur sans pont disque. Une nouvelle lecture est nécessaire à chaque nouvelle action vérifiée : l'état disque peut changer. Le changement de dossier ou de vue invalide les actions en cours. Les contrôles techniques du vecteur et des octets ne certifient pas l'inférence du modèle.

## Validation
```sh
npm run typecheck
npm run lint -- --quiet
npm test
npm run build
# Lancer vite sur loopback : ./node_modules/.bin/vite --host 127.0.0.1 --port 3197
python3 tools/recipes/embedding-neighbors.py --browser /chemin/chromium
```
434 tests / 59 fichiers, typecheck, lint quiet et build verts. Recette réelle Chromium à l'entrée carte, pont disque IPC **simulé** : 4 WAV impulsions synthétiques, index de vecteurs explicitement synthétiques, validation octets de référence, ordre cosinus signé, candidat volontairement périmé refusé, audition fraîche et sélection du bon voisin, import malformé rejeté, aucune écriture audio/manifest et zéro pageerror. Capture hors Git.

À qualifier séparément : adaptateur export du modèle approuvé sur copies autorisées, provenance/révision/normalisation réellement attestées, dimension et métadonnées de fenêtre, benchmark aveugle qualitatif, persistance/index de grande taille et recherche interactive sur GAMMA/ALPHA. Ne pas fusionner avec un cache de production ni lancer d'analyse massive avant ces preuves. Aucun modèle IA ou précision réelle testé ici.
