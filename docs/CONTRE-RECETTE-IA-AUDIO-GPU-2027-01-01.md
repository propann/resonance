# Contre-recette indépendante IA audio — PR #17

SHA contrôlé : `a1f590922d85af1a15895dc7935b4c349d648e7a`. Le travail sur PR #7 et #15 est inchangé au moment du contrôle ; la nouvelle livraison est la branche GPU PR #17. Aucun accès à GAMMA, aucune répétition d'inférence GPU, aucun son réel consulté.

## 1. Résultats publiés, recomptés dans les matrices

Agent : CLAP2 small/medium/large, DSP + tête supervisée, test total 691 entrées. Le résultat small est prometteur pour un assistant, **pas pour un rangement automatique** :
- 614 observations famille (77 loop/multi-sound évaluées séparément), 44 décisions non abstenues, dont 4 rejets corrects : 42/44 = 95,45 %, couverture 44/614 = 7,17 %.
- Pour les **propositions de famille** (hors les 4 rejets), 38/40 = 95 %, 40/610 = 6,56 % de couverture des entrées famille valides. Cymbal : 31/31 ; kick 4/4 ; vocal 1/1 ; autres et pads 1/2 chacun. Aucun verdict kick/snare/hat/clap fiable à l'échelle de chaque famille. 0 rejet invalide accepté sur les 4 rejets du split ; taille de cet échantillon insuffisante pour généraliser.
- Le seuil 0,845 est ajusté sur les mêmes données de calibration utilisées pour entraîner la tête. Ce n'est pas une calibration indépendante de l'entraînement. La vérité des dossiers n'est pas une double écoute humaine.
- PR #17 annonce ~37 fichiers/s et 423 Mio de VRAM sur GAMMA pour small ; résultat expérimental rapporté, non reproduit ici. Mesurer cache froid et cache chaud séparément ; le banc CPU ne charge pas la tête supervisée, donc ne prouve pas l'égalité des décisions CPU/GPU (N92).

## 2. Contre-preuves de conservation et corpus

Exécutées sur des signaux de mesure générés en dossiers temporaires. Le premier harnais remplace **uniquement l'inférence** par un modèle factice : le CLI réel et ses opérations de fichiers tournent sans GPU. Le second lance le véritable constructeur de corpus Python/soundfile.

| ID | Essai | Résultat observé |
|---|---|---|
| N88 | `--out` = fichier WAV de la racine analysée | WAV remplacé par le JSON, qui annonce pourtant `no_file_was_modified:true` |
| N88 | fichier temporaire du cache = lien vers original | les octets originaux remplacés via le lien |
| N89 | WAV symbolique dans le dossier, cible extérieure | SHA de la cible externe retourné : lecture hors racine |
| N90 | deux WAV différents au même nom dans deux sous-dossiers | constructeur exit 0, 1 chemin de corpus dupliqué, 1 SHA de manifeste ne correspond plus |
| N91 | même PCM dans plusieurs WAV avec conteneurs différents | 1 groupe PCM identique réparti entre calibration et test malgré SHA de fichiers distincts |

Origine des défauts : `Path.write_text` et temp prévisible dans hybrid, `p.read_bytes()[:MAX_BYTES+1]` lit d'abord tout le fichier et suit les liens, constructeur `dst=out/ctype/stem.wav` sans exclusivité, groupement basé sur nom + SHA de conteneur plutôt que sur PCM. Le corpus publié a pu être valide dans ce passage précis, on ne le déclare pas corrompu sans le relire; les contre-exemples prouvent que le constructeur ne garantit pas sa validité. Aucun incident réel de perte constaté.

## 3. Mission corrective Vibe 1 / agent IA

1. **N88/N89 en premier** : réutiliser lecture bornée et confinée du pilote, refus des reparse points/liens, sources et cache/sorties physiquement séparés; rapports écrits exclusifs, temporaires uniques et non suivis, cache verrouillé/versionné, jamais remplacement de fichier ambigu. Aucun drapeau « lecture seule » si une écriture dans le stock est possible. Rejouer le harnais.
2. **N90/N91** : noms de copies uniques et déterministes (hash), aucune réécriture dans un dossier existant sans migration explicitement validée. Vérifier chemins uniques, SHA de chaque copie et manifeste, dédupliquer PCM canonique et grouper variantes indépendamment du nom (quasi-doublons à examiner), jeu de test gelé. Distinguer entraînement, calibration et test par groupes. Labels par écoute humaine double et adjudication, plutôt que ranger sur la base de noms.
3. **N92** : épingler tête supervisée et provenance (modèle SHA/révision, taxonomie, statistiques DSP, empreinte train/val), même tête en GPU et CPU, mesurer décision par décision et temps avec cache froid/chaud. La structure entraînée n'est pas utilisée dans analyze_bytes : documenter ou intégrer et tester, sans réclamer un score non établi. Seuil/precision **par famille**, couverture et abstention ; exclure les rejets corrects du score des propositions. Aucun rangement auto avant preuve indépendante et autorisation.
4. Mettre à jour AGENTS.md et contrat d'intégration, garder tout local, publier code+tests+rapport. Ne pas toucher originaux, OP-1, main, ni reprendre les branches des autres agents.

Reproduction : copier les deux harnais dans le checkout PR #17. `python tools/audit-hybrid-proposal-safety.py` (numpy), `python tools/audit-corpus-collisions.py` (numpy/soundfile). Leur sortie expose les défauts, et doit changer après correctif. Les deux tournent sans torch, CUDA ni modèles. Le selftest intégral et le banc GPU ne sont pas rejoués sur ce poste.
