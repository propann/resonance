# Contre-recette Vibe 2 et reprise du tri — 01/01/2027

PR #14 `4b07c02b1e2e88d0f57133526ca521b224982da3`, PR #7 `bae9617336701677b1afe7aec806d54073deb226`. Contrôles indépendants, 100 % répertoires jetables et signaux de mesure artificiels (sinus isolés, bruit déterministe). Aucun accès au stock réel, aucun transfert OP-1, aucun changement des branches d'implémentation.

## 1. Avancée importante Vibe 2

L'agent rapporte un audit réel en lecture seule de **54 kits : 0 qualité, 51 matérialisables, 3 invalides**. 54 au plafond -0,5 dBFS contre cible -1 dBFS ; 13 seulement avec 24 PCM distincts, 41 écarts de convention. [PR #14](https://github.com/propann/resonance/pull/14), rapport de l'agent : non reproduit sur le stock privé. Le nouveau moteur sépare les trois verdicts, un progrès très utile. La calibration artificielle 24/24 a été rejouée avec succès ici. Ne pas confondre calibration synthétique, pré-qualification technique et écoute artistique.

## 2. Cinq contre-exemples PR #14 (mesurés)

| ID | Fixture / observation | Critère de sortie |
|---|---|---|
| N77 | 24 sources de mesure, JPEG réduit à 20 octets sans image ni EOI; aucun AIF présent. Exit 0, « qualite », profil pro, coverValid=true. | Décoder complètement l'image avec un parseur borné, dimensions non nulles; refuser fichier tronqué. Distinguer « recette matérialisable en mémoire » de « AIF livré qualifié ». Vérifier le fichier AIF enregistré, format OG 16 bits mono 44,1 kHz ≤12 s, marqueurs et correspondance à la recette; ne pas prétendre avoir testé un export absent. |
| N37 / N77 | Une source est un lien symbolique vers un WAV dans un second dossier temporaire hors racine. Exit 0, qualite/pro : `confined` n'effectue qu'un test lexical. | Confinement réel de tous composants, pack, sources, pochettes, conventions et éventuels AIF ; refus liens/jonctions hors racine, pas de réouverture non vérifiée. |
| N77 | Nom du pack interne + nom de la convention différents du nom du fichier. Exit 0, aucune divergence détectée. | Identité explicite unique, convention sélectionnée par nom exact, pas de repli sur premier kit. Comparer les rôles embarqués ET sidecar. |
| N77 | Premier élément pads=null : exit 1, TypeError à pad.source, aucun rapport. | Schéma invalidé avant toute itération et lecture; rapport invalide par kit, autres kits toujours contrôlés. |
| N86 (nouveau P0) | `--json` pointe sur le .pack.json de la fixture : exit 0 et le pack est remplacé par le rapport, SHA différent. | Sortie explicite hors stock (ou périmètre rapports strict distinct), revue chemin réel, refus fichier existant par défaut, écriture exclusive et atomique; aucun écrasement de source/pack/index, même via alias, --md idem. |

Les tests actuels utilisent eux-mêmes un faux JPEG de 20 octets comme fixture « verte ». C'est la cause du premier faux verdict. N77 reste ouvert ; les progrès de validation doivent être conservés. Une lecture seule ne doit pas pouvoir détruire un pack avec un chemin de rapport mal choisi.

## 3. Reprise et intégrité PR #7 (mesurées)

| ID | Résultat indépendant | Verdict |
|---|---|---|
| N40 | Interruption injectée exactement avant l'ouverture du journal (exit 77). Original SHA intact, sortie orpheline, lock reste. Rejeu verrouillé exit 1; après retrait du seul lock de l'enfant fictif terminé, doublon numérique et exit 1, aucun journal. | Non résolu sur cette fenêtre. L'idempotence d'une sortie déjà journalisée ne résout pas la sortie sans journal. |
| N41 | Interruption après remplacement snapshot, avant retrait journal (exit 78). Snapshot contient 1 fichier existant, lecteur renderer réel sur pont simulé en présente 2, dont fichier supprimé. | Non résolu. Checkpoint durable avec génération ou séquence et tombstones, pas de résurrection. |
| N38 | Modification d'un fichier journalisé échantillonné détectée, exit 1, 1 empreinte vérifiée / 1 écart. Puis deux fichiers, second modifié non échantillonné (--per-family 1) : exit 0, 1 empreinte / 0 écart. | Progression réelle, mais contrôle d'intégrité exhaustif séparé du sondage acoustique toujours absent. Contrôler aussi fichiers manquants/orphelins et entrées sans hash. |
| N37 | Lien sur dossier ancêtre 01_ONE_SHOTS vers dossier frère fictif; le vérificateur examine 1 fichier hors périmètre et sort 0. | Non résolu. lstat sur dossier final ne suffit pas. |
| N28 | --rebuild-manifest produit deux entrées dont 00_RECEPTION/incoming.wav, distinct du périmètre canonique renderer désormais limité à 01_ONE_SHOTS/02_LOOPS. | Partiel : même liste canonique côté CLI et UI, réserves préservées hors index actif. |

**Architecture de reprise minimale :** ne jamais retirer le master ; sortir un dérivé dans staging, vérifier bytes+format, enregistrer une intention durable (identifiant/sha/chemins), publier, journaliser le commit, puis checkpoint du journal dans le snapshot. Rejouer chaque état, refuser toute mutation ambiguë et conserver les deux fichiers. Verrou à propriétaire identifié, ne jamais retirer un verrou de production sur simple ancienneté. Énumérer preuves et erreurs avant toute purge. Pas de nouvelle base de données obligatoire.

## 4. Missions indépendantes

- Vibe 2 : N86 + N77 + confinement de ses propres lectures. Ne pas intervenir dans fabrique ou tri. Fixture vraie image 1x1 ou miniature, fichiers d'export réellement vérifiés; rapport stock recalculé seulement après tests verts, lecture seule et sortie séparée.
- Vibe 1 / agent conservation : N28, N37, N38, N40, N41 avec preuve des fenêtres de reprise. Maintenir les corrections N30/N31/E06/E09 déjà confiées. Une seule implémentation active par fichier, coordination de l'index commun.
- Agent IA : PR #13 indépendante, ne pas qualifier par simple nom, mesurer sur copies autorisées.
- PR #14 signale cinq échecs préexistants sur #12 (audioRouting, usePlayableEngine, AudioRecorderModal). À reproduire dans le même OS et runtime avant fusion; non vérifiés ici. Ne pas attribuer automatiquement ces cinq échecs à Vibe 2.

## 5. Rejouer

Le harnais est observationnel (exit 0 = contre-exemples reproduits). Copier le fichier correspondant dans le worktree exact mentionné en tête. Exécuter avec `node --import tsx tools/audit-vibe2-counter.mts` ou `node --import tsx tools/audit-vibe1-reprise.mts`. Les tests normatifs inverses vont dans les branches correctives.

Dans notre environnement Node 24.24.0, l'installation npm ci a échoué pendant le téléchargement des archives (intégrité/cache); on n'a pas relancé Vitest/tsc/build. Les deux harnais et le calibrage ont réellement tourné avec le chargeur Node local fourni `tools/audit-node-loader.mjs`, qui résout les imports locaux extensionless et marque quelques imports purement de type de sample.ts ; aucun changement de logique du code audité. Commande de secours :

```bash
AUDIT_NODE_LOADER="$PWD/tools/audit-node-loader.mjs" node --import ./tools/audit-node-loader.mjs tools/audit-vibe2-counter.mts
```

Même commande pour le harnais de reprise sur PR #7. Le chargeur sert uniquement aux outils historiques, jamais au packaging.

Preuves : [Vibe2 JSON](audits/2027-01-01/vibe2-pr14-counter.json) · [reprise JSON](audits/2027-01-01/vibe1-reprise.json).
