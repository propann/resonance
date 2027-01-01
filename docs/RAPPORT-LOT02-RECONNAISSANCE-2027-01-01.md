# RAPPORT DE LOT 02 — Reconnaissance acoustique (fix/qualite-conservation)

Base : b72dc57 + LOT 01 (8d9ff6e). Branche : fix/qualite-conservation. Date : 2027-01-01.

## IDs traités

| ID | Statut | Preuve | Fichiers |
|---|---|---|---|
| N35 | CORRIGÉ | classifySample : gate validité (peak < 1/32768 → `other`, confiance 0, tag `invalide`) ; test silence | src/services/audioAnalyzer.ts, lot02-acoustic.test.ts |
| N43 | CORRIGÉ | verdict par nom : type conservé mais `acousticConfidence: 0` + « non mesuré » ; test | src/services/audioAnalyzer.ts |
| E11 | CORRIGÉ | `calculateAudioMetrics` : pic et énergie sur **tous** les canaux ; test canal droit seul ≈ −6 dBFS | src/services/audioAnalyzer.ts |
| N36 | CORRIGÉ | centroïde = `zcr × sampleRate / 2` → Hz réels, invariants au taux ; test 44,1 kHz vs 96 kHz ±10 % | src/services/audioAnalyzer.ts |
| N33 | CORRIGÉ | `decodeWav` refuse blockAlign/byteRate incohérents ; test header corrompu → null | tools/wav-node.mts |
| N46 | CORRIGÉ (LOT 01) | refus DC seul (acPeak) dans machine-tri + garde classifySample | tools/machine-tri.mts, tools/safe-fs.mts |

Restent OUVERT : E12 (resampling anti-alias), E16 (taux réel 96 kHz conservé avant
traitement), N27 (hydratation : champs null, pas inventés), N34 (boucle sans BPM
prouvé), N44 (BPM depuis le nom), N45 (routage par token vendeur).

## Tests / portes

- lot02-acoustic.test.ts : 5/5
- vitest complet : 382/382 (42+1 fichiers)
- lint 0 erreur · typecheck OK · build OK · node --test 7/7 + 8/8 · selftest 15/15

## Limites / risques

- Le centroïde reste une approximation par zcr (pas de FFT) — fréquence dominante
  fiable pour les sons simples, à compléter par FFT pour le benchmark aveugle
  (tools/eval-tri-reference.mts) avant toute promesse de précision ≥98 %.
- Aucun score de précision réel revendiqué (pas de corpus humain indépendant).
