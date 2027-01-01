# Candidat commun assistant audio — 01/01/2027

Base `38a6ca96c2894ac3426eb5d774191266331f5c10` (PR16). Trois lots parallèles de même base, réunis sans conflit en laboratoire :

| Lot | PR et SHA | Résultat indépendant |
|---|---|---|
| A2 | #18 `dcef5d838a3de9b62973864ff5e9eb9cab3b40c2` | 434 tests ; import d'index pilote, voisins, SHA source au clic, audition fraîche, carte 3D physique inchangée, anneaux voisins ; Chromium synthétique. |
| A5 | #19 `8650d153337646cda828b365754da73d59d42f29` | 435 tests ; proposition de kit 24 pads et jusqu'à 3 substituts par pad, aucun clone, budget naturel, CLI stdout seul. |
| A4 | #20 `8a93f5bde2f9770371faf6337034c5e90e619429` | 434 tests ; studio/CLI partagent détecteur de transitoires, exports dérivés float32 avec provenance, source préservée; recette UI et CLI. |

### Recette transversale
`assistantWorkflow.test.ts` : même signal synthétique, trois transitoires identifiés en trames exactes. Attribution humaine explicite des trois tranches aux familles kick/snare/clap : kit proposé pads 1/4/6, source SHA inchangée. Un véritable signal stéréo antiphase fournit trois régions de découpe mais est refusé pour le kit mono OG. La même chaîne ne confond donc pas fichier découpable et pad exportable.

Suite intégrée : 448 tests / 64 fichiers (Node 24), 0 erreur TypeScript, lint 0 erreur (67 avertissements), build OK. Les recettes Chromium/CLI par lot restent documentées ; pas de recette native ni de nouvel essai du matériel.

### Contrat de raccordement restant à terminer
- Les vecteurs importés de A2 sont explicitement pilotes, pas un cache CLAP2, aucune classification. Leur identité inclut modèle/révision/prétraitement/taxonomie/dimension ; le contrat réel A0 doit en plus épingler SHA des poids et identité de tête.
- A4 fournit origine en trames et SHA des dérivés/per-channel PCM. A5 exige SHA du **même segment canonique** et mesure AC mono, famille/structure validées ou proposées, modèle identifié. Canoniser et relire le même PCM avant adaptation ; ne pas assimiler SHA conteneur, SHA des canaux et SHA canonique du segment. Le test transversal utilise des identités synthétiques, pas un nouvel algorithme canonique de production.
- A5 rend des propositions, pas un pack joué. Importer plan dans le studio existant après relecture de chaque source et approbation de l'utilisateur, puis matérialiser le kit avec le renderer OG existant. Ne pas introduire un second schéma persistant de pack ni un deuxième index.
- PR17 non intégrée : N88–N92 restant à corriger, précision de propositions familiales 95 % sur 40 acceptées. A0/A1 recherche texte et A3 dédup/quasi-doublons à finaliser sur données autorisées, A6 contrôle des kits PR14 (format strict encore en revue), PR15 conservation en attente de reprise. Aucune classification automatique ni garantie pro.
- Le master de référence reste sur disque local, l'assistant n'acquiert pas de contenu tiers et ne peut pas écraser de source. L'assistant n'active aucune mutation matérielle ou de production.

Ce candidat réunit des blocs de code en PR de travail, **pas main ni déploiement**. Garder les trois PR d'origine jusqu'à la preuve d'intégration finale. Feuille de route [A0–A7](ASSISTANT-AUDIO-RESONANCE-2027-01-01.md).
