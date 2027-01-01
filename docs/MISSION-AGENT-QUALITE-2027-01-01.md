# Ordre de mission — Remise en qualité Resonance

**Destinataire : agent de développement Vibe/Codex.** L'auditeur maintient la documentation et le registre sur la PR #6; l'agent répare sur une branche distincte. L'opérateur peut copier le texte suivant. Ne pas attendre que l'audit soit « fini » pour réparer un lot déjà défini.

```text
Dépôt : https://github.com/propann/resonance.git
Base candidate PR #4 : 1a5751e.
Documentation PR #6 : b72dc57 au moment de l'ordre initial, puis consulter sa tête Git récente. Elle contient déjà la PR #4. PR #5 est déjà reprise dans #4, pas de double fusion.

1. Fetch origin, relever toutes les têtes et lire AGENTS.md si présent. Vérifier ce que les agents ont déjà publié; brancher sans écraser un checkout existant. Branche de correction dédiée depuis le dernier candidat validé par l'opérateur. Lire les docs d'audit et docs/REGISTRE-ANOMALIES.{md,json}, docs/QUALIFICATION-RECONNAISSANCE-SONS.md. Conserver IDs, rapports et preuves.

2. Lot 01 conservation, impératif P0 : E07–E10, E14, S01/S02/S05, N06, N28/N30–N32/N37/N38/N40/N41/N46, puis N48/N49/N50/N52/N54/N55/N56/N58. Désactiver purges/nettoyages non qualifiés. Masters immuables, fichiers dérivés vérifiés, SHA, verrou et journal uniques UI/CLI, identité stable et références de kits. Aucun écrasement ou retrait risqué. Manifeste invalide = refus avant mutation. Simuler crash, disque plein, annulation, changement racine, concurrence et doublons. Les IPC génériques ne doivent pas contourner le verrou ni retirer une racine ou un répertoire.

3. Lot 02 identité et sauvegarde : E04–E06/E13, S03/S07/N05/N27/N44/N47/N50/N51/N57. Schéma versionné et migration réversible. Récupération des snapshots/journaux, réglages, favoris, rating, notes, masters/derivés et ID de chaque son. Les kits doivent rester lisibles après tri/renommage/dédoublonnage.

4. Lot 03 vraies mesures et reconnaissance : E01/E02/E11/E12/E16 et N33–N36/N43–N46, N07–N12/N16–N23. Silence/DC/clipping/AC, canaux, format, taux, FFT en Hz, attaque/decay, pitch/BPM quand établis. Nature loop indépendante de famille; nom est un indice séparé. Cas douteux/disagreement -> À vérifier, aucun déplacement automatique. Evaluer en aveugle avec tools/eval-tri-reference.mts sur corpus autorisé annoté à l'écoute. Objectif ≥98% de précision par famille auto-rangée avec couverture et incertitude publiées, pas un chiffre inventé. Conserver le modèle actuel comme baseline, comparer alternatives hors ligne et ne rien télécharger sans décision explicite.

5. Lot 04 matériel et export : N13–N15/N24/E03/E14/E15, N53/N58–N61/S10 et convention 50 kits. Même porte de validité sur tous chemins d'export, durée et format réellement relus, nom/slot uniques, pas de faux succès et aucune purge physique. Vérifier composants distribués (N62–N67), build reproductible, versions supportées, origines IPC et local-first. L'interface installée doit marcher sans checkout développeur.

6. Lot 05 interface, performance et pilotes : UI-Axx partiels, Qxx, Dxx, N03/N04 et autres IDs encore ouverts. Garder identité SIGNAL LAB, améliorer lisibilité, états réels et montages sans régression. Corpus annoté autorisé en copie, tests à l'oreille et trois kits pilotes avant gamme 50. Pas de matériel réel sans sauvegarde vérifiée et GO.

Pour chaque ID : preuve rouge sur fixture, fix ciblé et preuve verte. Rejouer npm test, node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs, npm run typecheck, npm run lint, npm run build. Les anciens bancs d'audit caractérisent des bugs et ne doivent pas devenir des critères exigeant le bug; créer des tests de conformité. Consigner précisément invalidité refusée, défaut restant et limites.

Documenter chaque lot dans un rapport Markdown avec SHA, changements, résultats, rollback, IDs traités et écarts. Préparer modifications des statuts du registre sur la branche de réparation, signaler les IDs à l'auditeur pour consolidation; éviter édition concurrente du fichier maître sur PR #6. Aucun ID supprimé/renuméroté. Les preuves doivent être vérifiables (tests, logs courts, captures synthétiques, empreintes). Un test nominal vert ne clôture pas l'anomalie si son contre-exemple n'est pas résolu.

Commit et push chaque lot, PR draft, pas de force-push, pas de fusion sur main ni déploiement. Ne pas modifier le stock personnel en écriture, ne pas purger les appareils, ne pas publier samples/sons privés, clés ou chemins personnels, ne pas utiliser de sources musicales protégées. Ne pas mettre à jour automatiquement toutes les dépendances avec --force. Continuer les travaux indépendants jusqu'à blocage réel et rapport final. STOP avant opération physique ou mise en production.
```
