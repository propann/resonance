# Qualification indépendante des drumkits OP-1 Original — Vibe 2

> Mission : `docs/MISSION-VIBE2-QUALIFICATION-KITS-2027-01-01.md` (d49a3ee).
> Base : PR #12 `integration/studios-op1-original-2027-01-01` @ `bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6`.
> Branche : `fix/qualification-kits-vibe2` (worktree isolé — le clone principal
> appartient à Vibe 1 pendant ses lots).
> Rapport réel : `docs/RAPPORT-QUALIFICATION-KITS-VIBE2.md` (+ `.json`, kit par kit).

## 1. Ce qui a été livré

| Livrable | Fichier |
|---|---|
| Moteur de verdicts pur (sans E/S, seuils exportés) | `src/services/kitQualification.ts` |
| Outil d'audit réparé — lecture seule stricte du stock | `tools/audit-kits-zones.mts` |
| Tests rouges puis verts (fixtures 100 % synthétiques) | `src/services/kitQualification.test.ts` (23 tests) |
| Fixtures synthétiques calibrées (sinusoïdes, bruit déterministe) | `tools/kit-quali-fixtures.mts` + `tools/calibration-fixtures.mts` |
| Preuve de non-régression N77 (harnais observation) | `tools/audit-kit-verdict.mts` |
| Rapport du stock réel (54 kits, lecture seule) | `docs/RAPPORT-QUALIFICATION-KITS-VIBE2.{md,json}` |

Aucune écriture dans le stock. Aucun transfert OP-1. Aucune fusion main.
Aucun fichier de Vibe 1 modifié (`audioAnalyzer`, tri, manifestes,
`op1Pack.ts`, `fabrique-pack-batterie.mts`, desktop/IPC : réutilisés en
lecture seule uniquement).

## 2. Recette CLI — commande exacte

```bash
# Qualification complète d'une bibliothèque (lecture seule) :
npx tsx tools/audit-kits-zones.mts "C:\MaMusique" --json rapport.json --md rapport.md

# Un seul kit :
npx tsx tools/audit-kits-zones.mts "C:\MaMusique" --kit AZ_808_KIT --json rapport.json

# Preuves N77 (refus du pack factice historique) :
node --import tsx tools/audit-kit-verdict.mts          # exit 0 = refus prouvé

# Calibration des fixtures (preuve que les sons synthétiques classent
# dans les familles attendues — à relancer si une recette change) :
node --import tsx tools/calibration-fixtures.mts       # exit 0 = 24/24

# Tests de qualification :
npx vitest run src/services/kitQualification.test.ts   # 23/23
```

Versions : Node 26.14.0 · vitest 2.1.9 · TypeScript ES2022 (`npx tsc --noEmit` : 0 erreur) · eslint : 0 erreur sur le périmètre.

## 3. Codes retour

| Code | Signification |
|---|---|
| 0 | tous les kits qualifiés « qualite » |
| 2 | au moins un kit « invalide » (données non fiables) |
| 3 | aucun invalide, mais au moins un kit sous « qualite » |
| 4 | AUCUN kit trouvé — jamais un succès |
| 1 | erreur d'usage |

## 4. Les trois verdicts (jamais fusionnés)

1. **invalide** — les données ne sont pas fiables : JSON illisible, schéma
   non conforme (`validatePack` du contrat commun), chemin non confiné,
   source absente/indécodable/silencieuse, pochette déclarée corrompue
   (octets non image). Rien ne peut être dérivé de ce kit sans re-check.
2. **materialisable** — techniquement sain : 24 pads décodés, confinés,
   audio réel, matérialisation OG vérifiée (12 s mono 16 bits 44,1 kHz,
   marqueurs cohérents). La qualité artistique reste À qualifier.
3. **qualite** — matérialisable ET pré-qualification prouvée par mesures :
   six ancrages mesurés conformes (rôle prévu vs rôle mesuré, jamais le
   nom), ≥ 18 sources PCM distinctes, convention déclarée == mesurée,
   crêtes sous la cible -1 dBFS, pochette réelle. **Jamais un « conforme
   pro » automatique** : l'audition humaine reste requise
   (CONVENTION-KITS-PRO §7).

Profils : `pro` (24 distincts + ancrages), `compact` (18–23, alias
signalés), `brouillon` (en dessous), `invalide`.

## 5. Ce que le contrôle mesure (lecture seule uniquement)

- **Le pack réellement stocké** : lecture du `.pack.json` sur disque —
  N76 : jamais la fabrique, jamais un rebuild. Une copie fictive modifiée
  est refusée (test « pack corrompu » + « source modifiée »).
- **Le PCM réel** : décodage effectif (un fichier texte nommé `.wav` est
  refusé — N77), downmix, SHA-256 du fichier, empreinte PCM normalisée
  (quantification Int16 du mono, documentée dans `kitQualification.ts`).
  24 alias de même PCM sous des noms/tailles différents = 1 distinct
  mesuré, quelle que soit la déclaration.
- **Les rôles mesurés** : `measureSound` + `classifySound` du module
  partagé (réutilisation, pas de second catalogue) contre
  `PAD_SUGGESTED_FAMILY` — la convention de placement verrouillée.
- **La matérialisation OG** : `materializePack` injecté (le pipeline commun,
  sans Web Audio) — composite 12 s, marqueurs, queues coupées, silence, DC,
  crêtes par pad. Cible OG `op-1-drum-24` uniquement, **aucun Field**.
- **La pochette** : octets JPEG/PNG réels, pas seulement le nom de fichier.
- **La convention déclarée** : rôles contre `ROLE_PADS` + distinct déclaré
  contre distinct mesuré — une table mensongère est nommée.

Seuils exportés et documentés (constantes du module) : `OG_BUDGET_SEC`,
`COMPACT_MIN_DISTINCT`, `PRO_DISTINCT`, `PEAK_TARGET_DBFS`, `DC_RATIO_MAX`,
zones de niveau de départ. Tous contestables, un seul endroit.

## 6. Résultats du stock réel (lecture seule, 2027-01-01)

54 packs trouvés. **0 qualite · 51 materialisable (profil brouillon) ·
3 invalide.** Détail complet kit par kit dans `RAPPORT-QUALIFICATION-KITS-VIBE2.md`.

- **3 invalides** : `AZ_CYCDH_KIT` (13 pads sur 24), `AZ_VDX1_KIT`
  (12 pads + source absente), `AZ_VENGE_KIT` (source cymbale absente du
  disque). Ces packs ne peuvent pas être certifiés en l'état.
- **54/54 au plafond du limiteur** (crête -0,5 dBFS > cible -1 dBFS) : le
  gain stocké (+12 dB courant) sollicite le clamp — la convention demande
  de baisser le gain plutôt que de compter dessus.
- **Sources distinctes** : 13 kits seulement atteignent 24 PCM distincts ;
  38 kits portent des doublons PCM (alias). La déclaration « distinct »
  diverge de la mesure dans 41 kits.
- **Ancrages mesurés** : aucun kit ne présente 6/6 familles mesurées
  conformes aux zones attendues (max 5/6 pour 3 kits). C'est une
  observation à qualifier à l'écoute — pas une condamnation : les sons
  réels classent souvent sur la famille voisine.
- 4 kits sans pochette ; 0 pad silencieux ; 0 source écrêtée (têtes plates).

**Conclusion honnête** : le « 50/50 conforme » historique ne mesurait ni
le PCM, ni les doublons, ni les niveaux. L'état réel appelle une passe
artistique documentée (gains, diversité, ancrages) avant toute promesse
« pro » — c'est précisément le rôle du verdict « qualite à qualifier ».

## 7. Preuves N76 / N77

- **N77 fermé** : `tools/audit-kit-verdict.mts` rejoue le pack factice
  historique (24 pads → même WAV texte, fausse pochette, 19 replis) et
  obtient exit 2 + verdict invalide + causes nommées. Reproduction de
  l'état AVANT (accepté, exit 0) : base 5f1e39c, harnais d'origine.
- **N76 couvert côté qualification** : l'outil lit le fichier pack stocké
  tel quel ; « pack corrompu » et « source modifiée » (la mesure contredit
  la convention déposée → qualification invalidée) sont testés sur copies
  fictives. La séparation côté `fabrique --check` appartient à Vibe 1 :
  proposition de diff transmise via ce rapport (voir §8).

## 8. Limites et risques assumés

- Les 5 tests en échec sur la base `bbd1e39` — `audioRouting.test.ts` (3),
  `usePlayableEngine.test.tsx` (1), `AudioRecorderModal.test.tsx` (1) —
  **préexistent** sans aucune modification de Vibe 2 (vérifié sur worktree
  stashed). Ils relèvent du périmètre #12/Vibe 1, non touchés ici.
- L'empreinte PCM est sensible au taux d'échantillonnage : deux décodages
  d'un même contenu à des taux différents produisent des empreintes
  différentes (documenté — un doublon réel reste détecté via la source).
- La classification par famille mesure la dominante spectrale : un son
  placé « juste » musicalement peut classer sur la famille voisine. Le
  rapport l'étiquette observation, jamais échec sec.
- Aucune note d'écoute : la qualification artistique (verdict « qualite »)
  reste à l'audition humaine, conformément à la convention pro §7.

## 9. Proposition pour Vibe 1 (diff non appliqué, périmètre respecté)

`fabrique-pack-batterie.mts --check` devrait appeler la qualification sur
le pack stocké (ce CLI) au lieu de `buildPack` — c'est le cœur de N76.
Le diff proposé tient en : remplacer l'appel interne de construction par
`spawnSync(process.execPath, ['--import', 'tsx', 'tools/audit-kits-zones.mts',
root, '--kit', name])` et remonter le code retour. À intégrer par Vibe 1
ou Dot, jamais depuis cette branche.
