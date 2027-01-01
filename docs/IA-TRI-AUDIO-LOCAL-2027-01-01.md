# Reconnaissance audio IA locale — pilote CLAP2

01/01/2027. Objectif Resonance : ranger les sons à partir de leur signal, pas du nom de fichier, tout en conservant le stock original. L'utilisateur dispose de GPU de 8 et 16 Go avec un environnement d'inférence local ; les machines/GPU n'ont pas été accessibles dans ce passage. Le pilote **fonctionne réellement sur CPU cloud, hors ligne après acquisition**. Pas de génération musicale, pas de service IA payant, pas de téléchargement de dataset ni de morceau/son tiers. Les fixtures sont des signaux de mesure artificiels.

## Choix de modèle

| Candidat | Méthode et taille | Décision |
|---|---|---|
| LAION CLAP2 Small | 103,9 M paramètres, 512-D ; fichier OpenCLIP safetensors 415 615 468 octets | **Choix initial** : fonctionne sur CPU mesuré, GPU 8 Go à benchmarker |
| LAION CLAP2 Medium | 152,8 M, 640-D, poids 611 094 332 octets | Comparer sur mêmes données gelées |
| LAION CLAP2 Large | 340,1 M, 960-D, poids 1 360 323 428 octets | Challenger sur carte 16 Go ; pas de supériorité supposée sur les one-shots |
| PANNs / YAMNet | Modèles événements sonores généralistes, embeddings | Baseline alternative, pas de taxonomie drum spécialisée complète |
| BEATs / MERT 95M ou 330M | Préentraînement audio / musical, encodeurs + tête à entraîner | Option si CLAP2 et descripteurs DSP ne distinguent pas assez les classes |
| yojul/wav2vec2-base-one-shot-hip-hop-drums-clf | 94,6 M, 7 catégories percussion électronique, 16 kHz, accuracy auteur 92,43 % sur son jeu | Challenger très ciblé, vérifier licence modèle et données, hors distribution sur voix/loops/FX ; pas choisi ni téléchargé |

CLAP2 est un encodeur audio-texte contrastif, non un LLM conversationnel et non un modèle de génération (la notion d'abliteration n'est pas pertinente pour ce classifieur). Il accepte durée variable, mais l'entraînement/evaluation documentés plafonnent à environ 30 s. Front-end mono 32 kHz, 128 bandes log-mel, requêtes textuelles anglaises. Une majorité de données de parole et musique, risque de confusion sur transitoires très brefs et sons rares. Scores agrégés auteurs sur MAEB-30 (51,8 / 52,3 / 53,6) ne sont pas un taux de reconnaissance de notre bibliothèque. Licences annoncées : code LAION clap2 MIT, poids Apache 2.0 ; les données conservent leurs licences propres. Ne pas récupérer ces données. Examiner les licences des fichiers autorisés avant toute formation supervisée.

Sources primaires :
- https://github.com/LAION-AI/clap2 (licence, code), https://arxiv.org/abs/2611.11592 (article)
- https://huggingface.co/laion/clap2-small-audioxl-s1B ; https://huggingface.co/laion/clap2-medium-audioxl-s1B ; https://huggingface.co/laion/clap2-large-audioxl-s1B (cartes des modèles)
- https://github.com/mlfoundations/open_clip (runtime)
- https://github.com/qiuqiangkong/audioset_tagging_cnn ; https://www.tensorflow.org/hub/tutorials/yamnet ; https://github.com/microsoft/unilm/tree/master/beats ; https://github.com/yizhilll/MERT ; https://huggingface.co/yojul/wav2vec2-base-one-shot-hip-hop-drums-clf.
Les SHA exacts des trois modèles et des poids sont figés dans tools/clap2_model_spec.py à partir des métadonnées publiques de Hugging Face vérifiées le 01/01/2027. Small a été acquis et vérifié effectivement; Medium/Large, métadonnées vérifiées mais pas téléchargés.

## Preuves réelles (CPU hors ligne)

- Modèle small révision c36ea6e8f98edc0e2ae847c6cf534f72655337d0. SHA-256 poids 5cf19eefa2d65686851b5f0ae81d22b5918ff6eb9479fa35f762669cca1eab5c ; config et tokenizer également vérifiés. Poids safetensors, pas de trust_remote_code, HF_HUB_OFFLINE et TRANSFORMERS_OFFLINE, modèle local-dir.
- OpenCLIP 4.3.0, PyTorch 2.16.0+cpu, torchvision 0.29.2+cpu, soundfile 0.14.0, 4 threads. 103896961 paramètres, embeddings 512-D normalisés et finis. Pic RSS 1242,84 Mio (~1,21 Gio). Chargement modèle 1,06 s (hors imports 2,458 s), encodeur texte 0,381 s. Trois clips-test artificiels de 2 s : encodeur audio 61–108 ms par clip ; prétraitement premier warmup 216 ms puis 1–2 ms. Le résultat fichier/octets/tenseur est identique (max diff 0) lors d'un test séparé.
- Deuxième preuve : **le vrai CLI livré** a lu un corpus fictif de cinq fichiers avec SHA vérifiés. Top1 brut : impulsion → clap, bruit → other, sinus 1000 Hz → bass. La porte illustrative de marge 0,05 s'abstient sur les trois signaux non instrumentaux, refuse les deux cas silence et DC seul AVANT le modèle. Aucun son n'est autorisé au rangement. Cela prouve la nécessité de la porte, pas une précision sur de vrais kicks. Temps lecture/prétraitement/inférence du lot ~0,17 s (5 entrées dont 2 rejetées techniquement ; ne pas extrapoler à 106k fichiers).
- Autotest du CLI (sans poids) : groupe commun, doublon SHA, confinement, lien, marge, métriques. Acquisition et vérification des quatre fichiers officiels séparées de l'évaluation. Aucun fichier audio stocké dans Git ; rapports JSON de fixtures non musicales seulement.

Rapports : docs/audits/2027-01-01/clap2-small-cpu-proof.json et clap2-small-pilot.json.

## Architecture de production proposée

1. Lire uniquement une copie autorisée et identifier chaque source par SHA-256 ; validation codec, AC, silence, DC, clipping, canaux et durée. Le master natif reste intact.
2. Descripteurs DSP calculés en unités correctes (FFT, attaques, décroissance, basses/aigus, tonalité/BPM uniquement lorsqu'étayés) + embeddings CLAP2. Prévoir la classification spécialisée supervisée à partir de labels humains et d'embeddings, pas une cascade de règles de nom. Modèle groupe/structure séparés. Le nom/pack n'entre jamais dans le modèle aveugle ; index de comparaison ensuite.
3. Qualification en lecture seule : même référentiel labels.json que eval-tri-reference.mts ; calibrer sur corpus indépendant et geler split test. Le pilote actuellement zero-shot émet un score cosine et une distance top1/top2, **pas une probabilité ni un seuil autorisant un mouvement**. Le modèle a une propension à forcer un label : utiliser abstention, vraie famille et rôle déclaré distincts. Pour les hats ouvert/fermé, 808/kick, clap/snare, tom/perc : évaluer expressément. Longs clips >30 s : abstention du pilote; future segmentation bornée, pas de troncature silencieuse. Les clips <1 s sont complétés par du silence à l'entrée IA uniquement, jamais étirés ou réécrits; analyser la sensibilité à ce prétraitement dans le benchmark.
4. Production finale : cache d'embeddings local à clé SHA PCM + modèle + révision + preprocess + version taxonomie ; environ 217 Mo pour 106k vecteurs 512-D fp32, hors index; environ 407 Mo pour 960-D. Reprendre par lots, vérifier checksum et journal, arrêter/reprendre, aucune analyse globale bloquant l'UI. Un service/worker local facultatif, en attente hors usage. Pas d'envoi de sons, chemins ou embeddings à un cloud. Intégrer le même moteur de décision pour UI et CLI, pas une deuxième machine de tri. Les embeddings serviront aussi à trouver les sons similaires et proposer une carte 3D perceptuelle (distincte des axes acoustiques mesurés).
5. Étape suivante : classe supervisée (logistic regression / gradient boosting sur embeddings + DSP), jeu d'entraînement séparé des groupes calibration et test. Secrets et labels privés restent sur disque. Ne jamais apprendre en production depuis le nom de fichier ou ajuster sur test gelé. Une correction humaine enrichit les labels pour nouvelle version contrôlée. Établir conformité/qualité, dérive et biais par famille. D'abord suggestion humaine; autoriser le rangement seulement par porte versionnée et revue. Aucun --apply dans le pilote.

## Procédure pour les GPU 8 et 16 Go

L'environnement de l'utilisateur doit être examiné par l'agent sur la machine, pas réinstallé aveuglément. Vérifier nvidia-smi, GPU et VRAM libres, driver, Python, torch.cuda.is_available(), versions de Torch/Torchvision compatibles, aucun autre modèle ne monopolise la VRAM. Utiliser un venv dédié ou celui validé déjà présent. Installer uniquement dépendances manquantes, jamais du code global. Le test CPU a utilisé OpenCLIP 4.3.0 (documenté >=4.2.1), soundfile 0.14.0, numpy et tiktoken, poids safetensors; chez l'utilisateur conserver Torch CUDA compatible. Python -m pip freeze dans rapport local.

Commandes depuis la branche pilote (exemples shell, chemins locaux à adapter) :

    python tools/eval-clap2-local.py --doctor
    python tools/eval-clap2-local.py --selftest
    python tools/fetch-clap2-model.py --model small --cache-dir <cache-modele>
    python tools/make-clap2-pilot-fixtures.py
    python tools/eval-clap2-local.py --root <dossier-fixtures-imprime> --split test --model small --model-dir <snapshot-imprime> --device cuda:0

Le fetch télécharge seulement 4 fichiers officiels à revision figée : .safetensors, config, tokenizer json et tiktoken. La vérification contrôle poids par taille/SHA, config par blob Git et tokenizers par SHA. L'évaluation ne télécharge rien. Pour un modèle déjà téléchargé, utiliser fetch avec --verify-only <snapshot>; révision doit être le nom dossier de snapshot ou fichier REVISION exact dans copie isolée. Aucun service Hugging Face Jobs : tous les calculs en local.

Carte 8 Go : commencer small fp32 un clip à la fois, puis benchmark medium si mémoire disponible. Carte 16 Go : benchmark small, medium, large sur les **mêmes** labels gelés, mêmes règles de prétraitement. Numéros GPU à vérifier, pas imposer de machine spécifique. Poids théoriques bien sous 8 Gio, mais activations, CUDA et lots augmentent l'usage; le pilote mesure mémoire allouée/réservée, vitesse et temps chargement. Mesurer FPS, lats p50/p95, temps IO, RAM et VRAM libres ; à la première OOM réduire le lot/longueur, pas écraser une session IA en cours. Optimiser ensuite via lots regroupés par durée avec masques de padding (API officielle) et comparaison fp32/bf16/fp16 si supportée, jamais modifier résolution ou modèle pendant un run sans identifiant distinct. Ne pas lancer le traitement des 106k fichiers sans qualification et espace cache.

## Protocole pour la vraie bibliothèque

1. Propre corpus de référence en lecture seule, shortlist 100–200 exemplaires par famille si autorisés, 2 écoutes pour litiges, labels indépendants, groupes par pack/session; SHA et doublons PCM/variantes audio disjoints entre splits. Inclure négatifs hors distribution et vrais loops/vocaux/FX. Aucun audio tiers téléchargé.
2. Exécuter baseline DSP en mode aveugle, CLAP2-small puis medium/large si utile, même liste. Scripts de comparaison utilisent labels et IDs, pas les noms comme prédiction. Le pilote distingue famille et structure et produit matrices, précision parmi décisions, rappel, couverture et erreurs sur rejects. Résultats de l'exemple fictif ne permettent aucune estimation de précision instrumentale.
3. Calibrer hors test seuils par classe/marge et score, quantifier le rappel et le taux d'abstention. Objectif indicatif >=98 % de précision auto-rangée par famille avec effectifs/intervalles de confiance; 100 % des mutations contrôlées sur pilote humain. Si la certitude baisse, laisser « À vérifier ». Pas de force de classement.
4. Intégration par Vibe 1 une fois les P0 de conservation levés, avec même taxonomie et registre. UI : un bouton « Analyser / proposer le rangement », état précis (en attente, calcul, indécis, suggestion), écoute rapide et validation, suppression inexistante. L'outil de qualification Vibe 2 reste indépendant du modèle. Envoi à Dot des rapports agrégés, version et SHA seulement.

## État de livraison

Pilote CPU réellement exécuté et documenté, modèles autres que Small non téléchargés, pas de GPU réel ni d'entraînement supervisé ni de taux réel mesuré. Aucun changement de la machine de tri ou des fichiers utilisateurs. Le benchmark et l'acquisition sont des outils optionnels, non installés au démarrage de Resonance.
