# Contrat d'intégration — moteur de tri IA local (2027-01-01)

Branche : `feat/audio-ai-qualification-gpu`. Moteur : `tools/hybrid_tri.py` (DSP + CLAP2 local, tête supervisée sur embeddings). Ce document est le **contrat proposé** entre l'application Resonance et le moteur audio. Il ne remplace pas la machine de tri de production : l'agent chargé du tri intègre ce contrat après revue des résultats (voir `docs/BENCH-TRI-IA-2027-01-01.md`).

## Règles absolues

1. **Aucune mutation de fichier.** Le moteur lit des octets, ne déplace, renomme, supprime, réécrit aucun son. Toute action de rangement reste une décision humaine explicite, appliquée par la chaîne existante (dry-run par défaut, journal, SHA avant/après). **Durcissement N88** : le rapport `--out` est créé en exclusif (`O_CREAT|O_EXCL`), refuse tout chemin existant, tout lien/reparse point et tout emplacement dans la racine analysée ou le dossier cache ; le cache est écrit via un temporaire **unique et imprévisible** (`mkstemp`) puis `os.replace`, jamais via un nom `.tmp` prévisible qui pourrait être un lien vers un original ; un fichier cache lui-même lien est refusé. Le drapeau `no_file_was_modified` n'est émis que parce que ces chemins sont physiquement séparés et à création exclusive.
2. **Confinement de lecture (N89)** : `--dir` ne parcourt que des fichiers réguliers (liens et reparse points exclus au `lstat`), lit via lecture bornée confinée à la racine (refus échappement `..`, lien, fichier > 64 Mio lu avant lecture).
3. **Nom de fichier = indice, jamais preuve.** Toute décision provient du signal (porte DSP + embedding CLAP2 + tête supervisée). Le nom peut s'afficher à côté, jamais dans la décision.
4. **Abstention obligatoire** : cas incertains → `abstain` affiché « À vérifier », avec **seuils par famille** calibrés hors test. Aucun rangement automatique sans qualification indépendante et approbation.
5. **Aucun service cloud** : inférence 100 % locale, `HF_HUB_OFFLINE=1`, aucun envoi de sons, chemins ou embeddings. Pas d'API payante.
6. **Poids hors Git** : cache local sur le HDD WINDATA `D:/IA/modeles/clap2-cache` (par défaut via `default_cache_dir()` : `$RESONANCE_CLAP2_CACHE` > `D:/IA/modeles/clap2-cache` > repli `%USERPROFILE%/Models/clap2-cache`, jonction transparente conservée), SHA-256 épinglés dans `tools/clap2_model_spec.py`.
7. **Secours CPU (N92)** : `--device cpu` charge **la même tête supervisée** (fichier épinglé, SHA-256 vérifié, provenance modèle/taxonomie/en-tête) et le même cache d'embeddings ; les décisions sont identiques GPU/CPU (scores zero-shot calculés en numpy float64, tête en numpy) — vérifié décision par décision dans le banc (`cpu_gpu_decision_mismatches: 0`).

## Interface locale proposée (JSON sur stdio, ou IPC local équivalent)

Un seul binaire/CLI local, appelé par l'app en processus filho :

```
python tools/hybrid_tri.py --dir <dossier> --out suggestions.json \
    --model small --model-dir <snapshot> --device cuda:0 --cache-dir <cache>
```

- **Entrée** : dossier (analyse par lot) ou `--corpus` + `labels.json` (qualification). Option `--limit N` pour un premier passage borné.
- **Sortie** : `suggestions.json` + progression JSONL sur stderr (`{"progress": i, "total": n}`).

```json
{"schemaVersion": 1, "mode": "proposal-read-only", "no_file_was_modified": true,
 "model": {"name": "small", "revision": "…", "sha256": "…"}, "taxonomy": "resonance-types-v1",
 "cancelled": false, "processed": 761, "total": 761, "items": [
   {"file": "kick/AZ_Kick_….wav", "sha256": "…", "family": "kick", "structure": "one-shot",
    "status": "ok", "reasons": ["supervised head p=0.97 (threshold 0.50)"]}]}
```

Champs de décision : `family` (kick/snare/hihat/clap/cymbal/percussion/bass/808/lead/pad/vocal/fx/other/loop/multi-sound/reject/abstain), `structure` (one-shot/loop/multi-sound/abstain), `status` (ok/reject/long), `reasons` (explicabilité : quelle branche a décidé, marges, seuils).

## API de proposition unique (UI + découpe + kits)

`tools/propose_api.py` est le **point d'entrée unique** pour l'UI : un appel `--dir` + `--index` + `--head` (+ `--query` optionnel) produit un document de proposition lecture seule : décisions hybrides par fichier, top-k recherche texte (cosinus explicite), groupes de doublons PCM/quasi-doublons, layout kit 24 pads (convention `PAD_SUGGESTED_FAMILY`, slots incertains = `a-verifier`) et propositions de découpe (onsets mesurés + BPM mesuré sur les boucles). Sortie exclusive hors racines protégées, progression JSONL, annulation propre. Voir `docs/RECHERCHE-TEXTE-CLAP2-2027-01-01.md`.

## Contrat UI (un seul bouton, états explicites)

- Bouton **« Analyser / proposer le rangement »** sur la sélection ou le dossier courant.
- États par fichier : `en attente` → `calcul` → `suggestion` | `indécis (À vérifier)` | `rejeté (fichier invalide)`. Jamais de barre de progression bloquante : traitement par lots avec reprise (cache SHA), l'UI reste utilisable.
- **Annulation** : SIGINT/ESC → le moteur écrit un JSON partiel `cancelled: true` et s'arrête proprement ; reprise incrémentsale grâce au cache (SHA + révision modèle + version taxonomie).
- **Écoute rapide** intégrée (lecture du fichier source, inchangé) à côté de la suggestion.
- **Correction manuelle** : l'utilisateur peut corriger la famille/structure proposée ; la correction est journalisée comme label humain (source : correction, pas nom de fichier) et sert à réentraîner une version contrôlée de la tête supervisée. Jamais d'apprentissage en production depuis le nom.
- **Aucun bouton de suppression** dans cet outil.

## Cache et reprise

- Cache JSON `embeddings-<model>.json` : clé = SHA-256 des octets PCM, valeur = embedding + features DSP + modèle/révision/SHA + version taxonomie + policy d'entrée. ~217 Mo pour 106k vecteurs 512-D (small), ~407 Mo en 960-D (large). Écriture durcie (N88) : temporaire unique `mkstemp` + `os.replace`, refus si le cache est un lien.
- Tête supervisée `head-<model>-<taxonomie>.json` à côté, **schemaVersion 2 avec provenance complète** (modèle, révision, SHA poids, taxonomie, tailles train/calibration, clés features DSP) + **SHA-256 de la tête elle-même** vérifié au chargement. Entraînée sur la partition `train` uniquement ; **seuils par famille** calibrés sur la partition `calibration` uniquement ; test gelé. Jamais réentraînée sur le test.
- Reprise par lots : le cache rend l'analyse idempotente ; un processus interrompu repart sans réanalyser. Le banc mesure séparément **cache froid** et **cache chaud**.

## Qualification requise avant tout rangement automatique

Objectif ≥98 % de précision par famille auto-rangée = **objectif**, atteint seulement avec preuve sur corpus humain indépendant (voir banc). Tant que la preuve manque : le moteur ne fait que **proposer**, et les cas `abstain` vont en « À vérifier ». Voir `docs/BENCH-TRI-IA-2027-01-01.md` pour les mesures réelles 2027-01-01.
