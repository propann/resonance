# OP-1 original — mémoire, stockage et réserve pour la musique

Date : 01/01/2027. Cible : **OP-1 original**, jamais Field. Cette page définit la politique Resonance ; elle ne prétend pas mesurer l'instrument de l'opérateur. Sa version Hundekraft exacte reste à confirmer sur l'appareil.

## 1. Les mémoires sont distinctes

| Élément | Information vérifiée / portée |
|---|---|
| RAM de travail | 64 MB SDRAM selon [fiche technique Teenage Engineering](https://teenage.engineering/products/op-1/original/modules). Mémoire d'exécution des synthés et effets, pas du stockage disponible. |
| NAND flash | 512 MB annoncés par le constructeur. Le système, contenus et réserves l'utilisent ; ce n'est pas le budget pour les samples. |
| USB disk mode | La capacité visible est celle du volume exposé au PC, pas nécessairement celle de toute la flash. Lire les octets disponibles via statfs (bavail × bsize), jamais le total nominal annoncé. |
| Tape d'origine | 4 pistes, 6 min à vitesse normale, 44,1 kHz/16 bits ; la vitesse lente peut étendre la durée apparente, pas la capacité physique. [Guide Tape](https://teenage.engineering/guides/op-1/original/tape-mode). |
| Album | 2 faces stéréo, 6 min chacune. Exporter une face avant d'enregistrer à nouveau dessus. [Guide Album/USB](https://teenage.engineering/guides/op-1/original/song-rendering-and-connectivity). |
| Sons | Drumkit OG ≤12 s mono, sampler OG ≤6 s mono. Les slots et la mémoire physique sont deux contraintes indépendantes. La bibliothèque PC reste le master. |

## 2. Budget sonore (PCM brut, estimation, hors en-têtes et overhead)

À 44 100 échantillons/s × 2 octets, une piste mono consomme 88 200 octets/s. Une minute : 5 292 000 octets (~5,05 Mio). Les chiffres ci-dessous décrivent le PCM, pas une mesure de l'allocateur firmware.

| Usage | Octets | Mio approximatifs |
|---|---:|---:|
| Un drumkit rempli à 12 s | 1 058 400 | 1,01 |
| Un sampler rempli à 6 s | 529 200 | 0,50 |
| 34 drumkits de 12 s | 35 985 600 | 34,32 |
| 50 drumkits de 12 s | 52 920 000 | 50,47 |
| 4 pistes mono de 6 min chacune | 127 008 000 | 121,12 |
| 2 faces album stéréo de 6 min chacune | 127 008 000 | 121,12 |
| Tape + album théoriques | 254 016 000 | 242,25 |

1 Mio = 1 048 576 octets ; les MB cités des manuels sont gardés dans leur unité d'origine. Ne jamais interpréter 50 kits sur PC comme une obligation de charger 50 kits dans l'instrument. Choisir les banques de la session.

## 3. Hundekraft : règles documentées (manuel auteur 3.3.3)

Source : [Hundekraft 3.3.3, sections Tape et System/storage](https://hundekraft.github.io/op1-workshop/manual.html).
- Tape 1 est préallouée. L'auteur indique environ 240 MB même vide, et décrit un possible agrandissement jusqu'à 384 MB en disk mode ; vider les sons ou effacer une tape n'est pas une garantie de restitution de cette allocation.
- Tapes 2–4 occupent progressivement de la flash. La création d'une tape exige 64 MB libres; le démarrage de REC sur 2–4 exige 32 MB et la prise s'interrompt lorsque l'espace descend sous 8 MB (le signal déjà enregistré est conservé selon l'auteur). Ce sont des seuils firmware, pas des objectifs d'exploitation.
- Disk mode n'expose que la tape sélectionnée. L'auteur signale qu'un passage par disk mode peut lui-même utiliser environ 13 MB. Sauvegarder les autres tapes individuellement, en les sélectionnant **avant** de passer en mode disque. Ne jamais supposer que le PC montre toute la flash.
- Le manuel 3.3.3 annonce jusqu'à 1 024 presets synthé, 54 samplers et 256 kits utilisateur. Cela ne garantit pas assez de flash pour les remplir. Les versions antérieures et le firmware d'origine ont des limites différentes. La version beta a d'autres comportements : pas de mélange entre profils.

### Consulter la flash réelle sur l'OP-1

Sur Hundekraft 3.3.3 : Shift + COM, onglet OP-1 T1, Shift + COM de nouveau ouvre FILE. Le graphique montre les occupations tape, sons, système, factory, mods, overhead, blocs et libre. Un appui sur un encodeur autre que le bleu relance le comptage. Le bleu ouvre le diagnostic flash en lecture seule. La disponibilité et les libellés de ces menus dépendent du build; ne pas promettre ce parcours sur stock.

## 4. Politique Resonance (choix projet, NON limites constructeur)

- **Flash interne** : viser idéalement ≥96 Mio libres en début de session, plus si projet long ; objectif ≥160 Mio si l'utilisateur prépare une nouvelle tape presque complète de 4 pistes (121 Mio PCM plus marge d'usage). Ajouter le budget album/undo si nécessaire. Si le firmware affiche moins de 64 MB libres, prévoir sauvegarde / enregistrement sur PC plutôt que de remplir davantage. Ce sont des recommandations prudentes; elles ne garantissent pas une durée d'enregistrement.
- **Volume USB** : réserve minimale protégée 64 Mio. Curseur commun 3–6 min équivalent PCM quatre pistes, pas 30 s, sauvegardé au niveau de l’application; défaut 3 min. Alerte sous max(96 Mio, réserve choisie + 32 Mio). Ces seuils sont indépendants de la flash FILE. L'estimation ne convertit jamais les octets USB en minutes de tape.
- Calcul avant publication : arrondir chaque fichier aux blocs, compter 2× (fichiers temporaires + finaux), ajouter 4 Mio de marge. Libre mesuré moins pic estimé doit rester ≥64 Mio. Un volume insuffisant ou illisible bloque l'envoi; aucune purge de secours. L'utilisateur garde le même principe sur les opérations CLI; leur raccordement au garde doit être qualifié séparément.
- Affichage USB dans le chip d'en-tête et le studio batterie, polled toutes les 5 s; rafraîchissement après envoi d'un drumkit. État inconnu si absence de mesure; l'ancienne valeur d'un autre volume ne doit jamais être réutilisée. Côté synthé l'alerte et le garde sont communs; le polling actualise la mesure.
- Sur Hundekraft, contrôler en plus la valeur libre FILE avant d'ajouter un ensemble de sons, puis après éjection. Aucun connecteur firmware n'a été validé pour lire la flash interne automatiquement.

### Réglage en durée dans les studios

Une tirette unique, au bas des deux panneaux de transfert, avec bouton Appliquer et indication lorsqu'un réglage n'est pas encore appliqué. Elle règle un **objectif de réserve**, pas la durée réelle du morceau. Le PCM de quatre pistes représente 352 800 octets/s. À partir de trois minutes on conserve au minimum 64 Mio; le garde utilise le réglage persisté et recalcule le coût avant copie.

| Curseur | Réserve USB effectivement protégée |
|---|---:|
| 3:00 | 64 Mio (plancher) |
| 4:00 | 81 Mio |
| 5:00 | 101 Mio |
| 6:00 | 122 Mio |

Chaque demi-minute intermédiaire est calculée de la même façon : max(64 Mio, arrondi supérieur au Mio du PCM théorique). Le réglage est disponible même quand l’instrument est déconnecté (mesure inconnue). Le backend refuse une valeur hors plage, un changement pendant un transfert et tout envoi qui ne respecte pas le nouveau budget. La configuration ne touche aucune tape.

## 5. Sauvegarde et recette physique

Priorité : préserver les morceaux. Exporter chaque tape/album/preset vers un dossier daté sur le PC, compter tailles et SHA-256, rouvrir quelques fichiers, garder au moins une copie distincte. Ne pas reformater, faire un reset ni supprimer une tape du périphérique suite à un avertissement. La perte d'espace due aux blocs et allocations requiert un diagnostic spécifique, jamais un nettoyage automatique.

Recette sur un instrument autorisé : noter firmware exact, noter FILE libre, volume USB (total/libre), taille du lot et réserve avant/après, importer un seul kit sur copie de qualification, éjecter normalement, vérifier visibilité/lecture du kit et un court enregistrement; faire une sauvegarde avant toute écriture. Si les deux mesures diffèrent, les afficher distinctement. Sans accès physique, conclusions limitées au logiciel.

## 6. Implémentation candidate

Suite de PR #16 : `desktop/op1StorageBudget.cjs` (politique USB et calcul pic), garde des handlers drum/synth; `Op1StorageReserve` réutilisé dans l'en-tête et studio; réconciliation de requêtes concurrentes du store OP-1, verrou commun des transferts drum/synth du renderer. Tests synthétiques : réserve exacte et manque d'un bloc, mesure invalide, simulation IPC à faible place qui refuse avant confirmation/copie, mesure tardive d'un volume différent ignorée, affichage inconnu sans inventer un espace plein. Curseur et persistence testés via composants et IPC simulé; budget 100 Mio accepte 3 min mais refuse 6 min. 424/424 tests Vitest sur Node 24.24.0 et Node 26.14.0, typecheck/lint/build OK (66 warnings historiques). Pas de modification du matériel, pas d'intégration automatique du CLI destructif, pas de fusion main.

L'état N79/N82 ne peut être considéré définitivement clos avant convergence et identification/capacités firmware sur matériel. Le tableau n'annonce jamais de nombres de slots disponibles si le profil et l'inventaire ne sont pas prouvés.

### Contrôle du volume et des chemins (complément de sécurité)

- La détection restitue exclusivement un candidat courant unique. Deux candidats = état « OP-1 ambiguë », pas de transfert. Zéro candidat = aucune machine, même si le chemin précédent existe encore.
- Drum et synth : mêmes vérifications dans le processus principal, avec `expectedRoot` obligatoire, nom de fichier strict, confirmation native (annuler par défaut), identité de racine (realpath, dev/ino), refus des liens de destination et réserve recalculée après confirmation. La forme des dossiers seule **ne prouve pas** le modèle matériel.
- OUTILS : analyse OP-1 console en lecture seule (pas d'écriture des conventions, ni de remplacement des rapports locaux). Remplacement en lot affiché « Suspendu » et refus côté IPC : aucune purge ni copie depuis ce bouton. Les CLI historiques restent à qualifier séparément ; ne pas les invoquer sur un appareil réel.
- Recette hors matériel : deux volumes temporaires synthétiques, volume disparu mais chemin existant, racine remplacée au même chemin pendant le dialogue, mauvaise racine, nom traversant, annulation, réserve insuffisante, copie synth byte-identique, non-écrasement, aucun démarrage du CLI de purge. L'analyse est contrôlée par capture des arguments du processus simulé.
- Ne pas en déduire une garantie contre un retrait USB au milieu d'une écriture : sauvegarde, relecture et test du vrai OP-1/FAT sur Windows restent nécessaires.

Preuve de régression (base `cf25129`) : le nouveau test IPC était rouge sur 7 assertions, dont sélection arbitraire d'un des deux disques, écriture synth sans confirmation, acceptation d'un nom traversant et détection conservée après disparition. Après correctif : 426/426 tests (57 fichiers) sur Node 24.24.0 et 26.14.0, TypeScript et build verts, ESLint zéro erreur (66 avertissements préexistants). Test en VM du vrai handler Electron, volumes temporaires uniquement. Aucun transfert matériel, aucun accès aux morceaux.

### Inventaire des sons, sans confondre fichiers et slots

La fenêtre de transfert affiche les fichiers USB visibles par famille : kits drum, samplers synth, presets synth (type déclaré APPL), fichiers à vérifier. Les sous-dossiers de drum et synth sont comptés; les zones cachées (dont .deleted), tape et album ne sont pas parcourus. Une entrée non OG, malformée ou non reconnaissable reste comptée à vérifier. Les liens ne sont pas suivis, lecture bornée à 4096 entrées, profondeur 8 et 64 chunks IFF dont APPL limité à 32 Kio; une couverture incomplète est signalée. Aucune lecture des échantillons PCM, aucune écriture. Les octets par famille sont retournés par IPC. Les noms et les types déclarés ne certifient pas la compatibilité des plugins ou le contenu sonore.

Cache 60 secondes lié à la racine réelle et dev/ino, une analyse partagée, invalidé sur changement de volume et tentative de transfert. La jauge de libre USB reste mesurée à chaque sondage. Lors d'un transfert en cours, l'inventaire peut être temporairement inconnu. Les mesures précédentes ne sont pas associées à un autre volume.

Les plafonds du [manuel Hundekraft 3.3.3](https://hundekraft.github.io/op1-workshop/manual.html) sont fournis comme **repères de version**, pas comme slots restants. Le manuel indique qu'un dépassement en synchronisation peut entraîner l'abandon de sons. On ne déduit donc **aucun nombre de places libres** des fichiers USB : factory, instantanés, données cachées, autre version, doublons et fichiers non importés peuvent changer le compte interne. Avant un transfert en lot, confirmer le firmware exact et les quotas effectifs sur l'appareil (et sauvegarder); le lot reste suspendu. Les envois unitaires conservent les garde-fous précédents et exigent confirmation. Le [guide original TE](https://teenage.engineering/guides/op-1/original/synthesizer-mode) confirme la possibilité d'organiser les fichiers dans les sous-dossiers synth et drum. Pas de valeur de quota stock supposée.

Recette logicielle : 428/428 tests (58 fichiers) sur Node 24.24.0 et 26.14.0, TypeScript, build et ESLint 0 erreur (66 avertissements historiques). Fixture : 2 kits dans deux dossiers, 1 sampler, 1 preset déclaré, 3 fichiers à vérifier (mauvaise famille, Field, tronqué); liens refusés, zones cachées et enregistrements ignorés, profondeur bornée; octets originaux identiques. Vrai IPC simulé : compte synth 0 avant et 1 après envoi, cache invalidé, répertoire nommé .aif exclu du comptage direct. N82 : progrès logiciel, pas de qualification physique ou de slots restants.
