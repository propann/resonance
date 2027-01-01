# OP-1 original — clavier, MIDI et audio

Cible exclusive : **OP-1 original (OG)**, notamment firmware #246. OP-1 Field hors périmètre.

## Utilisation

- Dans l’atelier, ouvrir MOTEURS. Dans la fenêtre Moteurs ou le Studio OP-1, le même bouton « Clavier PC : ON/OFF » est disponible.
- OFF coupe uniquement les raccourcis de notes/pads du clavier ordinateur ; les boutons souris/tactile, le transport et la saisie restent disponibles. Le choix PC est conservé dans le profil local. Le MIDI ne dépend pas de ce choix.
- Choisir une entrée MIDI, ou « Toutes les entrées ». Un port débranché conserve sa sélection pendant la session, sans basculer silencieusement sur un autre. Rebrancher pour reprendre. L’identifiant choisi ne persiste pas au redémarrage.
- Les notes MIDI 24–47 déclenchent les 24 pads dans le Studio OP-1 (si les pads comportent des sons). Adapter l’octave du contrôleur ; l’application compte les numéros MIDI, indépendamment de la convention d’affichage C1/C2.
- Les fenêtres de jeu prennent la main sur l’atelier ; fermer la fenêtre rend les commandes à l’atelier. Un moteur WASM reste un aperçu monophonique ; les pads sont des one-shots, pas des notes tenues.

## Matrice et limites

| Fonction | État logiciel | À vérifier sur le matériel |
|---|---|---|
| MIDI USB note-on, vitesse, note-off, note-on vitesse 0 | Implémenté, test simulé | OP-1 OG en mode MIDI, port visible, jeu |
| Brancher/débrancher, changer port, CC120/123 | Implémenté, test simulé | OS + Electron réels |
| MIDI SysEx, horloge, transport externe, sortie MIDI | Non implémenté | Hors lot |
| Audio USB stéréo bidirectionnel | Disponible sur OG à partir du firmware #243 selon TE ; pas un flux MIDI | R246, pilote OS, routage, captures et écoute |
| Audio analogique line-in/out | Utilisable via interface audio du PC | Câblage et niveaux |
| Sélection audio | Dans le menu « Enregistreur Audio Studio », choisir l'entrée et appliquer la sortie. Capture via getUserMedia (identifiant exact si choisi) ; master studio via AudioContext.setSinkId si disponible. Sinon choisir la sortie dans les réglages système. Choix locaux mémorisés ; une sortie rejetée n'est pas annoncée active. | OP-1 OG USB ou interface audio analogique |
| AIFF / transfert disque | distinct du MIDI et de l'audio temps réel ; aucun format Field revendiqué | Import OG physique hors lot |

La compatibilité audio USB ne signifie pas que jouer une note MIDI enregistre le son de l'appareil : MIDI transporte les messages, audio transporte les échantillons. Ne pas activer de boucle de retour audio pendant les essais.

Sources fabricant :
- https://teenage.engineering/downloads/op-1/original (firmware #243, 14 juillet 2021)
- https://teenage.engineering/guides/op-1/original/hardware-overview
- https://teenage.engineering/guides/op-1/original/recording-external-sources

Recette matérielle restante : brancher exclusivement un OP-1 OG, confirmer firmware et mode, enregistrer le nom du port et jouer une note/pad, désactiver PC en cours de note, débrancher et rebrancher pendant une note, changer de port, vérifier silence à la fermeture de l'instrument ; puis choisir entrée/sortie USB dans l'OS, enregistrer un son propre (ou via interface analogique), contrôler canaux, niveaux et absence de boucle. Aucun appareil physique n'a été exécuté ou modifié pour ce lot.


## Routage audio dans l’application

- Ouvrez **Enregistreur Audio Studio** : l'énumération des périphériques ne demande aucune autorisation de microphone. Le nom réel (OP-1 USB, interface line-in/out…) dépend de ce que fournit l'OS ; certains noms restent masqués avant la première autorisation de capture.
- Sélectionnez l'entrée. Le microphone ne s'ouvre qu'en cliquant sur Démarrer l'enregistrement. Pour une entrée nommée, l'identifiant exact est demandé, sans repli silencieux. Le défaut système est un choix explicite. Pour éviter le traitement de la musique comme de la parole, la demande désactive AEC, réduction de bruit et AGC, et préfère deux canaux. Le navigateur/pilote peut néanmoins imposer ses capacités.
- En cas de perte de piste ou d'entrée absente, le message du panneau le signale. La prise interrompue peut être partielle ; le niveau est visualisé par l'oscilloscope existant. Aucun monitoring direct automatique : pas de boucle de retour.
- La sortie porte sur tout le master du studio : choisissez un périphérique puis « Appliquer la sortie ». Web Audio confirme ou rejette ; une sortie refusée ou disparue n'est pas déclarée effective. Le périphérique validé est mémorisé et réessayé lors de la création du master. Si setSinkId n'existe pas, utiliser la sortie par défaut dans les réglages du système ; aucun routage spécifique ne peut être confirmé par l'application.
- Le stockage local ne contient que les identifiants de périphérique, pas d'audio. Ils sont propres au navigateur/profil et peuvent devenir obsolètes. Les fichiers existants, exports et firmware ne changent pas. Une capture continue d'utiliser MediaRecorder puis décodage Web Audio : ce n'est pas une garantie de PCM sans perte, ni de stéréo matérielle.
- Recette simulée sur le vrai panneau React : liste avant accès micro, entrée exacte, choix de sortie, déconnexion, retour volontaire au défaut ; tests de rejet, absence de setSinkId, sortie disparue. Electron et l'appareil physique restent à qualifier.
