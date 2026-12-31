# Direction artistique — Resonance

Référentiel pour les deux agents : tout nouveau composant s'y tient. La
mesure passe par `tools/audit-visuel.mjs` (tailles, contrastes) et
`tools/audit-couleurs.mjs` (inventaire chromatique de l'écran réel).

## Le style

Station de studio pixel-art sombre : fond quasi-noir, bordures fines,
accents néon francs, une seule famille typographique. Chaque couleur a un
rôle — on ne crée pas de nouveau gris.

## Typographie

- Une seule famille : **Cascadia Mono** (`font-mono` et `font-pixel` pointent
  dessus — plus de police pixel illisible depuis le 2026-12-31).
- Plancher **10px**. Contenu courant 11-12px. Le gras marque l'état actif.
- Texte courant `#EDEDEE` (blanc cassé), actif `#FFFFFF`, secondaire
  `#A6A6B5` (labels, boutons inactifs), discret `#8A8A9C` (métadonnées,
  badges de compteur). Ces quatre-là sont les seuls niveaux de texte.

## Accents — un accent = un rôle

| Rôle | Couleur |
|---|---|
| Action primaire, focus, identité Resonance | cyan `#00F0FF` |
| Moteurs, synthèse, violet de la page moteurs | violet `#A855F7` |
| Dossiers, arborescence, avertissements doux | ambre `#FFE600` |
| Succès, validation, connection | vert `#10B981` / `#34D399` |
| OP-1, hardware, packs batterie | orange `#FF7A00` |
| VU-mètres, stéréo | rose `#EC4899` |
| Danger, suppression | rouge `#FF3366` / `#EF4444` |

### Identités par type de son (ne pas fusionner)

Les types gardent leur teinte propre, dans les badges et l'arbre :
kick `#00F0FF` · 808 `#A855F7` · snare `#EF4444` · hihat `#F59E0B` ·
loop `#10B981` · lead `#3B82F6` · vocal `#EC4899` · fx `#6366F1` ·
multi `#00F0FF`.

## Fonds

Gamme acceptée de noirs : global `#0A0A0B`, panneaux `#0C0C10` →
`#141420`, profondeur `#050508`. Ne pas inventer de nouveau noir quand un
existant fait l'affaire — l'audit compte ~15 noirs distincts à l'écran,
c'est la tolérance actuelle.

## Formes

- Boutons plats, bordures 1-2px sombres (`pixel-btn`, `pixel-box`), coins
  carrés — l'esthétique « tactile hardware » du OP-1.
- Les compteurs vivent en badges bordés de la teinte de leur objet.
- Les modales : `Modal` partagé (titre, croix `aria-label="Fermer"`,
  Échap), jamais de chrome maison.

## Historique de la mesure

- 2026-12-31 : plancher 10px (126 remplacements), gris fusionnés en deux
  rôles (116 occurrences : `#A5A5B5`/`#A9A9B2`/`#9DA3B0` → `#A6A6B5`,
  `#8A8F9E`/`#8E8E98`/`#5A5A62` → `#8A8A9C`). Avant : 29 couleurs de
  texte à l'écran dont 7 gris quasi identiques.
- Règle reprise à chaque évolution d'interface : re-passer
  `audit-visuel.mjs` (rien sous 9px) et `audit-couleurs.mjs` (pas de
  nouveau gris sans rôle).
