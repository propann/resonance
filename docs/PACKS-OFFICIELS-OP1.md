# Packs officiels OP-1 — étude des formats pour la fabrication

> **Archive.** Ce document décrit surtout le format **OP-1 Field**, que le projet lit mais ne fabrique pas. Pour fabriquer un patch OP-1 original : [CONVENTION.md §5](../CONVENTION.md).

> 2026-12-31, dossiers `Bureau\op-1 sond kit` et `Téléchargements`.
> Matière étudiée : **aeoner synth patches for OP-1 Field** (25 .aif),
> **snapspack** (24 .wav), pack vendeur Reggae (172 sons, intégré).
> `CARTOON SAMPLES.7z` (951 Mo) : **corrompu à la source** (1 305 erreurs
> CRC dans un bloc solide, tout meurt après le premier rar) — à
> retélécharger.

## 1. Le format synth patch OP-1 Field (aeoner) — la découverte clé

Chaque patch sampler est un **AIFF** avec exactement :

```
FVER (4 o) | COMM (64 o) | APPL (1 028 o) | SSND (1 058 392 o)
```

- **Audio** : 2 canaux, 16 bits, 44 100 Hz, **exactement 6,00 s**
  (SSND = 1 058 392 o = 6 s × 44 100 × 2 ch × 2 o − 8 o d'en-tête).
  → le budget mémoire d'un patch sampler Field = 6,00 s stéréo, pas 12 s.
- **Chunk APPL** : signature 4 octets `op-1`, puis un **JSON** :
  le contenu réel du patch.

### Schéma JSON complet (dump intégral de « celestial arkestra.aif »)

```json
{
  "adsr": [4096, 10746, 32767, 2064, 4000, 64, 4000, 18021],
  "base_freq": 261.625375,
  "fade": 0,
  "fx_active": true,
  "fx_params": [32345, 0, 11252, 26623, 0, 0, 0, 0],
  "fx_type": "mother",
  "knobs": [0, 0, 27377, 27377, 12000, 0, 0, 18450],
  "lfo_active": true,
  "lfo_params": [6150, 963, 3921, 16000, 0, 0, 0, 0],
  "lfo_type": "tremolo",
  "mtime": 1669750500.0,
  "name": "celestia",
  "octave": 0,
  "stereo": true,
  "synth_version": 3,
  "type": "sampler"
}
```

Lecture pour notre chaîne de fabrication :

| Champ | Rôle | Règle |
|---|---|---|
| `type` | moteur cible | `"sampler"` ici ; les autres moteurs synth ont leurs propres jeux |
| `synth_version` | version du schéma | 3 dans ce pack |
| `base_freq` | hauteur de référence de l'échantillon | 261,625375 = C4 exact — **la note mesurée doit y aller** |
| `knobs[8]` | positions des encodeurs | entiers **0..32 767** (15 bits) |
| `adsr[8]` | enveloppe | 8 segments, même plage 0..32 767 |
| `fx_*`, `lfo_*` | effets et modulation | 8 paramètres, `fx_type`/`lfo_type` nomment le moteur (`mother`, `tremolo`, …) |
| `name` | nom affiché sur la machine | court, lisible |
| `octave`, `stereo`, `fade` | état | octaves relatives au clavier |
| `mtime` | horodatage | epoch en secondes (float) |

**Parallèle avec nos drum patches** : le studio kits écrit déjà le chunk
`op-1 drum snapshot` (positions 0..4095) dans ses .aif. Le synth patch
utilise la même idée — un chunk `APPL` signé `op-1` portant du JSON — avec
la plage 0..32 767 et le budget **6,00 s stéréo**.

**Le Studio Synth est livré** (2027-01-01) : `src/services/op1SynthPatch.ts`
encode et relit exactement ce format (AIFC `sowt`, 264 596 frames, JSON
complété d'espaces à 1 024 octets), la fenêtre « Pack synthèse »
(`SynthKitBuilderModal`, trois colonnes) mesure la note du son choisi
(`base_freq`), cale l'audio au budget et fabrique le .aif ; l'envoi
machine écrit dans `synth/` via le pont. Les 25 patches aeoner servent
de vérification : 25/25 relus par le parseur, et un patch fabriqué fait
exactement 1 059 532 octets comme eux.

## 2. snapspack — conventions d'un pack de samples instrumental

- 24 WAV **stéréo 44,1 kHz 16 bits**, noms MAJUSCULES libres.
- **Note dans le nom** quand la hauteur compte : `DRAGSPEL A2.wav`,
  `DRAGSPEL G3.wav`, `SKOGSFIOL C4.wav`, `SKOGSFIOL F3.wav` — la note
  réelle du son, pas une étiquette de marketing.
- Chunk **bext** (WAV broadcast) : originator `Logic Pro X` — les packs
  soignés portent leur provenance dans le fichier.

## 3. Pack vendeur Reggae — le contre-exemple (intégré)

172 sons (142 wav, 27 mp3, 3 aif) : mono, mélange 44,1/22,05/11,025 kHz,
8 et 16 bits, noms libres avec doublons `(1)`, `(2)`, aucun document.
C'est ce que notre curateur existe pour corriger : analyse → convention
`AZ_…` → famille → mesure. Ingestion faite par la porte `00_RECEPTION`
le 31/12 au soir (tri automatique, réception vidée).

## 4. Ce que ça change pour la fabrication

1. Le **budget synth sampler = 6,00 s** : stéréo sur Field, **mono sur
   l'OP-1 original**, notre cible (le drum reste 12,00 s).
2. Le schéma JSON ci-dessus sert à **lire** les patchs Field, jamais à en
   fabriquer. L'original utilise `synth_version: 1` (`op1og.ts`).
3. `base_freq` doit venir de **notre mesure de hauteur** (comme
   `op1KitPlacement` mesure avant de placer).
4. Les valeurs vivent en **0..32 767** — aucune valeur inventée. Les
   positions du drum sont une autre échelle (`× 12,0 / 2³¹`).

## 5. Intégration faite

- `03_HARDWARE/OP-1_SYNTH_PATCHES/aeoner/` : les 25 patches (référence
  du format + matière première pour la machine).
- `00_RECEPTION/Snaps pack officiel/` : les 24 wav (ingestion standard).
- Les 22 pochettes Gemini + `les.png` restent sur le bureau : ce sont les
  visuels de la DA (cf. `DA-POCHETTES-AZ.md`) — pas de copie dans le dépôt.
