# Candidat unifié — OP-1 original, navigation, carte 3D, MIDI et audio

01/01/2027. Base main 5f1e39c20283d1be1efba538e9c950d24809c2ef. Cible opérateur : exclusivement OP-1 original, pas Field. Parents réunis sans abandonner les changements :

| Lot | Ref distante vérifiée |
|---|---|
| Documentation / audit / AGENTS.md | PR #6 f72365fde9e55b2227ce75ef05b1210beb04f1ea |
| PC/MIDI | PR #8 dd2372db86bcca98f4de61b4bd463dc90022077c |
| Carte timbrale 3D | PR #9 f5581f63204ed057e0cb02f7e6ded24cc54ad952 |
| Explorateur/édition Drum et Synth OG | PR #10 05e2ca3c5c376f5dcbdd66b92a1f244334c1c9c1 |
| Audio entrée/sortie | PR #11 f6a06e84b1ede3baf882d3a44e65046b27d23924 (inclut #8) |
| Validation IPC OG / préservation fichiers | fb289173f64909132b118f30b553f731bc4feb24 |

PR #7 conservation non intégrée à ce lot : la traiter sur son propre périmètre et requalifier le candidat de convergence. Les audits historiques sont rassemblés, mais le harnais reproduisant l'ancien API MIDI est exclu du typecheck nominal, pas des archives. Il se rejoue sur le SHA qu'il documente.

## Recette du code réuni

- TypeScript vert ; eslint --quiet 0 erreur ; Vite build OK. **410 tests Vitest / 52 fichiers + 2 tests Node desktop**, tous réussis. Aucune opération matérielle ni sur une bibliothèque personnelle.
- Recette Chromium intégrée par l'entrée de l'application : arborescence accueil / batterie / synthèse identique, sélection kicks (120, 3 pages jusqu'au 119), percus, clavier PC marche/arrêt, fermeture avec confirmation des modifications fictives, aucune erreur page. Commande : lancer Vite sur loopback puis python tools/recipes/studio-navigation.py --browser <chromium> --url <loopback>. Tests composants pack : sélection du nom charge les réglages réels au centre (drum pitch/reverse/volume, synth référence 442 Hz, PCM et JSON préservés), fichier invalide ne remplace pas l'ancien, écoute séparée. Test supplémentaire des comptes disque/index différents, correction contrastes du sélecteur MIDI.
- Recette Chromium intégrée tools/recipes/timbre-3d.py : vide sans points inventés, filtre, écoute explicite d'une impulsion, sélection souris/clavier, orbite, recentrage, mesure ponctuelle, 106001 mesures synthétiques avec LOD 5000 et sélection conservée, aucun pageerror. La mesure est session seulement et ne modifie pas le manifeste.
- MIDI/son : tests simulés clavier PC ON/OFF indépendant, notes relâchées et changement/hotplug de port, entrée audio précise, sortie appliquée via setSinkId ou OS lorsque indisponible. Audio USB disponible sur OG depuis firmware #243 (voir doc). Pas de permission micro au démarrage.
- OG : tests du garde IPC sur vrai encodeur OG, refus Field AIFC et troncature/canaux incompatibles, pas d'écrasement, comparaison exacte, refus changement de racine. Aucune copie réelle vers machine.

## Restes ouverts / limites

Ce n'est pas une qualification 100 % matérielle. L'OP-1 OG physique (MIDI et audio USB, lecture/édition sur instrument, transfert disque et retour) et Electron natif Windows restent à qualifier. Le stockage utilisateur 106k fichiers n'est pas mesuré. Les captures opérateur ne sont pas incluses. Précisions sur le tri, la diversité PCM, les 50 kits, la persistance et la classification : registre d'audit 160 entrées, N77 reproduit. Les rôles clavier du fabricant ne garantissent pas la nature spectrale des sons. Ne pas annoncer « Pro » sur cette base. N73 (anti-repliement rate conversion) demeure ouvert ; N69/70/72 corrigés partiellement au décodage, N74 protégé au niveau OG logiciel avec recette physique encore due. Le catalogue ne doit jamais classer un patch inconnu par style imaginé ; profondeur des sous-dossiers et sauvegarde complète à qualifier selon les cas. Pas de fusion main, pas de déploiement.

## Convergence avec la nouvelle tête main en cours de travail

Main a avancé à f4a3114629ffc63bcfaecf3c004cff1b5b0c0380 (Vibe : clavier MIDI du synth). Le conflit SynthKitBuilderModal est résolu en conservant le sampler OG mono, le cache PCM lors du choix ou de la réouverture d'un patch et le clavier partagé. Transposition exacte par rapport à la fréquence de référence, note-off contrôlé, clavier PC désactivable, port MIDI indépendant. Test simulé sur patch 442 Hz : PC désactivé ne joue pas, MIDI A4 joue le PCM mono avec écart de fréquence exact et note-off le stoppe. Aucune affirmation d'émulation exacte du moteur physique : aperçu logiciel monophonique.

## Complément : qualification multi-runtime et notifications audio

Base exacte bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6. La PR #14 signale cinq tests rouges sur Node 26. Reproduction indépendante sur Linux :
- Node v24.24.0 : les 5 tests ciblés passent sur la base historique.
- Node v26.14.0 (distribution officielle, SHA-256 vérifié) : **405/410** sur la même base; les cinq erreurs concernent localStorage indéfini ou clear/getItem. Vitest 2.1.9 alias window sur le global Node et ne remplace pas son accessor Web Storage. Ce n'est pas une preuve de panne Web Audio/MIDI en navigateur.
- Correctif de l'environnement de test uniquement : relier localStorage et sessionStorage à l'instance JSDOM réelle par fichier, restaurer les descripteurs ensuite; ne jamais créer un fichier de stockage Node ni toucher aux tests Node non DOM. Test explicite des deux stockages et de leur séparation.
- Deux défauts fonctionnels reproductibles de notification audio : deux inventaires devicechange résolus dans le désordre (le plus ancien écrase l'apparition de l'OP-1), et rejet d'un inventaire ancien après sélection du défaut système (écrase le statut confirmé). Tests rouges 2/2 avant correctif ; jetons d'inventaire + de sélection, vérification après succès **et** échec; 2/2 verts. Aucun fallback audio automatique ni changement de périphérique implicite.
- Après corrections : **413/413** Vitest (53 fichiers) sur Node 24.24.0 ET 26.14.0. Typecheck 0, ESLint 0 erreur / 66 avertissements, Vite build OK, 2/2 tests Node desktop. Installation des dépendances strictement verrouillées, cache temporaire neuf.
- Le stockage de paramètres du navigateur, les appels MIDI simulés et les notifications sont testés ; la redirection USB physique, Electron Windows et le véritable instrument ne sont toujours pas qualifiés. Aucun accès micro réel, aucun transfert ni traitement de la collection. Pas de changement aux PR #7/#13/#14, pas de fusion main.

Les 2 nouveaux tests normatifs se trouvent dans `src/services/audioRouting.test.ts`; le test de stockage DOM dans `src/test/browser-storage.test.ts`. Cette correction doit être reprise via la convergence de la PR #12, non par copie d'une ancienne version du fichier.
