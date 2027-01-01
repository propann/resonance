# Audit 07 — compatibilité complète et simplicité OP-1 ORIGINAL

Date : 01/01/2027. Candidat logiciel inspecté : PR #12 bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6, arbre 565df0a8cc430640e7f383834047bd78dfcd321e ; main f4a3114 au relevé. **Cible unique OP-1 original, jamais Field.** L'opérateur a précédemment indiqué avoir installé Hundekraft ; version exacte du firmware actuellement présent non vérifiée. Aucune machine réelle accédée, aucun flash, aucune action sur un stock privé. Les preuves ci-dessous ne certifient pas l'instrument.

## 1. Contrat matériel, sources primaires

- Manuel Teenage Engineering, chapitre COM : en usage standard T1 le clavier communique en MIDI USB (canal 1 par défaut, réglable) ; T2 mode contrôleur ; T3 mode disque ; T4/options de charge. Le mode stockage n'est ni un flux audio ni une session de jeu MIDI. https://teenage.engineering/guides/op-1/original/song-rendering-and-connectivity
- Original : audio USB entrée/sortie ajouté par OS #243 en 2021 ; la version originale R246 est postérieure. Vérifier la version effectivement installée et ce que l'OS expose. https://teenage.engineering/downloads/op-1/original
- Entrée audio USB, ligne ou microphone physique : choisir entrée et niveau sur OP-1, éviter les boucles de monitoring. https://teenage.engineering/guides/op-1/original/recording-external-sources
- Synth sampler : budget 6 s, drum sampler : 12 s ; drum AIFF à placer dans drum/user. Les 24 touches disposent de réglages de pitch, direction, points de coupe, niveau, et modes de jeu. https://teenage.engineering/products/op-1/original/modules et https://teenage.engineering/guides/op-1/original/drum-mode. Le format binaire OG précis (AIFF mono PCM16 44.1 kHz + APPL) reste une convention technique du dépôt à valider sur l'appareil, non une norme publique exhaustive.
- Les presets modèles synth peuvent contenir paramètres et aperçu, pas simplement un sample. Le guide conseille des noms courts (10 caractères pour renommage de presets/snapshots) et permet des dossiers organisés dans synth/drum. https://teenage.engineering/guides/op-1/original/synthesizer-mode. Garder les noms longs dans Resonance, alias machine sûr et unique, qualification d'appareil avant d'autoriser davantage.
- MIDI sync et CC : fonctions natives documentées, à distinguer d'une émulation totale de l'instrument. https://teenage.engineering/guides/op-1/original/tempo et https://teenage.engineering/guides/op-1/original/lfo.

### Capacité et profils (limites rapportées par l'auteur Hundekraft, non mesurées ici)

| Profil | Presets synth propres | Samplers | Kits drum |
|---|---:|---:|---:|
| Stock original | 100 | 33 | 34 |
| Hundekraft avant 3.3 | 300 | non précisé dans le passage | 34 |
| Hundekraft 3.3 (manuel 3.3.3) | 1024 | 54 | 256 |

Source https://hundekraft.github.io/op1-workshop/manual.html section Presets / Go back. Des slots supplémentaires ne signifient pas des octets illimités. La doc Hundekraft informe qu'une version ancienne peut s'arrêter au boot si la capacité est dépassée; vérifier révision et profil, garder une marge, compter tous les dossiers et snapshots pertinents. Ne jamais supposer que les 50 kits AZ peuvent être installés tous ensemble. Les limites doivent être configurées pour un firmware attesté et non devinées d'un nom de disque. Le transfert direct de presets via workshop USB est une capacité spécifique de Hundekraft récente ; stock conserve le flux disque. Pas de rétro-ingénierie ni activation automatique de cette voie dans Resonance ; évaluer séparément le protocole public et sa licence si nécessaire. Aucun reset, formatage ou flash requis pour faire ces essais.

## 2. Démonstrations reproductibles sur fixtures

| ID | Priorité | Preuve et problème | Clôture |
|---|---|---|---|
| N13 (complément) | P0 historique | Encodeur sampler OG direct : signal-test 1 s à 48 kHz devient 1,088435 s étiquetée 44,1 kHz, garde IPC accepte. Même cause que l'encodeur drum. | Contrat exige 44,1 kHz ou conversion band-limitée avant le writer; durée et hauteur testées. |
| N78 | P1 | AIFF sampler OG contenant 4410 frames nulles accepté par garde IPC. Format correct ne garantit pas audible. | Refuser silence/DC/non-fini par défaut ou avertissement et confirmation explicite pour preset muet volontaire, jamais « audible » sans mesure. |
| N79 | P0 | Deux refresh asynchrones du store OP-1 : B détectée d'abord, puis la réponse tardive de A remplace le disque actif ; stockage de B attaché aux packs de A. | Génération unique, annulation de réponses tardives, détection et stockage même identité/session. |
| N81 | P0 | Handler IPC voit deux dossiers fictifs de forme OP-1, choisit automatiquement le premier (copie ordinaire) ; modèle/firmware/choix de volume absents. | Candidats distincts et volume explicitement sélectionné, identité stable et profil confirmé ; jamais écrire sur une copie détectée comme appareil. Refus si ambiguïté. |
| N82 | P0 | Handler stockage compte uniquement 34 fichiers drum/user directs ; 1 kit imbriqué et 1 sampler sont omis et aucune capacité par profil exposée. | Compter les sons valides par famille et capacité, réserver ceux en attente, contrôle octets + nombre avant transfert, profil inconnu = envoi non qualifié. |
| N80 | P1 | Chemin enregistreur : WAV de prévisualisation normalisé pic 0,977 (−0,2dBFS), mais App sauvegarde le buffer brut avec normalize=false, pic 0,05 ; métadonnées déclarent pourtant −0,2. Reproduction numérique des options exactes, appel App confirmé statiquement. | Source capturée conservée, traitement facultatif et non destructif; écouter, mesurer et sauvegarder le même PCM, identité et métadonnées exactes, retour de sauvegarde vérifié avant fermeture. |

Harnais : node --import tsx tools/audit-op1-original-compat.mts ; node tools/audit-op1-device-selection.cjs. Données sous docs/audits/2027-01-01/. Ces assertions enregistrent les défauts au SHA indiqué ; tests de conformité ultérieurs doivent exiger le comportement corrigé. Les répertoires fictifs sont détruits à la fin, aucun scan de disque réel.

## 3. Écarts d'intégration statiques / capacité non livrée

- N83 P1 : Header.tsx:240 et DocumentationModal.tsx:413–443 annoncent encore stéréo AIFC Field/aeoner alors que #12 fabrique OG mono ; aide indique aussi marqueurs 0..4095, encodeur OG actuel travaille sur l'axe int32 12 s (preuve distincte à qualifier). Corriger l'aide de l'application et docs/CONTINUATION, conserver l'étude Field hors parcours utilisateur. Aucune confusion OG/Field ou EP-133.
- N84 P1 : useMidiInput sélectionne port mais pas canal, ignore commandes temps réel et CC sauf 120/123 ; drum fixe 24–47, octave physique doit être réglée. La vélocité arrive au hook, mais les handlers drum et synth la jettent ; lecture monophonique explicitée. Ajouter canal omni/1–16, auto-apprentissage de la touche de départ 24 pads (prévisualisation et confirmation), vélocité configurable et diagnostics de notes. MIDI OUT, horloge et CC : fonctionnalités futures à spécifier/tester (ne pas les afficher comme disponibles).
- N85 P1 : triggerPad appelle audioEngine.play(... loop:false) même pour mode loop, note-off sans action ; modèle playmode 0/1 ne représente pas les trois modes physiques. Tester sur mêmes fixtures l'audition et marqueurs exportés, représenter explicitement les modes OG et la note tenue. Ne pas imposer une polyphonie/hardware simulée fictive.
- Audio USB : PR #11 demande appareil exact et désactive traitements voix, mais MediaRecorder peut encoder lossy puis decodeAudioData peut changer le taux ; les réglages réellement délivrés ne sont pas affichés. Pour un outil pro, prévoir une voie capture PCM non compressée, canaux/taux natifs réellement mesurés (ou conversion explicitée), compteur de blocs perdus, gain non destructif, garde rupture/permissions. Une capture partielle reste identifiée comme telle. Aucun monitoring automatique. Liens E16 et N80.
- E14 et S05 déjà ouverts : transférer un drum puis son JSON n'est pas une transaction ; PR #7 apporte des protections distinctes, à requalifier en convergence. Aucun transfert en masse avant preuve de modèle, capacité, sauvegarde et non-écrasement. N53 (racine obsolète) reste lié à N79/N81.

## 4. UX : un seul panneau OP-1, trois états indépendants

Ne pas créer une nouvelle application. Conserver le bouton OP-1 du header, l'explorateur commun et les deux éditeurs OG, ajouter un panneau compact « OP-1 original » relié aux composants existants :

1. **Jouer** : entrée MIDI réelle, canal, touche de départ et test clavier 24 touches, indicateur note/vélocité, PC ON/OFF global. MIDI connecté ne signifie pas disque connecté. Port absent visible avec reconnect, pas de notes automatiques ni de changement de port caché.
2. **Audio** : entrée + sortie nommées, confirmation du routage, niveau L/R et taux effectif, mode capture PCM (quand disponible), monitoring désactivé par défaut. Bouton « écouter un test » volontaire à faible niveau. Retour explicite au défaut système. Les réglages exposés depuis le panneau commun réutilisent AudioDeviceControls, pas de double implémentation.
3. **Transférer** : choisir kit/patch déjà éditable, contrôle vert structure+PCM+profil, volume choisi explicitement, nombre de slots et octets restants, sauvegarde existante vérifiée, confirmer transfert de fichiers nouveaux uniquement. Relecture SHA et rapport par fichier, éjection manuelle, puis contrôle de présence/lecture sur instrument. La mention « copié » ne signifie pas « chargé dans la synthèse ». Import/backup = lecture seule par défaut, jamais reset/format/firmware.

États interdits : « OP-1 absent » si seulement le disque est absent alors que MIDI/audio sont connectés ; « compatible » sur un dossier de forme OP-1 ; « succès » sur une demande ou taille relue sans contrôle ; « 50 kits transférables » sans inventaire du profil. Garder le centre de l'éditeur clair, affichage compact des états. Mode avancé uniquement pour diagnostic CC/horloge/ports.

## 5. Recette de qualification sur le véritable OP-1 (future, opérateur présent)

G0 : noter modèle, firmware affiché, OS Windows/Linux et version de Resonance (SHA installé). Brancher en mode normal avec câble de données ; noter nom public des ports/device sans identifiants privés. G1 : PC OFF, jouer 24 touches et octave +1/-1, note-on/off, vélocités et canal sélectionné, hotplug et arrêt sans notes tenues ; valider retour au PC ON si souhaité. G2 : USB audio dans les deux sens à niveau prudent, capture courte d'un signal autorisé, PCM/canaux/taux, niveaux, absence de boucle. Écoute OP-1 seule, puis renvoi fichier depuis PC. G3 : passer en mode disque via COM/T3, confirmer volume et profil, sauvegarde de tous dossiers (comptage/hash, ouvrir copie), capacité réelle et marge. Tester un seul nouveau nom de drum et un sampler test, aucun écrasement, empreinte du transfert, éjection et chargement réel des 24 touches et de la référence de note. Vérifier paramètres/pitch/direction/playmode/volume. G4 : redémarrage normal de l'instrument lors d'une fenêtre choisie ; vérifier anciens et nouveaux fichiers; ne pas flasher ni formater. Répéter lot de tests sur la révision exacte qui sera distribuée. Documenter pour chaque étape OK/KO/non essayé, ne jamais qualifier un défaut non reproduit de corrigé.

Seuil de sortie : 100 % des tests du périmètre défini passés sur le logiciel et le vrai OP-1 de l'opérateur. Ce n'est pas une garantie universelle de tous les firmwares, de tout contrôleur ou de chaque fichier. Aucune qualification matérielle à ce stade. Candidats de correction : Vibe 1 intégrité/PCM, Vibe 2 qualification des packs; lot connectivité à isoler pour éviter les conflits.
