# Qualification GPU locale — CLAP2 small/medium/large (2027-01-01)

Branche : `feat/audio-ai-qualification-gpu` (worktree indépendant), base PR #13 @ 2b5ac376.
Environnement : venv dédié `.venv` dans le worktree (hors Git), rien de global modifié.

## 1. Machine qualifiée

| Élément | Valeur |
|---|---|
| GPU | NVIDIA GeForce RTX 4060 Ti (WDDM), bus 03:00.0 |
| VRAM | 16 380 Mio (~16 Go), ~15,4 Go libres au repos |
| Pilote NVIDIA | 621.14 (KMD), CUDA UMD 13.5 |
| RAM | 47,9 Go total, 30,4 Go libres, 56 cœurs |
| Python | 3.12.10 (venv dédié) |
| PyTorch | **2.14.1+cu130** (wheel cu130, compatible driver 13.5), torchvision 0.29.1+cu130 |
| CUDA vu par torch | 13.0, `torch.cuda.is_available() = True`, device 0 = RTX 4060 Ti |
| Libs | open_clip_torch 4.3.0, soundfile 0.14.0, numpy 2.6.0, huggingface_hub 2.9.0, safetensors 0.8.0 |

**GPU réellement utilisé** : calcul matriciel 4096² sur `cuda:0` → `memory_allocated` = **136,1 Mio** pendant le calcul (8,1 Mio après `empty_cache`).

Note : le doc pilote épinglait torch 2.16.0 ; la roue Windows PyPI est `+cpu`, et l'index cu130 ne va que jusqu'à 2.14.1+cu130 → 2.14.1+cu130 retenu (compatible driver CUDA 13.5). Écart documenté, pas de régression fonctionnelle (selftest PASS).

## 2. Modèles testés (poids hors Git, cache `C:/Users/azoth/Models/clap2-cache`)

Tous fetchés via `tools/fetch-clap2-model.py` (4 fichiers officiels, révision figée, SHA-256 vérifiés) :

| Modèle | Révision | SHA-256 poids | Taille | Load (cuda:0) | Inférence 5 clips | f/s |
|---|---|---|---|---|---|---|
| clap2-small-audioxl-s1B | c36ea6e8…37d0 | 5cf19eef…eab5c | 415,6 Mo | 4,00 s | 0,299 s | 16,7 |
| clap2-medium-audioxl-s1B | e4cfb5be…2db | 126db589…2225 | 611,1 Mo | 6,19 s | 0,436 s | 11,5 |
| clap2-large-audioxl-s1B | 38a42731…c727 | a4d87ec5…ed09e | 1 360,3 Mo | 10,23 s | 0,327 s | 15,3 |

Licences : code LAION clap2 **MIT**, poids **Apache 2.0** (cartes HF laion/clap2-*). Provenance : huggingface.co/laion, révision + SHA figés dans `tools/clap2_model_spec.py`. Aucun dataset téléchargé.

## 3. Preuves

- `--selftest` : PASS (confinement, groupes, doublons SHA, marges, abstention, matrice).
- Pilote sur fixtures synthétiques (5 clips), `--device cuda:0`, split test : la porte technique refuse silence/DC **avant** le modèle (2 `invalid_pcm`), les 3 signaux non instrumentaux s'abstiennent (marge 0,05) — aucun rangement automatique, zero-shot uniquement.
- Rapports JSON : `docs/audits/2027-01-01/clap2-{small,medium,large}-gpu-proof.json` (device cuda:0, versions, SHA, timings, matrices).

## 4. Limites

- 5 fixtures synthétiques uniquement : aucune précision instrumentale revendiquée (objectif ≥98 % = corpus humain indépendant, voir docs/IA-TRI-AUDIO-LOCAL-2027-01-01.md §protocole).
- VRAM pic non encore mesuré en charge modèle (à mesurer sur gros lots) ; 16 Go laisse large medium/large en fp32 clip par clip.
- Pas de traitement des 106k fichiers sans qualification préalable. Aucun poids ni audio dans Git (cache externe + .gitignore).
