# AUDIT 03 — Résilience lecture, édition, MIDI, moteurs et workers

**Version auditée : `1a5751e84f2123d6d8f7f2ebe51e75aee1422f79` (PR #4).** Ce passage prolonge le [registre maître](REGISTRE-ANOMALIES.md) de la PR #6. Aucun changement de code d'application. 377/377 tests nominaux, 7/7 Node complémentaires, typecheck, lint (0 erreur, 57 avertissements existants) et build réussis. Les preuves ci-dessous restent indispensables malgré ce vert.

## Méthode et limite

- `tools/audit-runtime-fixtures.mts` utilise les vrais services TypeScript avec horloge WebAudio et pont disque **simulés**; signaux artificiels de mesure, aucun son musical, aucun original, aucun appareil. N01 lancé en processus enfant avec timeout de 3 s, afin que le blocage reste borné. Aucun dispositif réel n'est accessible.
- `tools/audit-runtime-ui.test.tsx`, config Vitest isolée : vrais hooks et composants dans jsdom/React, frontières MIDI, microphone et AudioContext factices. **10/10 observations reproduites**, dont deux assertions distinctes pour N18. Les tests sont des constats du bug actuel, pas des critères verts de la correction. Jamais d'accès au vrai microphone, jamais de MIDI physique.
- 13 observations en sortie JSON Node + 10 tests jsdom = 23 observations, portant sur **22 IDs** : N01–N05 (issues statiques antérieures désormais caractérisées), N07–N23 (17 nouveaux problèmes reproduits). N06 reste une inspection statique. Trois constats supplémentaires N24–N26 sont statiques.
- Tests nominaux inchangés. Le vrai rendu audio, les latences d'instrument et le stock réel restent à qualifier. Les simulations démontrent les appels, paramètres, états et erreurs, pas un enregistrement audible d'une machine réelle.

## 1. Robustesse de l'ingestion et de la bibliothèque (preuves nouvelles d'issues déjà notées)

| ID | Résultat actuel | Correction et test vert |
|---|---|---|
| N01 | Le constructeur Worker factice lève. Le processus signale READY puis n'avance plus, timeout 3 s. | La boucle de démarrage doit s'arrêter si broken, fallback local borné, sans UI figée. |
| N02 | Worker factice muet, dispose appelé : promesse encore pending après 60 ms. | Annuler/régler toutes les promesses, délais et reprise; zéro travail orphelin. |
| N03 | Deux buffers déclarés 400 s (sans allouer la durée) : A évincé, son Blob URL encore en cache. | Budget bytes commun et révocation à la sortie du cache; mesures 10k entrées. |
| N04 | Sous StrictMode : 2 onOutput + 2 onDone pour un menu. | Désabonnement propre (y compris preload), un seul événement/toast après remontage. |
| N05 | Un chemin lu une fois, octet du faux disque 1→2, second PCM retourné 1. | Invalidation par version/empreinte ou stat vérifié, liaison identité source; pas de PCM périmé. |

## 2. Nouveaux problèmes caractérisés (N07–N23)

| ID | Priorité | Preuve | Résultat exigé |
|---|---|---|---|
| N07 | P1 | AudioEngine fin naturelle : état interne isPlaying=false, dernier état abonné=true. | Notifier exactement la fin, UI transport/onde/badge synchronisés; tests fin/stop/lecture suivante. |
| N08 | P1 | Lecture à +12 demi-tons, rate effectif 2; 0,2 s écoulées → playhead 0,2 au lieu de 0,4 s. | Temps source calculé sur taux réel, distinct du temps mur. |
| N09 | P1 | Seek perd paramètres : pitch rate 2→1 et gain -6 dB (0,501187)→1. | Reprendre avec même source, niveau, pitch, découpe, sens et boucle; borne curseur. |
| N10 | P1 | Signal asymétrique : premier PCM 0,5, reverse -0,25 puis reverse désactivé toujours -0,25. | Conserver buffer d'origine immuable; double inversion restitue exactement le signal, même après scrub. |
| N11 | P1 | Boucle 0,25–0,5 s: position .45, après pause .7 hors boucle. | Même mécanique de modulo pour suivi/pause/reprise, limites cohérentes. |
| N12 | P1 | Carrier rack, contexte 44,1k, source 96k/3s : offset out of bounds. Source 24k : carrier 7,35s au lieu de 4. | Compter les frames au taux du buffer ou resampler explicitement; durée et contenu corrects. |
| N13 | P0 | Encodeur direct utilisé par l'onde : 0,1s à 48k → en-tête 44,1k, 0,1088435s, `conforms:true`. | Encoder refuse taux incompatible ou le convertit correctement avant écriture; mesure indépendante en lecture. |
| N14 | P0 | AIFF tronqué de 20 octets, erreur `chunk tronque: SSND` mais `conforms:true`. | Vérification FORM/COMM/APPL/SSND, longueurs exactes, PCM présent, JSON valide, débit/durée et marqueurs; aucune conformité en présence d'erreur. |
| N15 | P0 | Fabrique quick-kit: une source silencieuse → AIF 12s conforme, pic 0. Le chemin moteur appelle ensuite la sauvegarde patch. | Brouillon explicite si kit partiel volontaire; silence non intentionnel refusé, même porte de qualité pour studio, quick-kit, export onde et CLI. |
| N16 | P1 | Région inversée/hors plage rend 1 frame nulle au lieu d'un refus. | Valider start/end finis, bornes source, durée minimale et cohérence des canaux; aucun faux échantillon exportable. |
| N17 | P1 | MIDI à chaud : port A reçoit note; branchement B après binding ne reçoit pas de handler et n'est pas annoncé. | Écouter statechange, ajouter/retirer ports, rebind sûr, statut réel. |
| N18 | P1 | Note MIDI enfoncée puis désactivation : aucun noteOff. Dans usePlayableEngine, passage MIDI→PC vide heldNotes mais ne libère pas le rack. | Panic/notes off des deux moteurs, propriétaire par source/port, relâcher avant changement et déconnexion; tests notes simultanées. |
| N19 | P0 | Acquisition fictive réussie puis constructeur MediaRecorder échoue : stop du faux track jamais appelé. | Nettoyage systématique de toutes pistes/nœuds/timers, même à chaque exception intermédiaire; user informé. |
| N20 | P0 | Modal fermée avant autorisation fictive; permission résolue ensuite, recording démarre et piste non arrêtée. | Session d'enregistrement annulable: jeton vivant, annulation et libération immédiate du stream tardif; pas de démarrage fermé/démonté. |
| N21 | P1 | Rack.setState resolve alors que module activé échoue, moduleCount 0 (log console). | Ne pas faire passer une chaîne dégradée pour le rendu demandé; état par module, refus export strict ou bypass explicitement validé. |
| N22 | P1 | dispose pendant création async, puis node revenu : moduleCount=1, dispose node non appelé avant cleanup final. | Génération d'opération/annulation, libération des nœuds créés tardivement et refus de reconnecter une chaîne détruite. |
| N23 | P1 | ensureWorklet cache une promesse rejetée; deuxième tentative rejette la même erreur sans addModule (1 appel). | Retirer échec du cache, retry borné, coalescence uniquement en cours/réussi; test erreur transitoire puis succès. |

## 3. Nouveaux constats statiques (à reproduire)

- **N24 P1 :** EnginesPage `buildKit` appelle `onSaveAsNewSample` et `onSaveOp1Kit` sans attendre la promesse, puis `toast.success`; `App.handleSaveOp1Kit` intercepte l'échec et ne le propage pas. Un kit affiché n'est pas nécessairement publié. Exiger une réponse et un reçu durables, pas deux statuts contradictoires. Inclure les modes déconnecté et disque plein. Lié à E13/S05/N15.
- **N25 P1 :** WaveformCanvas `handlePlayZone` joue un buffer local et affiche `playbackOffsetSec`, mais `finishScrub` passe la coordonnée absolue à `audioEngine.seek` (buffer de zone). Conversion de repère manquante. Tester une zone source 2–3 s et scrub à 2,5 s → offset local .5 s, puis pause/reprise et sortie de zone. Lié N09/N11.
- **N26 P1 :** EnginesPage `renderModel`/`buildKit` enchaînent noteOn → await render → noteOff, noteOff non en finally. Un rendu rejeté peut garder la voix interne active. Retour au modèle/paramètres d'origine après fabrication à spécifier. Tester rejet à chaque étape, libération préalable à nouvel appel, changement moteur en cours. Lié N18/N21.

## 4. Contrat de remédiation

- **Ingestion** : rendre le pool annulable et limité en RAM avec budgets en bytes; toutes les tâches se résolvent/rejettent et les flux de mutation sont auditables.
- **Transport** : objet session immuable avec source de référence, repère absolu/local, taux réel, pitch, gain, reverse, zone/boucle, état. Toutes commandes utilisent cette session, sans laisser l'UI réinterpréter un buffer transformé.
- **Export** : validation physique indépendante du contenu AIFF, pas seulement COMM/APPL, un seul service qui connaît la convention. Rejeter silence involontaire, invalide ou métrique manquante pour les sorties déclarées prêtes; garder la possibilité d'un vrai brouillon explicitement identifié.
- **Moteurs et périphériques** : propriétaire explicite de la session/voix/piste, annulation à la fermeture, `finally` et erreur accessible. Rack: build générationnel, échec visible, pas de réactivation après dispose. Une exportation ne doit jamais être un bypass silencieux.

Priorité P0 de ce passage : N13/N14/N15 et N19/N20; **maintenir les P0 de conservation de l'audit précédent en tête**. Aucune machine réelle ici; micro et MIDI restent désactivés dans les recettes de transfert tant qu'un contrôle opérateur n'est pas donné.

## 5. Exécution du banc

Depuis un checkout du candidat + les fichiers d'audit, dépendances installées :

```sh
node --import tsx tools/audit-runtime-fixtures.mts
npx vitest run --config tools/audit-runtime-vitest.config.ts
npm test
node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs
npm run typecheck
npm run lint
npm run build
```

[Résultats Node](audits/2027-01-01/runtime-fixtures.json) · [Résultats UI simulée](audits/2027-01-01/runtime-ui.json). Ces bancs sont volontairement séparés de la suite nominale; lors du correctif écrire les assertions de comportement attendu, conserver ces preuves historiques. Aucun changement de code de production, aucun déploiement, aucune fusion.
