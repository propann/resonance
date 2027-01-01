# RESONANCE — assistant audio local unifié

## Vision et parcours

Une seule bibliothèque, une seule sélection, un seul explorateur, un seul index de provenance. Le moteur écoute les fichiers **autorisés localement**, mesure le signal, classe et propose, aide à trouver des sons, préparer des one-shots et assembler les kits. L'assistant n'est pas un générateur de morceaux, ne télécharge pas de samples tiers, ne devient pas un deuxième trieur ni une seconde gestion de fichiers. L'interface Signal Lab reste : explorer à gauche, éditer/écouter au centre, résultats et packs à droite. Pas de fenêtre IA concurrente. Le bouton « Analyser / proposer » rend le résultat visible, réversible et auditionnable.

Chaîne : source immuable → lecture bornée/confinée + SHA du fichier exact → PCM décodé + empreinte canonique → DSP (silence, durée, attaque, spectre, tonalité/BPM seulement prouvés) → CLAP2 local et modèle épinglé → proposition avec abstention et raisons → écoute / revue humaine → édition/découpe existante → proposition de kit → studio existant → matérialisation OG réelle + contrôle qualité et réserve → publication/transport après confirmation. Toute mutation vit dans la chaîne de conservation existante, séparée du moteur d'écoute.

## Lots parallèles et critères de preuve

| Lot | Périmètre | Critère avant raccordement |
|---|---|---|
| A0 : sûreté du moteur | PR #17, Vibe 1, N88–N92 | Pas d'écrasement source/cache/rapport ; lecture bornée confinée ; corpus unique et dédupliqué PCM ; même tête CPU/GPU avec provenance. 98 % **par famille** sur corpus indépendant écouté est un objectif, pas un score acquis. |
| A1 : recherche texte | Vibe 1 après A0 | Encoder texte FR/EN (traduction locale ou prompts FR/EN vérifiés), même espace CLAP2 que l'audio, ranking de proximité cosinus, score distinct d'une probabilité ; aucune recherche réseau. Test intention (kick sec / pad sombre / cymbale) sur corpus autorisé et humain. |
| A2 : recherche voisins | Lot séparé, carte timbrale 3D | Référence SHA actuelle, topK local, modèle/révision/taxonomie identiques, vecteurs finis; voisinage par score, pas un classement automatique. Écoute avec relecture de source; aucune coordonnée inventée. Carte physique conserve axes et unités ; projection sémantique optionnelle séparée, versionnée, avec légende et stabilité de projection. |
| A3 : duplicats | Vibe 1 / conservation | SHA des bytes exacts et empreinte PCM normalisée pour exacts, quasi-doublons par spectre/embedding/alignement. Groupes de révision, jamais suppression ou déplacement automatique; dérives temporelles et variantes légitimes en vérification. |
| A4 : découpe | Lot séparé slicer | Détecter attaques et silences, distinguer mesures et suggestions. Préécoute et édition des bornes en trames; préserver pitch, durée, fréquence, canaux et dynamique. Plan d'abord, export dérivé explicite et exclusif SHA parent/trame début-fin; ne pas modifier la source, ne pas couper arbitrairement une boucle. |
| A5 : kits et remplacements | Ce lot | Layout OG existant 24 pads, six ancrages d'abord, aucun clone de PCM, budget naturel 12 s / 2,5 s max par pad, proposer alternatives distinctes. Si un rôle manque, le dire. Style = intention utilisateur, pas attribution automatique. Raccordement aux 50 signatures AZ et édition centrale uniquement une fois source vérifiée. |
| A6 : contrôle qualité | Vibe 2, PR #14 | AIF réellement enregistré vs recette, format OG, PCM, marqueurs, source/PCM distincts, niveau et dynamique, 24 pads, rôles cohérents, pochette PNG/JPEG/WebP décodée et format strict. Audition réelle requise pour « pro ». |
| A7 : orchestration/recette | Après convergence | Un seul processus local partagé (GPU ou CPU), file de travail bornée, annuler/reprendre, cache versionné, pas d'index global prédécodé ni chargement de 106k PCM en RAM. Boutons contextuels recherche/voisins/tri/découpe/kit et vue de résultat commune. Recette avec stock sur copie, conservation et OP-1 original, mesures physiques distinctes. |

Les lots utilisent le contrat déjà proposé par PR17, sans inventer d'API parallèle ; au raccordement, remplacer l'objet de transfert temporaire par le schéma canonique (source SHA et PCM segment, label humain ou proposition IA, provenance de modèle/révision/poids/taxonomie, statut de validation, mesures et région). Un score cosinus n'est pas une confiance. Ne jamais présenter comme classé correctement un fichier simplement parce qu'il est proche d'une autre famille.

## Première brique A5 livrée dans cette PR

`src/services/assistantKitProposal.ts` est une fonction pure et son CLI `tools/propose-assistant-kit.mts` lit **uniquement un manifeste JSON explicitement fourni** (4 Mio maximum) et rend un plan sur stdout. Aucun fichier audio n'est ouvert, aucun kit n'est matérialisé, transféré, écrit ou déclaré « Pro ». Il ne traite que les candidats préparés par une étape d'analyse vérifiée (pas les noms).

- Réutilise `OP1_DEFAULT_CATEGORIES`, `ROLE_PADS`, `FACTORY_STYLES` : pas de nouvelle convention. Label de charleston ouvert/fermé explicite, loop prévu au dernier pad ; multi-son doit passer par le slicer. Pas de repli arbitraire.
- Trames source, SHA fichier et SHA PCM de la tranche, structure et famille suggérées, signal AC mono mesuré ; modèle identifié par révision/poids/taxonomie ; les entrées contradictoires ou les formats inconnus de ce contrat sont à revoir. Les empreintes doivent être recalculées avant toute matérialisation : ce service n'atteste pas leur vérité.
- Sélection des six ancrages puis autres pads, classement preuve humaine puis proximité de la même requête et durée, unicité PCM, budget 12 s sans accélérer/rééchantillonner/rogner un son. 2,5 s max par candidate, conformément au composite existant. Priorité à la complétude sans duplication. Jusqu'à trois remplacements distincts, même rôle, respectant le budget même après échange. Une place vide ou ambiguë est explicite et ne s'exporte pas.
- Les 50 noms de style existants sont des intentions de recherche ; le lot ne prétend pas disposer d'un classifieur de genres ou d'une recette stylistique pour les 50 signatures. Les futures candidates du modèle devront provenir de la requête textuelle et de la sélection utilisateur, puis la recette de style devra être raccordée à la convention existante. Pas de promesse de qualité professionnelle sur la seule similarité.

Exemple de commande de recette (manifest synthétique produit par les tests) :

```sh
npx tsx tools/propose-assistant-kit.mts --input index.json
npx vitest run src/services/assistantKitProposal.test.ts
```

Entrée V1 : `schemaVersion:1`, `factoryStyle` (clé exacte du catalogue), `queryId` facultatif, `modelScope` (model/revision/weightsSha256/taxonomy) si proposition modèle, `candidates` (4096 max). Chaque tranche fournit source relative, SHA conteneur et PCM canonique, trames source/échantillonnage/bornes, monoAcPeak, famille, structure, hat éventuel, evidence = human ou model-proposal, scope modèle si applicable, similarity/queryId facultatifs. Sortie : 24 pads, candidats ou null, raisons et alternatives, durée en trames estimée, manques, doublons/erreurs, mode review-only. Ne jamais interpréter ce JSON comme un pack OP-1 ou un droit de modifier la bibliothèque.

## Règles opérationnelles

Les originaux et leurs licences sont conservés ; seules sources autorisées et signaux synthétiques de mesure dans les recettes, aucun morceau tiers récupéré ou imité. Les poids, fichiers audio et chemins personnels ne sont pas publiés. Aucun accès à OP-1 réel, aucune purge, aucun rangement automatique avant sauvegarde, qualification et validation de l'opérateur. PR #17 est pilote expérimental, PR #14 qualifie les kits et PR #16 protège le transfert ; ne pas écraser leurs travaux. AGENTS.md fait foi.

Validation lot A5 : 435/435 tests Vitest (59 fichiers) sur Node 24, dont 7 nouveaux ; typecheck, lint (0 erreur, 66 avertissements historiques), build. CLI testé sur un manifeste fictif, source non ouverte et manifeste byte-identique, aucune sortie sur disque. Un kit de 24 tranches distinctes reste à revoir ; le cas budget 12 s conserve six ancrages seulement et laisse les autres vides plutôt que tronquer. Modèle et PCM non qualifiés sur le stock réel. Application et import interactif des propositions à raccorder après le contrat A0, pas une livraison UI complète.
