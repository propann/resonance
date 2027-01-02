# Banc de qualification — moteur de tri hybride DSP + CLAP2 (2027-01-01)

Branche : `feat/audio-ai-qualification-gpu`. Machine : GAMMA, RTX 4060 Ti 16 Go (voir `docs/QUALIFICATION-GPU-CLAP2-2027-01-01.md`).
Tout est **lecture seule** : corpus = copie autorisée de la bibliothèque, poids hors Git, aucun rangement automatique.

## 0. Nouvelle référence : la vérité vient du fabricant (1er janvier 2027)

Les mesures des sections suivantes prenaient le **dossier** pour vérité. Or les dossiers viennent de l'ancien tri : sur 32 135 sons dont le fabricant nomme une seule famille, 5 399 (17 %) sont dans un autre dossier. Ces anciens chiffres mesuraient donc en partie le tri contre lui-même.

Nouvel examen (`tools/train-tri.py`) : 5 667 sons, 286 groupes de collections, 865 quasi-doublons retirés, cinq parts. Chaque son est jugé par un modèle qui n'a jamais entendu sa collection.

| | Ancienne tête (v2) | Nouvelle tête (v4) |
|---|---|---|
| Réponses justes, sans filtre | 49,7 % | 75,1 % |
| Sons pour lesquels elle ose répondre | 20 % | 53 % |
| Justes parmi ceux-là | 72,9 % | 89,2 % |

La colonne v2 a été mesurée sur un premier tirage très proche (6 156 sons, mêmes règles) : l'écart est net, mais les deux colonnes ne portent pas sur les mêmes sons au fichier près.

- **Charleston : abstention totale.** Aucun seuil ne tient 90 % ; l'IA les confond avec cymbales, shakers et percussions.
- **Percussion : peu de réponses** (94 sur 632), la famille est trop variée.
- **L'objectif de 98 % n'est pas atteint.** L'IA propose, elle ne range jamais seule.
- Les seuils visent 90 % de justesse ; la mesure ne vaut que pour des sons qui ressemblent à ces collections.

Second avis sur 784 sons mal rangés, toujours par un modèle qui n'a pas entendu la collection : d'accord avec le fabricant 66 %, avec le dossier actuel 13 %, autre réponse 21 %. Exception : les shakers, qu'elle entend comme des charlestons (25 sur 30). Les ranger en percussions est un choix de la convention, pas une mesure.

Tête : `head-small-resonance-types-v4-fabricant.json`, dans le cache des modèles, hors Git. L'ancienne est conservée.

### Suite : toute la bibliothèque écoutée (tête v5)

L'IA a écouté 78 932 sons seuls. Apprentissage sur 15 461 sons nommés ou dont l'original a été retrouvé, toujours jugés par un modèle qui n'a pas entendu leur collection.

| Certitude demandée | Sons concernés | Justes |
|---|---|---|
| 50 % | 76 % | 84,0 % |
| 70 % | 49 % | 90,5 % |
| 80 % | 33 % | 93,3 % |

**Sur des noms muets, c'est plus dur.** Parmi les sons muets dont l'original a été retrouvé, l'ancien dossier était juste dans 36 % des cas. Quand l'IA (70 % ou plus, ancien dossier sous 3 %, hors charleston) le contredit : 88 cas, IA juste 83 %, ancien dossier juste 4,5 %. Ce petit échantillon a servi à choisir la règle : le vrai taux peut être un peu plus bas.

Corrections faites dans la vraie bibliothèque, contenu vérifié identique, journaux d'annulation dans `_MANIFEST/rangement-*.ndjson` :

| Raison | Sons |
|---|---|
| Mot du fabricant | 5 327 |
| Bruitages retrouvés par comparaison avec l'original | 1 751 |
| Origine retrouvée, IA contre l'ancien dossier, fausses boucles | 3 914 |

Restent en doute : environ 7 200 sons muets et 23 900 tranches (« Slice ») pour lesquelles aucune vérité n'existe. Elles n'ont pas été touchées.

## 1. Corpus de référence (contrôlé, v2 après correctif N90/N91)

Construit par `tools/build-qualification-corpus.py` depuis une copie autorisée de `C:\Users\azoth\Music\AZOTHWAVE` (107 125 fichiers, lecture seule) :

- **1 517 entrées**, 16 familles (`kick snare hihat clap cymbal percussion bass 808 lead pad vocal fx loop multi-sound other reject`), **trois partitions indépendantes : train 759 / calibration 379 / test 379** (champ `partition` ; `split` reste calibration|test pour compatibilité avec les validateurs existants).
- **Anti-fuite renforcée (N90/N91)** : copies à noms uniques déterministes `<sha256[:16]>_<stem>.wav` en création exclusive ; **dédup PCM canonique** (SHA-256 du mono float32 décodé) + union-find nom/PMC : 0 PCM identique entre deux splits, 0 groupe entre deux splits ; validation finale (chemins uniques, SHA relus) avant publication. Harnais `tools/audit-corpus-collisions.py` : 0 défaut.
- Labels issus de l'organisation d'origine, **croisés avec un contrôle de plausibilité DSP** : 24 conflits flagués « à vérifier » dans `corpus-report.json` (jamais supprimés silencieusement).
- Fixtures synthétiques à vérité connue : silence, DC, NaN, vide, en-tête corrompu, WAV tronqué, 384 kHz (→ `reject`) ; bruit blanc (→ `other`) ; clic 50 ms ; texture 31 s (→ `loop`, teste l'abstention >30 s) ; 30 pads et 30 kits multi-sons synthétiques.
- Le corpus vit hors Git (`C:\Users\azoth\CORPUS-QUALIF-2027-01-01`, 343 Mo). Manifeste : `labels.json`.

## 2. Moteur hybride (`tools/hybrid_tri.py`)

Décision = **porte DSP** (silence/DC/corrompu/hors plage → `reject` avant tout modèle ; >30 s → abstention) → **features DSP en unités physiques** (durée, transitoires, spectre en Hz, ratios de bandes, dynamique, silence, périodicité/BPM prouvée) → **embedding CLAP2** (zero-shot + **tête supervisée** = régression softmax sur embedding + features DSP normalisées, entraînée sur calibration seule, weight decay 1e-3) → combinaison avec **abstention** (`abstain` = « À vérifier ») si proba < seuil calibré hors test, ou contradiction DSP dure. Structure (one-shot/loop/multi-sound) = DSP + veto zero-shot. **Cache** JSON à clé SHA-256 + révision + SHA modèle + version taxonomie. Le nom de fichier n'intervient jamais. CLI `--dir` = mode proposition lecture seule avec progression JSONL, annulation SIGINT, sortie `suggestions.json` explicable (reasons), fallback `--device cpu`.

## 3. Résultats mesurés v2 (split test gelé, n=379, **seuils par famille** calibrés sur la partition calibration seule)

« propositions » = décisions famille acceptées **hors rejets** (un reject est un verdict de porte, pas une proposition). `unsafe` = fichiers invalides acceptés comme valides. `mismatches` = décisions différentes entre le run GPU et le run CPU chargé de la même tête + même cache.

| modèle | précision propositions | couverture | abstention | unsafe | mismatches CPU/GPU | structure (préc/cov) | GPU f/s (froid→chaud) | VRAM pic | 106 181 sons | CPU f/s |
|---|---|---|---|---|---|---|---|---|---|---|
| **small** (512-D) | 0,750 | 0,287 | 0,713 | **0** | **0** | 0,930 / 0,989 | 14,7 → 33,9 | 876 Mo | ~2,4 h | 10,5 |
| medium (640-D) | 0,781 | 0,287 | 0,713 | 0 | **0** | 0,935 / 0,984 | 11,3 → 29,8 | 1 606 Mo | ~2,1 h | 13,9 |
| **large** (960-D) | **0,793** | 0,275 | 0,725 | 0 | **0** | 0,927 / 0,979 | 12,8 → 37,1 | 3 241 Mo | ~2,3 h | 7,9 |

Seuils par famille (small) : cymbal 0,905, pad 0,815, kick 0,79, 808 0,67, bass 0,655, vocal 0,605, hihat 0,515 — et **0,50 (plancher) pour clap/snare/percussion/lead/fx/other** : le cible 0,98 est inatteignable sur calibration pour ces classes (mode max-f1 retenu), donc elles sont acceptées à basse confiance → erreurs. Par famille (test, small) : kick 1,0 / cymbal 1,0 / reject 1,0 sur acceptés ; fx 0,86, pad 0,83, snare 0,77, hihat 0,75, clap 0,67, bass 0,63, lead 0,60, other 0,38, vocal 0,80, percussion 0,0. Matrices : `docs/audits/2027-01-01/hybrid-*-bench.json`.

Run v1 (seuil global, corpus v1 691 test) : small/medium 0,9545 à couverture 0,072 — conservé en historique dans l historique des commits précédents ; le v2 privilégie la couverture avec seuils par famille.

**Comparaison avec la machine de tri actuelle** (`tools/eval-tri-reference.mts`, **même corpus v2, même split test**, n=379) :

| mode actuel | précision | couverture | unsafe |
|---|---|---|---|
| named (nom) | 0,884 | 1,000 | 0 |
| blind (DSP seul) | 0,441 | 1,000 | 0 |
| guarded (porte illustrative) | 0,778 | 0,214 | 0 |
| catégorie loop/one-shot (blind) | 339/377 = 0,898 | — | — |

## 3b. Run v3 (corpus v3 après correction union-find des groupes, test gelé n=433)

Propositions famille (hors rejets) : small 0,412 / medium 0,439 / large 0,434 de précision, couverture 0,246–0,287, **unsafe 0**, **0 mismatch de décisions CPU/GPU** sur les 3 modèles. Baseline même corpus v3 : named 0,924, blind 0,406, guarded 0,771 (cov 0,081). Le regroupement corrigé rend le test plus honnête (moins de variantes fuitées), d'où la baisse vs v2. Preuves : docs/audits/2027-01-01/ia-bench-2027-01-01.json (écrasé par le run v3).

## 4. Conclusion honnête

- **L'objectif ≥98 % de précision auto-rangée N'EST PAS atteint** (v2 : 0,75–0,79 à ~28 % de couverture ; v1 seuil global : 0,9545 à 7,2 %). Aucun score de 98 % n'est revendiqué.
- **Sécurité** : 0 `reject` accepté (unsafe=0) sur les deux versions, et **décisions identiques CPU/GPU** (0 mismatch sur 379 décisions × 3 modèles) avec la même tête épinglée.
- Le moteur hybride bat la machine actuelle en blind (0,44) et reste compétitif en guarded, avec explicabilité (reasons) et abstention propre.
- **Modèle recommandé : CLAP2 small** (meilleur compromis ; large n'apporte pas de gain famille malgré 3,7× la VRAM). La tête supervisée + seuils par famille est l'apport décisif.
- Limites : labels dérivés de l'organisation des dossiers (vérité faible — 2 écoutes humaines prévues au protocole ; 24 drapeaux DSP + confusions clap/hihat/percussion à curater) ; classes fines de percussions et `other`/`lead` mal séparées même sur calibration (seuils au plancher 0,50). Structure loop/one-shot : ~0,93.

## 5. Reproductibilité

```
.venv/Scripts/python.exe tools/build-qualification-corpus.py --library <copie> --out <corpus> --seed 20270101
.venv/Scripts/python.exe tools/hybrid_tri.py --selftest
npx tsx tools/eval-tri-reference.mts <corpus> labels.json test        # baseline
.venv/Scripts/python.exe tools/run-ia-bench.py --corpus <corpus> --cache-dir <cache> --out-dir docs/audits/2027-01-01 --device cuda:0 --baseline-test ... --baseline-calibration ...
```

Preuves JSON : `docs/audits/2027-01-01/{hybrid-small,hybrid-medium,hybrid-large}-bench.json`, `ia-bench-2027-01-01.json`, `eval-tri-reference-baseline-{test,calibration}.json`.

Intégration UI proposée (contrat, sans remplacer la production) : `docs/CONTRAT-INTEGRATION-TRI-IA-2027-01-01.md`.

### Découpes de boucles (tête v6, 02/01/2027)

3 000 frappes dont la boucle d'origine nomme une seule famille, jugées par un modèle qui n'a pas entendu leur boucle.

| | Tête v5 | Tête v6 |
|---|---|---|
| Découpes, justes | 61,9 % | 73,1 % |
| Sons ordinaires, justes | 75,0 % | 74,4 % |

- **Découpes : tête `head-small-resonance-types-v6-decoupes.json`. Sons ordinaires : tête v5.**
- IA et mesure d'accord : 90 % de justes pour kick (927) et charleston (474), 92 % pour percussion (52).
- Caisse claire et clap : 16 réponses, 15 dans des boucles « BD Rock Beat » qui contiennent sans doute de vraies caisses claires. Aucun chiffre fiable.
- Une boucle nommée « Kick » peut contenir autre chose : ces chiffres sont des repères, pas une écoute humaine.

### Réseau v7 : sons seuls et boucles (02/01/2027)

`tools/reseau_tri.py` remplace les têtes v5 et v6 : `reseau-small-resonance-types-v7.npz`, appris sur `appris-v7.npz`. Examen sur des collections jamais entendues.

| Sons seuls | Tête v5 | Réseau v7 |
|---|---|---|
| Justes, sans choisir | 75 % | 77 à 78 % |
| Part rangeable à 90 % de justes | 50 % | 63 % |
| Même chose, nom muet | 11 % | 38 % |

Boucles : 9 746 boucles nommées, 1 375 groupes, 85 % de justes sans choisir.

| Boucles, certitude ≥ 90 % | Réponses | Justes |
|---|---|---|
| Batterie | 1 507 | 98 % |
| Mélodie | 1 466 | 98 % |
| Effet | 604 | 97 % |
| Voix | 302 | 93 % |
| Nappe | 170 | 82 % |

Rangement fait dans la vraie bibliothèque, réversible : 3 982 sons seuls, puis 5 664 boucles et rythmes entiers. Les nappes ne bougent que si le nom est d'accord.

- **Limite :** la vérité vient des noms. Une boucle sans nom est souvent un morceau complet, avec une basse : « batterie » y veut dire « surtout rythmique ».
- Clap, charleston et cymbale sans nom : jamais rangés par l'IA seule.
- Environ 19 500 sons restent dans « À vérifier », surtout des découpes.
- Le script d'examen des boucles et leur réseau ne sont pas dans le dépôt : ce tri a été fait une fois.
- **Écoute humaine :** 20 boucles sans nom, tirées au hasard parmi les 3 655 que l'IA dit « batterie » à 80-90 %. Résultat : 18 batterie, 2 batterie avec basse ou mélodie, 0 erreur. 3 640 boucles déplacées (15 servent à un kit). Sur 20 écoutes, jusqu'à 14 % d'erreurs restent possibles.
- **Écoute humaine des découpes douteuses :** 40 sons de « À vérifier », 12 justes seulement (kick 3/12, charley 3/10, caisse claire 5/10, clap 1/8). Rien n'a été déplacé. Souvent, deux sons tombent ensemble (9 sur 40) : aucune famille seule n'est juste.
- **Conséquence :** les 90 % et plus annoncés pour les découpes viennent de boucles à un seul instrument (« Kick », « Hihat »). Ils ne valent pas pour une boucle de batterie complète. Ne plus sortir de découpe de « À vérifier » sur ces chiffres ; celles déjà rangées sont à contrôler à l'oreille.
- **Contrôle des découpes déjà rangées :** 29 écoutées, 8 justes (kick 3/14, charley 3/8, percussion 2/7). 11 587 découpes remises dans « À vérifier ». Restent environ 1 000 découpes Future house, rangées par la même méthode, et 39 citées par des versions de kits.
