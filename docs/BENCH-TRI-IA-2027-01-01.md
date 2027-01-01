# Banc de qualification — moteur de tri hybride DSP + CLAP2 (2027-01-01)

Branche : `feat/audio-ai-qualification-gpu`. Machine : GAMMA, RTX 4060 Ti 16 Go (voir `docs/QUALIFICATION-GPU-CLAP2-2027-01-01.md`).
Tout est **lecture seule** : corpus = copie autorisée de la bibliothèque, poids hors Git, aucun rangement automatique.

## 1. Corpus de référence (contrôlé)

Construit par `tools/build-qualification-corpus.py` depuis une copie autorisée de `C:\Users\azoth\Music\AZOTHWAVE` (107 125 fichiers, lecture seule) :

- **1 517 entrées**, 16 familles (`kick snare hihat clap cymbal percussion bass 808 lead pad vocal fx loop multi-sound other reject`), split **826 calibration / 691 test**.
- **Anti-fuite** : groupe = dossier + nom de source sans variantes (prises numériques, clés, BPM) ; **0 groupe présent dans les deux splits** (vérifié + imposé par les deux validateurs `eval-tri-reference.mts` / `eval-clap2-local.py`) ; SHA-256 unique par entrée, vérifié à chaque lecture.
- Labels issus de l'organisation d'origine, **croisés avec un contrôle de plausibilité DSP** : 24 conflits flagués « à vérifier » dans `corpus-report.json` (jamais supprimés silencieusement).
- Fixtures synthétiques à vérité connue : silence, DC, NaN, vide, en-tête corrompu, WAV tronqué, 384 kHz (→ `reject`) ; bruit blanc (→ `other`) ; clic 50 ms ; texture 31 s (→ `loop`, teste l'abstention >30 s) ; 30 pads et 30 kits multi-sons synthétiques.
- Le corpus vit hors Git (`C:\Users\azoth\CORPUS-QUALIF-2027-01-01`, 352 Mo). Manifeste : `labels.json` (schemaVersion 1, compatible avec les deux outils de référence existants).

## 2. Moteur hybride (`tools/hybrid_tri.py`)

Décision = **porte DSP** (silence/DC/corrompu/hors plage → `reject` avant tout modèle ; >30 s → abstention) → **features DSP en unités physiques** (durée, transitoires, spectre en Hz, ratios de bandes, dynamique, silence, périodicité/BPM prouvée) → **embedding CLAP2** (zero-shot + **tête supervisée** = régression softmax sur embedding + features DSP normalisées, entraînée sur calibration seule, weight decay 1e-3) → combinaison avec **abstention** (`abstain` = « À vérifier ») si proba < seuil calibré hors test, ou contradiction DSP dure. Structure (one-shot/loop/multi-sound) = DSP + veto zero-shot. **Cache** JSON à clé SHA-256 + révision + SHA modèle + version taxonomie. Le nom de fichier n'intervient jamais. CLI `--dir` = mode proposition lecture seule avec progression JSONL, annulation SIGINT, sortie `suggestions.json` explicable (reasons), fallback `--device cpu`.

## 3. Résultats mesurés (split test gelé, n=691, seuil calibré sur calibration pour viser ≥98 %)

Précision = part de décisions acceptées (non `abstain`) correctes ; couverture = part acceptée ; `unsafe` = fichiers invalides (`reject`) acceptés comme valides.

| modèle | précision acceptée | couverture | abstention | unsafe | structure (préc/cov) | GPU f/s | VRAM pic | 106 181 sons (GPU) | secours CPU |
|---|---|---|---|---|---|---|---|---|---|
| **small** (512-D) | **0,9545** | 0,072 | 0,928 | **0** | 0,859 / 0,988 | **36,9** | **423 Mo** | **~0,8 h** | 12,2 f/s → ~2,4 h |
| medium (640-D) | 0,9545 | 0,072 | 0,928 | 0 | 0,864 / 0,983 | 33,1 | 1 020 Mo | ~0,9 h | 10,6 f/s → ~2,8 h |
| large (960-D) | 0,9348 | 0,075 | 0,925 | 0 | 0,861 / 0,967 | 35,3 | 1 935 Mo | ~0,8 h | 7,7 f/s → ~3,8 h |

Seuils calibrés sur calibration : 0,845 (small/medium), 0,84 (large) ; précision calibration 0,981–0,983 (in-sample). Zero-shot seul : couverture ~0 (marge calibrée) — la tête supervisée porte la décision.

**Comparaison avec la machine de tri actuelle** (`tools/eval-tri-reference.mts`, **même corpus, même split test**, n=691) :

| mode actuel | précision | couverture | unsafe |
|---|---|---|---|
| named (nom) | 0,948 | 1,000 | **1** |
| blind (DSP seul) | 0,456 | 1,000 | **1** |
| guarded (porte illustrative) | 0,893 | 0,162 | 0 |
| catégorie loop/one-shot (blind) | 614/687 = 0,894 | — | — |

Matrice de confusion famille (small, test) : `docs/audits/2027-01-01/hybrid-small-bench.json` → `test.family.matrix`. Les acceptées concernent surtout cymbal/kick/vocal/reject (précision 1,0 sur acceptées) ; clap/hihat/percussion/808/bass restent massivement en abstention.

## 4. Conclusion honnête

- **L'objectif ≥98 % de précision auto-rangée N'EST PAS atteint** sur ce corpus : meilleur résultat **0,9545 à 7,2 % de couverture** (petit modèle). Aucun score de 98 % n'est revendiqué.
- Le moteur hybride bat la machine actuelle **en sécurité** (0 `reject` accepté contre 1 en named/blind) et en explicabilité, avec abstention massive (92,8 %) sur les cas incertains — comportement voulu.
- **Modèle recommandé : CLAP2 small** (même précision que medium, meilleur que large, 4,6× moins de VRAM, plus rapide). La tête supervisée est l'apport décisif (zero-shot seul inutilisable en l'état).
- Limites : labels dérivés de l'organisation des dossiers (vérité faible — protocole prévoit 2 écoutes humaines pour les litiges ; 24 drapeaux DSP + confusions clap/hihat à curater) ; classes fines de percussions (clap/hihat/snare/rimshot, tom) mal séparées par les embeddings seuls ; structure loop/one-shot à 0,86 de précision.

## 5. Reproductibilité

```
.venv/Scripts/python.exe tools/build-qualification-corpus.py --library <copie> --out <corpus> --seed 20270101
.venv/Scripts/python.exe tools/hybrid_tri.py --selftest
npx tsx tools/eval-tri-reference.mts <corpus> labels.json test        # baseline
.venv/Scripts/python.exe tools/run-ia-bench.py --corpus <corpus> --cache-dir <cache> --out-dir docs/audits/2027-01-01 --device cuda:0 --baseline-test ... --baseline-calibration ...
```

Preuves JSON : `docs/audits/2027-01-01/{hybrid-small,hybrid-medium,hybrid-large}-bench.json`, `ia-bench-2027-01-01.json`, `eval-tri-reference-baseline-{test,calibration}.json`.

Intégration UI proposée (contrat, sans remplacer la production) : `docs/CONTRAT-INTEGRATION-TRI-IA-2027-01-01.md`.
