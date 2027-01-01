# Recette de convergence inter-agents — 01/01/2027

**Laboratoire local, non publié comme branche de livraison.** Pas de fusion main, aucun déploiement. Aucun stock privé ou appareil physique lu ou écrit. Les seuls sons manipulés sont des signaux de mesure artificiels dans un répertoire temporaire.

## 1. Parents et résolution de convergence

| Rôle | PR / SHA vérifié |
|---|---|
| Candidat studio, MIDI, audio | #12 / 4d1170afe636da241d8ba1740bc23f84c58dbc70 |
| Registre maître, 170 entrées | #6 / a99e476b97875dc6ca9c30b02af8b19f44bad2c0 |
| CLAP2 expérimental | #13 / 2b5ac37600121e7eaa91638d573d10c7af9eda8f |
| Qualification des kits | #14 / 4b07c02b1e2e88d0f57133526ca521b224982da3 |
| Conservation / lots 01–04 + fiabilisation | #7 + #15 / bf9dbb872190901f907a0f5474f8c482d0c77bf7 |

Ordre local : #12 → #6 → #13 → #14 → #15 (inclut #7). Les trois premiers ajouts sont fusionnables automatiquement; #15 déclenche trois conflits explicites : registre JSON, audit-kits-zones, harnais historique audit-vibe-lots03-04. Résolution de laboratoire : registre **JSON ET Markdown du maître** (ne pas écraser 170 entrées avec 129), qualification Vibe 2 pour le CLI, harnais maître pour observations historiques. Conserver les rapports et le harnais de preuve #15. Les anciens tests Node lot04 restent dans le laboratoire ; ils ne sont ni supprimés ni renommés silencieusement. Ne pas reprendre les anciennes branches #8–11 à nouveau (déjà contenues) ni fusionner #7 deux fois.

Arbre local du scénario avant ajout du harnais : `15eed77b34b90928824e0a57191801ece2644a26` (non poussé). Portes : **474/474 Vitest sur Node 24.24.0 et Node 26.14.0**, 58 fichiers, TypeScript vert, build vert, 8/8 Node lot01, 2/2 garde desktop. CLAP2 --selftest vert sans charger le modèle. Lot04 Node : 1/3 (N76 vert, deux anciens tests N77 rouges après changement d'outil; fixture JPEG non décodable et assertions de l'ancien format de rapport). Ne pas compter les résultats cumulés des branches : c'est une seule suite réellement exécutée.

## 2. Contrats qui cassent malgré les 474 tests verts

| ID historique | Contre-recette sur les branches réunies | Attendu |
|---|---|---|
| E06 / N77 | Kit synthétique correct, 24 sources distinctes. Sans empreinte déclarée : exit 0 `qualite`. Avec les 24 SHA-256 corrects des MÊMES fichiers : exit 2 `invalide`, 24 sources manquantes à la matérialisation alors que préanalyse annonce 24/24 audibles. En fournissant le vérificateur de #15 explicitement, matérialisation 0 manquant. | Une API commune de chargement vérifié, utilisée par #14 et #15, aucun chemin qui retire l'empreinte pour passer. Mesurer l'audibilité sur le rendu effectif et distinguer sources décodables et pads rendus. |
| N30 / E06 | 24 lignes portant le champ réel `machine.outputSha256` produit par machine-tri : 0/24 empreintes transmises par hydrateManifestEntries, qui ne lit que contentHash. | Harmoniser origine, dérivé et empreinte réellement présente. Propager machine.outputSha256 vérifié; contentHash ancien ambigu = migration à vérifier. |
| E14 | Appel au vrai handler Electron op1:sendPack en VM avec faux Electron et dossier vide synthétique. AIFF OG issu de l'encodeur commun, meta.conforms=true, 44100 Hz. `ok=false`, « fs.existsSync is not a function », aucun AIF publié. fs importé depuis node:fs/promises. | Correctif immédiat du handler + garde numérique OG stricte. Ne pas seulement remplacer par fsSync.existsSync : publication exclusive, deux fichiers cohérents, SHA relu, identité du volume confirmée, jamais de Field/AIFC ni d'écrasement. |
| N06 | Appel au handler réel tools:run('tri',{dryRun:true}) sans consentement destructif : refus d'action destructive. UI combinée ne propose que dryRun=false. | Un bouton distinct « Simuler le tri » toujours non destructif; backend liste un plan (sans création, suppression, déplacement). Le vrai tri nécessite une confirmation ponctuelle, associée à plan/racine/hash; pas de checkbox globale qui autorise la purge d'une autre opération. |

Preuves JSON : [merge-contracts.json](audits/2027-01-01/merge-contracts.json). Harnais : `node --import tsx tools/audit-merge-contracts.mts` sur la convergence décrite. Exit 0 signifie reproduction des défauts, pas conformité. Le dossier OP-1 fictif a été supprimé après le contrôle.

## 3. Contrat commun à valider avant convergence

Proposition minimale à implémenter par les propriétaires des fichiers, sans nouveaux moteurs concurrents :

```ts
type VerifiedSample = {
  sourceId: string;        // identité logique persistante
  rootId: string;          // racine autorisée/session
  relPath: string;         // canonique, confiné réellement
  byteSha256: string;      // hash des OCTETS réellement lus
  audio: AudioBuffer;     // décodé de cette même lecture vérifiée
};
type LoadedSample =
  | { status: 'verified'; sample: VerifiedSample }
  | { status: 'review'; reason: string };
```

- Un lecteur capturant une seule fois les bytes; SHA avant décodage de ces mêmes bytes, vérifier identité racine et confinement. Déplacement confirmé : résoudre un hash unique, relire et revalider. Ne pas vérifier une autre lecture après décodage. Cache par (rootId, byteSha256, version décodeur), pas simplement chemin. Les packs sans empreinte héritée passent par migration sur copie / validation explicite, jamais identité prétendue prouvée.
- Manifeste : distinguer `original.sha256`, `derived.sha256` (fichier actuellement rangé) et ID logique. Compatible lecture historique; pas de réindexation destructrice. Un seul normaliseur de chemin et même validation snapshot/journal/rebuild/renderer.
- #14 vérifie et décode par cet adaptateur; source SHA correcte ne doit pas rendre le kit invalide. Remplacement, chemin déplacé, liens, absence, erreur de lecture et ambiguïté doivent être distingués. Le nombre de pads audibles rendu doit être calculé sur le composite réellement construit.
- #15 possède materializePack, manifestes, chargeur desktop, CLI et conservation. #14 possède verdict et présentation d'audit. Même contrat de lecture, propriété d'un seul agent par fichier. Les corrections E09/N31/N40/N41, N86 et N77 restent ouvertes, même après réussite des tests ci-dessus.

### Contrat IA — complément à la PR #15

Le document `CONTRAT-AGENT-IA-AUDIO.md` est une bonne première interface, mais **pas encore un adaptateur implémenté**. PR #13 renvoie score cosinus/marge, famille + structure séparées, abstention et statut expérimental sans probabilité calibrée. Ne jamais convertir 0,85 de cosinus/heuristique en 85 % de confiance. La sortie doit accepter `hypothesis:null` lorsque status=review, et inclure modelId, revision, version calibration, empreinte des bytes, score brut et raison d'abstention. Les seuils de l'IA et de l'heuristique ne sont pas interchangeables. Tant que calibration indépendante/périmètre famille non qualifié : aucune classification automatique par IA. Nom = indice déclaré uniquement, pas de preuve et pas de changement arbitraire de l'hypothèse acoustique. Échec/timeout → à vérifier. Aucun son envoyé hors des machines locales autorisées, pas de jeton dans le client.

## 4. Portes de livraison

- Faire converger les branches seulement après les corrections d'interface de lecture, qualification de kit enregistré et blocage de l'écriture destructive. Tests normatifs pour les quatre contre-exemples. Réexécuter les deux anciens tests lot04 en les adaptant au contrat de qualification, avec une vraie image décodée, pas en réduisant les exigences.
- Un seul registre maître. Contrôler diff et références par SHA, pas de force-push. Qualifier Node24/26, build, Node desktop et parcours navigateur; matériel réel OG et Windows à faire avec sauvegarde et GO.
- Aucun déploiement, transfert physique, modèle téléchargé dans ce tour. Les trois branches applicatives conservent leurs propriétaires ; le laboratoire sert à donner la liste précise des raccordements à effectuer.
