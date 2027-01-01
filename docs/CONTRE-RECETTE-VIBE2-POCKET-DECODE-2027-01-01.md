# Contre-recette Vibe 2 — PCM validé, décodage pochettes à terminer

Révision contrôlée : `ad12bede428af883d07e6827e40dd97a75bea4b0` (PR #14). Aucune modification du stock, ni export ou transfert physique. Fixtures synthétiques uniquement, Node 24.24.0, Pillow 13.0.0 comme décodeur de référence indépendant.

## Acquis confirmés
- 42/42 Vitest ciblés réussis.
- Les cinq anciens contre-exemples passent désormais en refus, y compris le lien fichier hors racine sous Linux. Rapport et empreinte de pack préservés.
- Les trois nouveaux cas b4d88e6 sont corrigés : export SSND silencieux, FORM AIFC invalide, PNG sans IDAT. Le kit positif reste qualite, AIF exact.
- Le SHA-256 du garde `desktop/op1OriginalGuard.cjs` est identique à la PR #16 (2412ba5) : `584f45788846647cb8f8eb56178c302c98347f21c4e17012cf58093d18e8e671`. Le transfert et l'audit partagent réellement le garde OG. Le contrôle audio n'est pas à refaire.

## N77 — trois faux verts supplémentaires, limités aux pochettes

Même kit positif, mêmes sources, même AIF enregistré, seule la couverture change. Relecture via le vrai CLI, puis décodeur Pillow verify+load indépendant.

| Couverture | Audit | Pillow |
|---|---|---|
| PNG 1×1 valide | exit 0, qualite, validImage=true | exit 0 |
| RIFF WebP de 30 octets : VP8X uniquement, aucun flux image | exit 0, qualite, validImage=true | exit 1 |
| JPEG SOI/SOF/SOS + un octet de scan + EOI, flux inexploitable | exit 0, qualite, validImage=true | exit 1 |
| PNG avec CRC IHDR altéré, IDAT inchangé | exit 0, qualite, validImage=true | exit 1 |

La cause est dans `decodeJpegStructure` et `decodeWebpStructure` : les en-têtes donnent une taille, mais aucun décodeur JPEG/WebP ne lit les pixels. `decodePngStructure` décompresse et défiltre, mais ignore notamment les CRC. L'assertion « vraie image » n'est donc pas satisfaite pour les trois formats.

## Ordre de correction ciblé

Employer un décodeur maintenu qui vérifie réellement la totalité de chaque image déclarée, avec limites strictes de taille compressée, pixels, durée/mémoire, et rejet si décodeur indisponible ou image corrompue. Vérifier également l'intégrité PNG (CRC des chunks, paramètres IHDR, palette, ordre et fin), ne pas accepter VP8X seul ou un SOS avec des octets arbitraires. Tests : PNG/JPEG/WebP réels positifs, les trois nouveaux faux verts négatifs, formats/limites, aucun accès réseau ni mutation du stock. Conserver le garde OG et le contrôle AIF SHA déjà validés. Rejouer les 42 tests et les huit cas historiques. Pas de nouveau parseur artisanal pour la compression JPEG/WebP. Une incapacité à décoder doit donner « à vérifier », jamais qualite.

Harnais : `tools/audit-vibe2-cover-decode.mts` (copier dans un checkout de la PR #14 ; `node --import tsx tools/audit-vibe2-cover-decode.mts`, Python/Pillow requis, `PYTHON` personnalisable). Résultat brut : [JSON](audits/2027-01-01/vibe2-cover-decode.json).

N77 reste ouvert uniquement pour la preuve de pochette et la convergence/qualification réelle ; aucune remise en question des huit contre-exemples maintenant corrigés. Le rapport de stock 54 kits reste à rejouer après réparation, sans toucher les fichiers originaux.
