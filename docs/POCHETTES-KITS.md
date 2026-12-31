# Pochettes des kits de batterie — format vendeur

Chaque kit `AZ_*` est un produit : il a une pochette. Le pack (`*.pack.json`) la
référence dans son champ `cover` (chemin relatif bibliothèque), et l'image vit
dans `03_HARDWARE/OP-1_DRUM_PATCHES/covers/`.

## Format image (vendeur)

| Élément | Valeur |
|---|---|
| Master | **PNG carré 2048–3000 px** (3000 × 3000 recommandé quand la source le permet ; ne jamais upscale au-delà de la source si ça dépasse 5 Mo), sRGB, ≤ 5 Mo → `AZ_<KIT>.png` |
| Web / aperçu | **JPG 1500 × 1500 px**, qualité 90, sRGB, **≤ 300 Ko** → `AZ_<KIT>.jpg` |
| Nom de fichier | `AZ_<NOM_DU_KIT>.<ext>` (ex. `AZ_808_KIT.jpg`) — exactement le nom du kit |
| Dossier | `03_HARDWARE/OP-1_DRUM_PATCHES/covers/` (racine bibliothèque) |
| Contenu | visuel du style (pas de texte générique, pas de watermark) ; cadrage carré centré |
| `cover` dans le pack | `03_HARDWARE/OP-1_DRUM_PATCHES/covers/AZ_<KIT>.jpg` (le JPG web suffit) |

## Côté outil
- Fabrique : si `covers/AZ_<KIT>.jpg` existe, le pack généré pointe dessus
  automatiquement (`cover`). `--covers-list` écrit la **liste des images à générer**
  (`covers/POCHETTES-A-GENERER.md`) : un kit par ligne, statut présente/manquante.
- App : onglet Packs → bouton « Pochette » par pack (ajoute/remplace l'image,
  copiée dans `covers/`, et réécrit le champ `cover` du `.pack.json`).

## Liste à générer
Voir `covers/POCHETTES-A-GENERER.md` dans la bibliothèque (généré par
`fabrique-pack-batterie.mts --covers-list`) : les 40 kits de la gamme actuelle.
