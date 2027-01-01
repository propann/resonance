# AUDIT 04 — Intégrité du tri, reprise et reconnaissance indépendante

Base : `1a5751e84f2123d6d8f7f2ebe51e75aee1422f79` (PR #4). Complément de l'audit intégral et du [registre maître](REGISTRE-ANOMALIES.md). **20 nouveaux contre-exemples reproduits (N27–N46) et un contrôle positif de conservation.** Tous les fichiers du banc sont des sentinelles ou des signaux de mesure artificiels dans des répertoires temporaires nouvellement créés. Aucun accès au stock réel. Les fautes injectées ne ciblent que des chemins générés par ce banc (aucun argument opérateur accepté). Aucune correction de code produit effectuée dans ce lot d'audit.

## 1. Résultats — défauts concrets

| ID | Urg. | Résultat observé | Critère de correction |
|---|---|---|---|
| N27 | P1 | Hydratation d'une entrée avec canaux=1, LUFS=-17, crête=-6, favori=true et note=5 : canaux=2, LUFS/crête=0, mesures indisponibles, favori=false, note=0 ; entrée inconnue annoncée 48k/24b/stéréo. | Schéma versionné; préserver valeurs présentes validées, provenance/état pour chaque mesure, inconnues null et réglages persistés, pas de fausse specification. |
| N28 | P0 | `--rebuild-manifest` enlève le patch `03_HARDWARE` de l'index malgré fichier toujours présent, ajoute une source non traitée `00_RECEPTION`; exit 0. | Périmètres réception, stock, hardware séparés; conserver les références valides de tous les espaces, aucune promotion automatique. |
| N29 | P1 | WAV invalide portant nom AZ canonique dans dossier kicks : `--apply` retourne 0 sans analyser ni journaliser. | Séparer « nom/dossier canonique » de « contenu vérifié », inventaire des ignorés avec raisons, vérification ciblée de tous les formats. |
| N30 | P0 | Tri d'un fichier déjà indexé mais mal rangé : ancien fichier retiré; ancienne ligne snapshot + nouvelle journal = 2 lignes pour 1 son; rating et notes absents de la nouvelle entrée. | ID stable, opération move/tombstone journalisée, metadata et références de kits conservées, 1 ID/1 chemin actif. |
| N31 | P0 | Snapshot JSON valide syntaxiquement mais samples objet (schéma invalide) : apply exit 0, source retirée, manifeste toujours invalide et journal ajouté. Le lecteur UI refuse un snapshot de cette forme. | Valider strictement snapshot et journal AVANT toute mutation, aucune suppression/écriture audio si index invalide. |
| N32 | P0 | WAV avec chunk LIST/INFO/INAM contenant sentinelle `AUDT` : sortie normalisée sans le chunk ni la sentinelle, original retiré. | Master et métadonnées ancillaires conservés; dérivé explicite, liens SHA, annonce de toute perte de données optionnelles, jamais destruction du master. |
| N33 | P1 | WAV 24 bits mono 24k, blockAlign=1 et byteRate=1 au lieu de 3/72000 : codec accepte. | Valider bloc, débit, chunks, padding et sous-format; refuser incohérence; test decode indépendant. |
| N34 | P1 | `system_alert.wav` et `breakfast_hit.wav` de .12 s donnent loop=true et 1 mesure sans BPM, à cause de stem/break en sous-chaînes. | Tokens bornés, nature loop et tempo/mesures indépendants; aucune mesure sans preuve, conflits en attente. |
| N35 | P1 | Worker d'analyse app : silence .3s → kick, confiance .92, C majeur .78 malgré crête -96. | Vérifier signal/AC avant pitch/type, abstention sur silence, pas de tonalité par défaut. |
| N36 | P1 | Même sinusoïde 8 kHz/0.3s à 24k puis 96k : pseudo-centroïde 9338→1336, type hi-hat→percussion. Ce sont des témoins, pas des instruments. | Calcul FFT en Hz indépendant du taux, fenêtres temporelles cohérentes, stabilité taux/codec/gain, abstention si incertitude. |
| N37 | P0 | Le vérificateur suit un lien intermédiaire `01_ONE_SHOTS` vers un autre répertoire fictif et compte son WAV, exit 0. | Confiner racine réelle et chaque composant, refuser liens/jonctions sortants; périmètre explicite. Aucun fichier extérieur au sandbox de test n'a été lu. |
| N38 | P0 | Sortie modifiée après journalisation, hash différent du reçu, vérificateur exit 0. | Séparer vérification acoustique indicative de contrôle d'intégrité exhaustif; hash/identité, inventaire et cohérence stock/manifeste doivent être réconciliés. |
| N39 | P1 | Dry-run propose deux fois le même nom pour deux sources; apply réserve ensuite deux noms dont `_2`. | Le simulateur utilise exactement le même plan de réservation et le même ordre, affiche toutes les opérations de façon exploitable. |
| N40 | P0 | Arrêt simulé au moment d'ouvrir journal après publication sortie : exit 77, verrou reste, sortie orpheline + source intacte. Verrou refuse le rejeu; après retrait du verrou de **ce seul fixture** une fois le PID terminé, rejeu refuse doublon numérique sans journaliser. | Protocole transactionnel stage/commit/completion, réconciliation des orphelins par empreinte avec plan de reprise, sans suppression ni devinette. |
| N41 | P0 | Arrêt simulé après remplacement snapshot avant retrait journal : exit 78, verrou reste, ancien journal contient chemin absent; vrai `readLibraryManifest` (bridge local fictif) réintroduit le fantôme. | Séquence/génération/offset de journal inclus dans snapshot; rejouer seulement les événements postérieurs, compaction idempotente même après interruption. |
| N42 | P1 | Vérificateur exit 0 alors que sous-gain 1/1 sans plafond atteint, en dépit de la cible écrite dans le contrat. | Statuts distincts : intégrité, cohérence, conformité niveau; exception de niveau explicitement acceptée et documentée, pas de verdict global faux. |
| N43 | P1 | Exact même signal et noms `AZ_Kick_Probe`/`AZ_Vocal_Probe` : kick/vocal avec « acousticConfidence » 0.97 dans les deux cas, source Keyword. | Séparer hypothèse du nom et reconnaissance aveugle, pas de score « acoustique » attribué au nom; disagreement = attente. |
| N44 | P1 | `entryFromPath` reconstruit BPM=99 pour `AZ_Kick_Variant_99` (numéro de prise) et déclare WAV pour un MP3. | Grammaire de métadonnées non ambiguë, format décodé vrai, étiquette importée explicitement inconnue/non mesurée. |
| N45 | P1 | Trieur exit 0 : `AZ_Kick_VocalPack_Loop` → type kick mais dossier vocal loops (mot vendeur). Le propre vérificateur exit 1. | Règles communes strictes et hiérarchie nom/type/catégorie indépendante; aucun son classé ok ne peut contredire le vérificateur. |
| N46 | P0 | Signal DC seul (constante .1) accepté et amplifié à .398107, sans énergie AC (max=min), renommé kick, original retiré, vérificateur exit 0. | Validité audio basée sur composante AC, durée/énergie utiles et DC; rejeter/quarantainer DC seul, conserver master et rapport. |

### Contrôle positif de conservation

Injection d'un refus `unlink(source)` après publication et journalisation : premier passage exit 1, rejeu exit 1 en raison du doublon SHA; source et cible conservent leurs empreintes respectives, verrou correctement libéré. Ce scénario confirme un bon comportement du candidat, mais ne couvre pas N40/N41 où l'interruption arrive à un autre point. Ne pas supprimer automatiquement un verrou périmé, ni les doublons en attente, sur un vrai stock.

## 2. Validation et reproduction

- Vrais scripts CLI `machine-tri`, `verifier-tri`, vrai `readLibraryManifest` avec un bridge borné au fixture, vraies fonctions codec/classification ; fault injection process exit/refus sur chemins uniques connus. Pas de modification des services produits. Répétition du banc : 20 IDs + 1 contrôle positif.
- 377 tests Vitest + 7 Node nominaux passent ; typecheck, lint (0 erreur, 57 warnings existants), build verts. Les contre-exemples sont hors suite nominale pour ne pas imposer un comportement erroné après correction.
- [Preuves JSON](audits/2027-01-01/sort-integrity.json). [Plan reconnaissance](QUALIFICATION-RECONNAISSANCE-SONS.md) et [autotest du nouveau benchmark](audits/2027-01-01/eval-reference-selftest.json).

```sh
node --import tsx tools/audit-sort-integrity.mts
node --import tsx tools/eval-tri-reference.mts --selftest
npm test
node --test desktop/read-root-guard.test.cjs tools/audit-visuel-color.test.mjs
npm run typecheck
npm run lint
npm run build
```

Les deux bancs de test créent eux-mêmes des données temporaires. Ne pas recopier une faute injectée ni une option destructive sur le disque réel. Le mode normal du benchmark `eval-tri-reference.mts`, lui, est lecture seule et exige un corpus explicitement annoté.

## 3. Verdict

L'algorithme de nommage/destination a progressé mais ne constitue pas un reconnaisseur acoustique qualifié. Priorité P0 : rendre le tri incapable de perdre le master, de muter avec manifeste invalide, ou de publier un résultat non vérifié. Puis travailler en mode acoustique aveugle, avec étiquettes humaines indépendantes, une matrice de confusion et l'abstention. **La précision sur des vrais sons et l'écoute des 50 kits ne sont toujours pas mesurées.**
