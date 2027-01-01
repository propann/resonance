# Resonance — qualification de reconnaissance acoustique AZ

## Objectif

Un sample doit être reconnu selon son contenu, non parce que le fournisseur a écrit « Kick » dans son nom. Règle : on ne promet pas zéro erreur d'un classifieur; on vise zéro déplacement erroné sur les échantillons de recette et on refuse automatiquement les décisions douteuses. Pas de modification de la bibliothèque maître pendant les recherches.

## Preuves qui imposent ce changement

Audit 04 : N43 (même PCM déclaré kick ou vocal avec confiance 0.97), N36 (même signal 8 kHz classé différemment selon taux), N35 (silence classé kick/C majeur), N34 (faux loop par sous-chaîne), N45 (trieur et vérificateur en désaccord), N46 (DC seul déclaré kick). Les règles de nom sont utiles pour présélectionner, mais ne sont pas une preuve acoustique. La confiance renvoyée par les heuristiques actuelles est une constante de règle, pas une probabilité calibrée.

## 1. Taxonomie sur axes séparés

- Famille : kick, snare/rim, clap, hat fermé, hat ouvert, cymbale/ride/crash, percussions/tom/shaker, sub/808, basse, lead, stab/keys, pad/drone, voix, FX, multi-hit; autres/à vérifier. Raffiner les sous-types sans multiplier les dossiers maîtres.
- Structure indépendante : one-shot, boucle (tempo et métrique seulement si prouvés), multi-hit ou inconnu. Même famille avec différentes structures.
- Validité : décodable, silence, DC seul, signal tronqué/clip, ambiguité, hors corpus. Refus technique sans classification fictive. Gauche/droite/mono et antiphase testés séparément; conservation multicanal native.
- Métadonnées : taille, rate, profondeur, durée, attaque, enveloppe, spectral centroid en Hz, bandes d'énergie, ZCR normalisé temporellement, bruit/harmonicité; note et BPM avec score et origine mesurée/déclarée/indéterminée. Pas de confusion avec genre subjectif, note de fichier ou score calculé par nom.

## 2. Pipeline recommandé

1. Identité SHA + copie master, validité PCM/codec et AC, durée, clipping; aucune mutation avant le reçu de cette étape.
2. Features calibrées en fréquence/temps, multicanal; log-mel à taux connu, FFT et transitoires sur signal de mesure, analyse gain-invariante pour la catégorie. Comparer les résultats à taux d'échantillonnage différents sans exploiter le nom.
3. Classifieur de base spécialisé sur les drums, modèle hiérarchique : valide/structure → famille → sous-famille. Un petit classifieur supervisé sur features et embeddings est préférable à une cascade de seuils opaques. Ne pas confondre « fréquence grave » et kick, « bruit aigu » et hat. Distinguer transitoires, modulation de pitch, decay et texture.
4. Nom/pack/manifest = indices séparés. Faire la prédiction acoustique **en aveugle**, puis comparer : accord fort et qualité connue → proposition de rangement; désaccord, frontière, famille nouvelle, modèle hors distribution → `À vérifier`. Aucun déplacement pour forcer une catégorie. Le choix humain enrichit les annotations, pas le modèle en production à la volée.
5. Conservation : dérivé lié par ID+SHA au master; décision, version modèle, mesures et confiance calibrée notées; la proposition est un plan réversible validé avant application.

## 3. Pistes modèles à comparer, sans installation ni téléchargement de données

- **Baseline DSP local** : rapide, interprétable; les seuils actuels montrent des limites flagrantes. Revoir la mesure en Hz, multicanal, onset/forme d'enveloppe; entraîner ensuite un classifieur léger sur annotations approuvées, par exemple gradient boosting. Ne pas faire d'analyse « acoustique » à partir de noms.
- **YAMNet** : référentiel [TensorFlow Hub](https://www.tensorflow.org/hub/tutorials/yamnet), [présentation officielle](https://blog.tensorflow.org/2021/03/transfer-learning-for-audio-data-with-yamnet.html). Modèle préentraîné d'événements sonores, 521 classes, embeddings sur mono 16 kHz. Fenêtre ~0,96s selon documentation; un hat court ou énergie au-dessus de 8k nécessite des mesures complémentaires. Tester transfert supervisé, pas adopter directement ses étiquettes générales.
- **CLAP** : [dépôt LAION](https://github.com/LAION-AI/CLAP) et [dépôt Microsoft](https://github.com/microsoft/CLAP). Embeddings audio/texte et comparaison zero-shot utiles pour pré-trier les sons et rechercher des voisins. Ce n'est pas une probabilité de famille calibrée ni une garantie de précision fine kick/808/hat. Comparer versions effectivement disponibles, vitesse CPU/GPU, licences des poids, contraintes de fenêtre/format et performance sur corpus interne avant choix. Ne pas télécharger les datasets audio d'entraînement ni des sons tiers.

Recommandation : commencer avec le benchmark aveugle et un petit modèle supervisé + descripteurs DSP sur **copies des propres samples autorisés**. CLAP/YAMNet seulement si le gain mesuré sur test gelé compense la complexité. Garder hors ligne. Aucun poids téléchargé, aucune classification modèle tiers exécutée dans ce passage. Sources officielles consultées le 01/01/2027.

## 4. Corpus de qualification : créer une vérité indépendante

- Sur une copie de la collection, sélectionner au départ 100–200 **vrais exemples autorisés** par famille principale si disponibles, incluant des styles et fabricants variés, des sons atypiques et les confusions connues. Ajouter des négatifs/ambigus (silence, DC, fichiers invalides, bruit, tonalité pure, FX non identifiable), sans prétendre que des signaux de synthèse simples sont de vrais kits.
- Deux écoutes indépendantes des familles litigieuses; masque des noms et des dossiers dans l'interface d'étiquette. Un accord est un label de référence; le désaccord reste à vérifier et ne compte pas comme vérité imposée.
- Groupe par source/pack/session, empreinte fichier et idéalement empreinte audio pour éliminer les rendus quasi identiques; ne jamais mettre les variantes du même pack dans calibration et test. Un split d'entraînement séparé sera nécessaire pour entraîner un modèle. Geler les labels de test, ne pas optimiser sur eux.
- Les labels doivent venir des écoutes et de la provenance vérifiée, pas du classement existant. Ne pas publier sons, noms privés ou fichiers d'étiquettes réels sur Git.

### Métriques et portes de sortie (objectifs, pas résultats actuels)

- Matrice de confusion par famille, précision (parmi ce qui a été classé), rappel, taux de couverture/abstention, faux positifs de validité, erreurs de structure; pas uniquement une moyenne globale masquant les confusions rares. Evaluer sur corpus gelé, puis sur nouvelle vague de packs/genres absents de la calibration.
- Pour déplacer automatiquement : seuils par famille calibrés sur jeu indépendant, marge claire entre top1 et top2, contrôle qualité/identité, cible indicative **≥98% de précision par famille auto-rangée** avec intervalles de confiance et **zéro erreur de déplacement dans le pilote validé humainement**. Si test trop petit, confiance pas estimable, encore moins « 100% ». À titre d'ordre de grandeur, 0 erreur sur 150 décisions indépendantes ne prouve pas zéro erreur dans le monde (borne approximative 95% de 2% d'erreur). Réduire couverture si nécessaire plutôt qu'augmenter erreurs.
- Mémoriser l'abstention : afficher taux de rangements sûrs vs en attente, pas de « succès » sur à vérifier; objectif de couverture après montée en qualité à fixer après mesure. Aucun score 0,97 interprété comme 97% sans calibration.

## 5. Benchmark local livré (lecture seule)

`tools/eval-tri-reference.mts` évalue le **classifieur de base existant**, pas le pipeline intégral et pas un nouveau modèle. Il compare le mode nom visible, le mode nom masqué, et une porte illustrative nom/aveugle concordants + catégorie concordante + score brut >=0.9 + AC présente (non calibrée, jamais autorisation d'appliquer). L'outil vérifie SHA-256, IDs et groupes uniques entre calibration/test, chemins confinés sans liens, taille limitée, labels explicites. Le rapport agrégé par classes comporte matrice, précision/rappel, couverture et IDs d'écarts; pas de chemins audio ou musique embarquée, pas d'écriture. Les exemples ci-dessous n'autorisent aucun déplacement.

Format labels locaux, exemples fictifs (remplacer le SHA et les labels uniquement par mesures et écoutes réelles) :

```json
{"schemaVersion":1,"entries":[{"id":"K0001","file":"corpus/exemple.wav","sha256":"<64 chiffres hexadécimaux minuscules>","group":"pack_01","split":"test","type":"kick","category":"one-shot"}]}
```

```sh
node --import tsx tools/eval-tri-reference.mts --selftest
node --import tsx tools/eval-tri-reference.mts <copie-locale-autorisée> labels.json calibration
node --import tsx tools/eval-tri-reference.mts <copie-locale-autorisée> labels.json test
```

Autotest Linux cloud : matrice calculée, fuite par groupe, doublon exact, échappement, lien et SHA modifié refusés. Quatre témoins de test artificiels : deux sons de mesure non instrumentaux, un silence et DC seul. Le mode brut accepte le DC, porte expérimentale le refuse; **même la porte expérimentale classe encore un témoin non instrumental** (preuve que l'accord de deux heuristiques n'est pas suffisant). [Résultat](audits/2027-01-01/eval-reference-selftest.json). Ces chiffres démontrent le fonctionnement du banc, pas un taux de reconnaissance réel du stock. Aucun modèle n'est sélectionné sur ces témoins.

Prochaine étape : corriger validité et mesures, constituer les labels indépendants sur copie réelle, exécuter baseline nom/aveugle, comparer DSP supervisé + embeddings, calibrer/retester, puis intégrer une porte explicite qui ne range que ce qui est qualifié. Tant que les P0 de l'intégrité ne sont pas levés, aucune mutation automatique du stock maître.
