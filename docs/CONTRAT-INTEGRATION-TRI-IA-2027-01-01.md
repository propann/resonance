# Contrat d'intégration — moteur de tri IA local (2027-01-01)

Branche : `feat/audio-ai-qualification-gpu`. Moteur : `tools/hybrid_tri.py` (DSP + CLAP2 local, tête supervisée sur embeddings). Ce document est le **contrat proposé** entre l'application Resonance et le moteur audio. Il ne remplace pas la machine de tri de production : l'agent chargé du tri intègre ce contrat après revue des résultats (voir `docs/BENCH-TRI-IA-2027-01-01.md`).

## Règles absolues

1. **Aucune mutation de fichier.** Le moteur lit des octets, ne déplace, renomme, supprime, réécrit aucun son. Toute action de rangement reste une décision humaine explicite, appliquée par la chaîne existante (dry-run par défaut, journal, SHA avant/après).
2. **Nom de fichier = indice, jamais preuve.** Toute décision provient du signal (porte DSP + embedding CLAP2 + tête supervisée). Le nom peut s'afficher à côté, jamais dans la décision.
3. **Abstention obligatoire** : cas incertains → `abstain` affiché « À vérifier ». Aucun rangement automatique sans qualification indépendante et approbation.
4. **Aucun service cloud** : inférence 100 % locale, `HF_HUB_OFFLINE=1`, aucun envoi de sons, chemins ou embeddings. Pas d'API payante.
5. **Poids hors Git** : cache local (`%USERPROFILE%/Models/clap2-cache`), SHA-256 épinglés dans `tools/clap2_model_spec.py`.
6. **Secours CPU** : `--device cpu` même code, mêmes décisions (métriques CPU dans le banc).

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

## Contrat UI (un seul bouton, états explicites)

- Bouton **« Analyser / proposer le rangement »** sur la sélection ou le dossier courant.
- États par fichier : `en attente` → `calcul` → `suggestion` | `indécis (À vérifier)` | `rejeté (fichier invalide)`. Jamais de barre de progression bloquante : traitement par lots avec reprise (cache SHA), l'UI reste utilisable.
- **Annulation** : SIGINT/ESC → le moteur écrit un JSON partiel `cancelled: true` et s'arrête proprement ; reprise incrémentsale grâce au cache (SHA + révision modèle + version taxonomie).
- **Écoute rapide** intégrée (lecture du fichier source, inchangé) à côté de la suggestion.
- **Correction manuelle** : l'utilisateur peut corriger la famille/structure proposée ; la correction est journalisée comme label humain (source : correction, pas nom de fichier) et sert à réentraîner une version contrôlée de la tête supervisée. Jamais d'apprentissage en production depuis le nom.
- **Aucun bouton de suppression** dans cet outil.

## Cache et reprise

- Cache JSON `embeddings-<model>.json` : clé = SHA-256 des octets PCM, valeur = embedding + features DSP + modèle/révision/SHA + version taxonomie + policy d'entrée. ~217 Mo pour 106k vecteurs 512-D (small), ~407 Mo en 960-D (large).
- Tête supervisée `head-<model>-<taxonomie>.json` à côté, versionnée ; réentraînée uniquement sur labels humains/calibration, jamais sur le test gelé.
- Reprise par lots : le cache rend l'analyse idempotente ; un processus interrompu repart sans réanalyser.

## Qualification requise avant tout rangement automatique

Objectif ≥98 % de précision par famille auto-rangée = **objectif**, atteint seulement avec preuve sur corpus humain indépendant (voir banc). Tant que la preuve manque : le moteur ne fait que **proposer**, et les cas `abstain` vont en « À vérifier ». Voir `docs/BENCH-TRI-IA-2027-01-01.md` pour les mesures réelles 2027-01-01.
