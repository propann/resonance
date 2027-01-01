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
| Sélection audio | L'enregistreur utilise l'entrée par défaut de l'OS via getUserMedia ; le master Web Audio sort vers la sortie par défaut de l'OS. Choisir ces périphériques dans les réglages système avant ouverture. Aucun choix de périphérique audio par application n'est garanti actuellement. | OP-1 OG USB ou interface audio analogique |
| AIFF / transfert disque | distinct du MIDI et de l'audio temps réel ; aucun format Field revendiqué | Import OG physique hors lot |

La compatibilité audio USB ne signifie pas que jouer une note MIDI enregistre le son de l'appareil : MIDI transporte les messages, audio transporte les échantillons. Ne pas activer de boucle de retour audio pendant les essais.

Sources fabricant :
- https://teenage.engineering/downloads/op-1/original (firmware #243, 14 juillet 2021)
- https://teenage.engineering/guides/op-1/original/hardware-overview
- https://teenage.engineering/guides/op-1/original/recording-external-sources

Recette matérielle restante : brancher exclusivement un OP-1 OG, confirmer firmware et mode, enregistrer le nom du port et jouer une note/pad, désactiver PC en cours de note, débrancher et rebrancher pendant une note, changer de port, vérifier silence à la fermeture de l'instrument ; puis choisir entrée/sortie USB dans l'OS, enregistrer un son propre (ou via interface analogique), contrôler canaux, niveaux et absence de boucle. Aucun appareil physique n'a été exécuté ou modifié pour ce lot.
