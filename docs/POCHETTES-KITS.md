# Pochettes des kits de batterie — format vendeur

Chaque kit `AZ_*` est un produit : il a une pochette. Le pack (`*.pack.json`) la
référence dans son champ `cover` (chemin relatif bibliothèque), et l'image vit
dans `03_HARDWARE/OP-1_DRUM_PATCHES/covers/`.

## Format image (vendeur)

| Élément | Valeur |
|---|---|
| Master | **PNG carré, résolution native de la source** (3000 × 3000 pour l'impression quand la source le permet ; **jamais d'upscale** au-delà de la source), sRGB, ≤ 5 Mo → `AZ_<KIT>.png` |
| Web / aperçu | **JPG 1500 × 1500 px**, qualité 90, sRGB, **≤ 300 Ko** → `AZ_<KIT>.jpg` |
| Nom de fichier | `AZ_<NOM_DU_KIT>.<ext>` (ex. `AZ_808_KIT.jpg`) — exactement le nom du kit |
| Dossier | `03_HARDWARE/OP-1_DRUM_PATCHES/covers/` (racine bibliothèque) |
| Contenu | visuel du style (pas de texte générique, pas de watermark) ; cadrage carré centré |
| `cover` dans le pack | `03_HARDWARE/OP-1_DRUM_PATCHES/covers/AZ_<KIT>.jpg` (le JPG web suffit) |

## Source des images (Drive)

Les images arrivent **déjà renommées** (`AZ_<KIT>.jpg`) dans le dossier Drive
`OP-1_DRUM_PATCHES_COVERS` (Google Drive « Mon Drive » ; chemin surchargeable
via `RESONANCE_COVERS_DRIVE`). Synchronisation : bouton **OUTILS →
« Synchroniser les pochettes (Drive → bibliothèque) »** — ou en CLI
`npx electron tools/sync-pochettes.cjs <libRoot> [srcDir]`. Chaque image est
convertie au format vendeur ci-dessus et copiée dans `covers/` ; puis
« Fabriquer + vérifier les packs batterie » met à jour les champs `cover`.
Les pochettes dont le nom ne correspond à aucun kit sont installées quand
même et listées dans `covers/POCHETTES-A-GENERER.md` (section « sans kit »).

## Côté outil
- Fabrique : si `covers/AZ_<KIT>.jpg` existe, le pack généré pointe dessus
  automatiquement (`cover`). `--covers-list` écrit la **liste des images à générer**
  (`covers/POCHETTES-A-GENERER.md`) : un kit par ligne, statut présente/manquante.
- App : onglet Packs → bouton « Pochette » par pack (ajoute/remplace l'image,
  copiée dans `covers/`, et réécrit le champ `cover` du `.pack.json`).

## Liste à générer
Voir `covers/POCHETTES-A-GENERER.md` dans la bibliothèque (généré par
`fabrique-pack-batterie.mts --covers-list`) : les 40 kits de la gamme actuelle.
