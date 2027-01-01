# CONTRAT AGENT IA AUDIO — Resonance

> Les règles de rangement, de noms, de kits et de patchs sont dans [CONVENTION.md](../CONVENTION.md). Ce contrat dit seulement comment l'agent répond.

Statut : **contrat stable v1** — adopté indépendamment des recherches GPU en cours.
L'outil doit rester pleinement fonctionnel sans agent : le contrat est une brique
facultative qui se branche sur un arbitrage qui existe déjà.

Interlocuteurs : le moteur de tri (`tools/machine-tri.mts` + `src/services/audioAnalyzer.ts`)
et l'agent IA audio (modèle local ou distant, entraînement en cours).

---

## 1. Principe fondateur (N43)

> **Un nom de fichier n'est pas une preuve acoustique.**

Le classement d'un son ne se fait que sur des preuves mesurées sur les octets :
courbe, spectre, enveloppe, durée, boucle. Le nom est un *indice déclaré*, jamais
une preuve. Quand les indices se contredisent ou que la confiance est insuffisante,
la décision est **« À vérifier »** — pas un classement automatique.

Corollaire testé (`src/services/conservation-regression.test.ts`, describe N43) :
**le même PCM sous deux noms différents reçoit la MÊME décision**. Ce test est
la non-régression minimale de ce contrat : toute implémentation de l'agent doit
le laisser passer.

## 2. Ce que le moteur fournit à l'agent (entrée)

| Champ | Type | Rôle |
| --- | --- | --- |
| `pcm` | `Float32Array[]` (canaux) | signal décodé, normalisé en amplitude [-1, 1] |
| `sampleRate` / `duration` | `number` | contexte temporel |
| `sha256` | `string` (64 hex) | **identité du son** — c'est la seule clé stable |
| `relPath` / `sizeBytes` | `string` / `number` | provenance, jamais preuve |
| `metrics` | `spectralCentroid`, `zeroCrossingRate`, `dynamicRangeDb`, `rmsDb`, `peakDb`, `sustainFactor`… | mesures déjà calculées par `audioAnalyzer` — l'agent ne les recalcule pas |
| `curve` | `CurveVerdict \| undefined` | verdict heuristique existant (`classifyDrumByCurve`), confiance incluse |
| `declared` | `SampleType \| undefined` | type suggéré par le nom (`declaredTypeFromName`) — **poids de rumeur, pas de preuve** |
| `loopMeasured` | `boolean` | boucle détectée par mesure, pas par nom |

L'agent n'a **jamais** besoin du chemin absolu ni du stock réel : il travaille sur
des octets et des mesures. Aucune bibliothèque n'est exposée.

## 3. Ce que l'agent rend (sortie)

```ts
interface AudioAgentVerdict {
  /** Hypothèse acoustique — valeurs de SampleType uniquement. */
  hypothesis: SampleType;
  /** Confiance CALIBRÉE dans [0, 1] — voir §4. */
  confidence: number;
  /** Preuves acoustiques lisibles par un humain (ex. « attaque 2 ms, sub 48 Hz »). */
  evidence: string[];
  /** 'classify' = preuve suffisante ; 'review' = doute → À vérifier. */
  status: 'classify' | 'review';
  /** Tags stylistiques facultatifs (genre, famille drumkit, rôle). */
  tags?: string[];
}
```

Règles de sortie :

- `status: 'review'` (ou absence de verdict, erreur, timeout) ⇒ le moteur
  inscrit le fichier en **« À vérifier »** avec la raison ; **aucun déplacement**.
- L'agent **propose**, le moteur **décide** : l'agent ne déplace, ne renomme ni
  ne supprime rien. Toute mutation passe par les transactions vérifiées du moteur
  (SHA-256, bail de mutation — voir E09).
- Un verdict sans `evidence` acoustique (preuve uniquement nominale) est refusé.

## 4. Calibration de la confiance

Sans calibration documentée, une « confiance » n'est qu'un décor. Exigences :

1. **Déterminisme** : mêmes octets ⇒ même verdict (même hypothèse, même confiance
   à ±0.02). Deux exécutions successives ne doivent pas diverger.
2. **Indépendance au nom** : renommer le fichier ne change pas le verdict.
   (`confidence(PCM) ≠ f(fileName)`).
3. **Seuils alignés sur le moteur** : dans la famille drums, la corroboration
   moteur exige `curve.confidence ≥ 0.85` ; l'agent se calibre sur le même repère :
   - `confidence ≥ 0.85` et concordance des indices → `classify` ;
   - indices contradictoires, ou `0.5 ≤ confidence < 0.85` → `review` ;
   - `confidence < 0.5` → pas d'hypothèse (`review` sans `hypothesis` fermée).
4. **Jeu de fixtures partagé** : l'agent est livré avec les fixtures du harnais
   (`tools/audit-vibe-lots03-04.mts` — kick/vocal même PCM) et rend exactement
   les verdicts attendus dessus.

## 5. Arbitrage final (implémenté dans le moteur)

L'agent est une voix parmi trois ; l'arbitrage reste dans `machine-tri` :

| Courbe moteur | Nom déclaré | Agent | Décision |
| --- | --- | --- | --- |
| kick (0.92) | « kick » | kick ≥ 0.85 | kick (corroboré) |
| kick (0.92) | « vocal » | kick | **À vérifier** (contradiction) |
| aucun | « vocal » | vocal ≥ 0.85 | vocal (preuve agent, nom corrobore) |
| aucun | aucun | review / absent | **À vérifier** |

La contradiction n'est jamais tranchée au hasard : elle se voit.

## 6. Garanties exigées de l'agent

- **Lecture seule** sur la bibliothèque ; aucune écriture disque.
- **Disponibilité dégradée** : agent absent ou en échec ⇒ l'outil fonctionne
  comme aujourd'hui (corroboration heuristique boucle/durée/courbe). Le
  contrat ne crée aucune dépendance bloquante.
- **Coût borné** : le verdict doit arriver en temps borné ; au-delà, le moteur
  classe « À vérifier » et continue (jamais de file bloquée sur l'agent).
- **Exécution hors poste opérateur** : l'agent tourne où l'opérateur le décide
  (GPU distant, modèle local) ; le moteur ne sait faire que des appels vers
  l'adaptateur ci-dessous.

## 7. Point de branchement (implémentation future)

```ts
// src/services/audioAgentAdapter.ts — à écrire quand l'agent sera prêt.
export interface AudioAgentAdapter {
  /** Doit être pur, borné en temps, et rendre undefined en cas de doute. */
  verdict(input: AgentInput): Promise<AudioAgentVerdict | undefined>;
}
```

Le moteur appelle l'adaptateur dans le bloc de corroboration de `machine-tri`
(entre la passe GENERIC et la décision finale), toujours **après** les mesures,
et applique la matrice du §5. Le test N43 existant reste la porte de non-régression.

## 8. Ce que ce contrat ne couvre pas

- L'entraînement du modèle, le choix GPU et le transport réseau (périmètre de
  l'agent IA audio, recherches en cours).
- Le classement des kits drum (rôles/pads) — périmètre de l'audit kits (PR dédiée).
- La génération/création de sons — périmètre des outils de fabrication.
