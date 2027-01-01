# Transfert batterie OP-1 original — garde IPC et publication sans écrasement

01/01/2027. Base candidat #12 `4d1170afe636da241d8ba1740bc23f84c58dbc70`, travail isolé. E14 : l'ancien handler écrit sans contrôler les octets et écrase éventuellement une destination. La convergence provisoire du lot Vibe #15 provoque en plus `fs.existsSync is not a function` (rapport ae211ea). Ce correctif remplace uniquement le handler drum, et non le travail du trieur.

## Contrat et parcours

1. Depuis le studio batterie ou un pack enregistré, passer `target: 'op-1-original'` et la racine détectée `expectedRoot` à sendPack. Les anciens appelants non conformes sont refusés.
2. Côté main : un seul transfert drum à la fois; vérifier l'unicité de la racine candidate et sa correspondance avec le volume attendu; rejeter les noms de fichier/path suspects. Valider AIFF OG par le parseur PCM commun avec le sampler, en budget drum ≤12 s, mono PCM 16 bits 44,1 kHz, chunks sans troncature ni duplication, SSND exact. Meta drum v2 et tables 24 pads (OG int32, pitch, volume, reverse, playmode), marqueurs ordonnés dans le PCM, signal alternatif par pad, au moins une voix non muette, trois tables de paramètres à huit valeurs. Refuser Field/AIFC. Convention JSON de taille bornée liée exactement au nom de l'AIF, 0 = rôle inconnu autorisé, aucune certification artistique.
3. Dialog natif de confirmation du volume et de l'OP-1 **original**, annulable par défaut. La simple forme du disque n'est pas une identification matérielle. Re-vérifier racine réelle, dev/ino observables, état de détection, rattachement au volume et dossiers non symboliques avant toute publication. Utiliser la racine entière (pas de découpe du séparateur Windows).
4. Refuser les deux destinations préexistantes, y compris simple sidecar existant. Préparer les deux fichiers .part exclusifs, fsync et relecture byte-identique. Re-vérifier cible et absence avant publication. Convention puis AIF, copy exclusive, fsync/relecture des deux. En cas d'interruption : aucune annonce de succès; nouveaux fichiers partiels possibles, inspection manuelle et jamais d'écrasement. Une FAT ne garantit pas la publication atomique d'une paire. Ne pas supprimer un fichier par chemin si le volume a changé.
5. Le transport vérifie la structure et les octets; il n'atteste ni la diversité des sources ni la qualité Pro. La qualification des packs reste dans #14/#15.

## Preuves

Les tests utilisent l'encodeur original réel pour 24 impulsions isolées. Les handlers du processus main tournent dans une VM avec Electron simulé et deux dossiers temporaires. Aucun instrument connecté, aucun disque réel ni son utilisateur. Cas : refus cible absente/Field, AIFF tronqué, stéréo, AIFC, marqueurs hors budget, kit silencieux; voix avec 0 pour rôle inconnu; convention non liée. Refus volume ambigu, annulation, changement de volume durant confirmation. Envoi sur dossier fictif confirmé avec AIF et JSON byte-identiques; tentative ultérieure sur deux fichiers existants sans altérer leur contenu; sidecar existant seul protégé; course entre les publications préserve l'AIF concurrent et signale transfert non confirmé. Tests du sampler original existants vérifiés sans changement de son API.

- 418/418 Vitest, 54 fichiers sur Node 24.24.0 et 26.14.0.
- Typecheck vert, eslint 0 erreur (66 avertissements historiques), build Vite vert, 2/2 tests Node desktop.
- Pas de contrôle Windows natif / FAT physique et pas de qualification firmware. Le dev/ino et le chemin ne garantissent pas la détection d'un remplacement de volume au même emplacement sur tous les OS; validation physique d'identité et capacité encore ouvertes N81/N82. Pas de modification du parcours sampler ni de purge automatique.

## Raccordement avec les agents

Lors de la prochaine convergence : conserver le handler drum et son garde de ce lot (ne pas réintroduire le validateOp1Aif permissif du lot #7/#15 ni le fs.existsSync sur fs/promises). Préserver les améliorations E06 de materializePack, du chargeur et des hashes. Les deux appels sendPack ajoutent expectedRoot et target, à conserver dans les résolutions de conflit. Ne pas fusionner main sans contre-recette du contrat de lecture, protection de la collection, qualification des kits et tests complets sur la convergence. La simulation non destructive du tri reste à raccorder (N06). Ce lot ne modifie ni tri, ni audit kits, ni IA.
