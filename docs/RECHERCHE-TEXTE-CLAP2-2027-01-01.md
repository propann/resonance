# Recherche textuelle CLAP2 locale + dédup + API de proposition (2027-01-01, PR #17)

Tout est **local, hors ligne, lecture seule** : aucun poids ni audio dans Git, aucune mutation du stock, aucun tri automatique. Modèles sur le HDD WINDATA `D:/IA/modeles/clap2-cache` — chemin **par défaut** des outils (`default_cache_dir()` : `$RESONANCE_CLAP2_CACHE` > `D:/IA/modeles/clap2-cache` > repli `%USERPROFILE%/Models/clap2-cache`, jonction transparente conservée). SHA-256 épinglés inchangés ; vérifié de bout en bout sans `--cache-dir` (analyse + recherche depuis D:). Tout l'IA de GAMMA est sur `D:/IA` (modeles/clap2-cache, llama.cpp, ollama actif, ollama-legacy-C-2027-01-01), jonctions transparentes sur C: ; C: passé de 4,3 à ~33 Go libres.

## 1. Moteur de recherche — `tools/clap2_search.py`

- **Requêtes texte FR/EN** encodées par CLAP2 **toujours sur CPU en float64** → résultats identiques quel que soit le device (cohérence CPU/GPU, N92).
- Métrique = **cosinus explicite** (produit scalaire de vecteurs normalisés, dans [-1,1]), rapporté sous le champ `cosine`. **Jamais de confiance/probabilité inventée** : aucun softmax, aucun seuil présenté comme une certitude.
- **Index d'embeddings versionné** : fichier JSON `index-<model>-<taxonomy>.json`, schemaVersion 2, contenant taxonomie + modèle + révision + SHA-256 du modèle + SHA-256 de l'index lui-même (vérifié au chargement) + par entrée : chemin relatif, SHA-256 fichier, SHA-256 PCM canonique, embedding. Création **exclusive** (jamais d'écrasement → versions). Les embeddings sont repris du cache à clé SHA (pas de réanalyse).
- `search --query "…" --top-k N` → top-k avec `cosine` par résultat.
- `dedup --threshold T` → **rapport uniquement** : groupes PCM exacts (SHA PCM identiques) + clusters de quasi-doublons (cosinus ≥ T). **Rien n'est supprimé, déplacé ou renommé.**

## 2. API de proposition unique — `tools/propose_api.py`

Un seul appel produit un document JSON de proposition pour l'UI, la découpe et les kits :

```
python tools/propose_api.py --dir <dossier> --index <index.json> --head <head-v2.json> \
    --model small --model-dir <snapshot> --cache-dir <cache> --device cuda:0 \
    [--query "caisse claire sèche"] [--top-k 10] --out proposal.json
```

Contenu : par fichier → décision hybride (famille/structure/statut/reasons, seuils par famille, tête v2 épinglée SHA) + `query_cosine` si requête + `pcm_duplicates` + `near_dup_cluster` ; plus `search_topk`, `dedup`, `kit` (layout 24 pads aligné `PAD_SUGGESTED_FAMILY`, slots non remplis = `a-verifier`) et `slices` (boucles : marqueurs proposés aux onsets mesurés + BPM mesuré). Sortie en création exclusive hors racines protégées, progression JSONL stderr, annulation SIGINT avec document partiel `cancelled:true`.

## 3. Mesures (voir §4 pour les chiffres à jour)

Banc `tools/bench-search.py` sur le corpus gelé : précision@5/@10 FR et EN par famille sur la partition **test** seule ; calibration du seuil de quasi-doublons sur train+calibration, évaluation sur test ; déterminisme (2 runs identiques) ; index construit une fois (cache chaud) vs froid.

## 4. Résultats mesurés (corpus v3, test gelé n=433 ; preuves `docs/audits/2027-01-01/search-*-bench.json`)

**Recherche texte (précision@k macro sur 15 familles, requêtes FR/EN, top-k sur tout l'index)** :

| modèle | FR p@5 / p@10 | EN p@5 / p@10 |
|---|---|---|
| **small** | 0,032 / 0,042 | **0,353 / 0,350** |
| medium | 0,067 / 0,067 | 0,349 / 0,351 |
| large | 0,072 / 0,072 | 0,291 / 0,284 |

→ **small recommandé** (meilleur EN, meilleur compromis). Recherche déterministe (2 runs identiques). Le texte FR est nettement moins bon que EN avec CLAP2 (entraînement majoritairement anglophone) : à documenter pour l'UI (proposer EN + FR).

**Quasi-doublons (cosinus d'embedding, seuil calibré sur train+calibration, évalué sur test)** : small seuil 0,932 → test **P=0,820 / R=0,983 / F1=0,894** ; medium 0,931 → 0,824/0,969/0,890 ; large 0,914 → 0,810/0,986/0,889. La dédup PCM exacte (SHA canonique) reste la seule parfaite (0 doublon PCM dans le corpus grâce au constructeur N91). Rien n'est supprimé : rapport uniquement.

**Index** : build ~50 s pour 1 517 fichiers (cache chaud ; embeddings repris du cache SHA). Fichiers index exclus de Git (embeddings dérivés de la bibliothèque privée).

## 5. Bench hybride v3 (corpus v3, test n=433)

Propositions famille (hors rejets) : small 0,412 / medium 0,439 / large 0,434 de précision, couverture ~0,25–0,29, **unsafe 0**, **0 mismatch CPU/GPU** sur les 3 modèles. Baseline même corpus : named 0,924, blind 0,406, guarded 0,771 (cov 0,081). **≥98 % non atteint, non revendiqué.** Voir docs/BENCH-TRI-IA-2027-01-01.md.

## 6. Limites honnêtes

- La recherche texte CLAP2 zero-shot est un **assistant de classement/proposition**, pas un verdict : précision@10 mesurée 0,04 (FR) / 0,35 (EN) sur 15 familles — insuffisante seule pour un rangement automatique (cohérent avec l'objectif ≥98 % non atteint côté analyse hybride : 0,41–0,44 sur ce corpus).
- Quasi-doublons par cosinus : F1 ~0,89 au seuil calibré — utile pour PROPOSER des clusters à vérifier, pas pour décider seul ; la dédup **PCM exacte** (SHA canonique) reste la seule parfaite.
- Labels du corpus issus de l'organisation des dossiers : curation par double écoute humaine prévue au protocole avant toute utilisation réelle.
