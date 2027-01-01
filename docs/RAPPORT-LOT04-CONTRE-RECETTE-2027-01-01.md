# RAPPORT DE LOT 04 — Contre-recette LOT 02 + qualification drumkits (fix/qualite-conservation)

Base : d40eff9 (LOT 01–03). Docs lus : AGENTS.md @ bbd1e39 (PR #12, OP-1 OG uniquement,
jamais de format Field présenté comme compatible) et CONTRE-RECETTE-VIBE-LOT02 @ 593301f.
PR #12 non touchée (aucun composant UI de l'autre branche modifié).

## 1. Les quatre contre-exemples acoustiques — corrigés, tests rouge→vert (lot02b 7/7)

| Cas | Correction | Fichier |
|---|---|---|
| N35/N46 : DC 0,4 classé kick 0,92 | gate classifySample sur **énergie AC par canal** (DC retiré) + NaN/hors-plage → `invalide`, confiance 0 | src/services/audioAnalyzer.ts |
| E11 : opposition de phase stéréo | `peakDbByChannel` + `monoPeakDb` + `phaseCancellation` (mono < peak/8) | src/services/audioAnalyzer.ts |
| N36 : ZCR incohérent + proxy non nommé | ZCR sur le downmix mono ; **centroïde = FFT réelle** (fenêtre 8192 Hann) en Hz, invariant au taux (test 44,1k vs 96k) | src/services/audioAnalyzer.ts |
| N43 : keyword = fausse confiance 0,98 | les 11 règles KEYWORD_RULES passent à `acousticConfidence: 0`, provenance conservée dans le détail | src/services/audioAnalyzer.ts |

## 2. N76 / N77 / DK05 — qualification réelle des drumkits

- **N76** : `fabrique --check` seul ne lance plus `buildPack` — lecture des packs
  **enregistrés** uniquement (test lot04 : plus d'erreur « trop peu de sons »).
- **N77** : `audit-kits-zones.mts` durci — schéma requis, pack illisible refusé,
  chaque source décodée en WAV réel, **PCM distincts ≥ 6** (24 pads sur même PCM
  refusés), pochette avec vrai magic JPEG/PNG, rôles == pads documentés.
  Tests fixtures : pack valide passe ; 24×même PCM + faux WAV + fausse pochette +
  JSON illisible → tous refusés, exit ≠ 0.
- **DK05** : couvert par N76+N77 — audit sur fichiers enregistrés, mesures sur PCM
  décodé, aucun verdict « pro » sur noms/chemins.

## Portes

vitest **394/394** (45 fichiers) · typecheck OK · lint 0 erreur (58 warnings) ·
node --test 7/7 + 8/8 + 3/3 (lot04) · build OK · selftest 15/15.
Registre : 129 entrées, OUVERT 58, CORRIGE_CANDIDAT 42.

## Limites

- Centroïde FFT borné à 8192 échantillons (fenêtre unique) — suffisant pour la
  classification, pas pour l'analyse spectrale fine.
- Aucun score de précision ≥98 % revendiqué : objectif sur corpus humain indépendant
  (tools/eval-tri-reference.mts), pas de promesse artificielle.
- Aucun Field : tout reste au format OP-1 original (AIFF PCM mono 16 bits 44,1 kHz).
