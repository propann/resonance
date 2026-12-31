# Direction artistique — Resonance SIGNAL LAB

Référentiel opérationnel pour les deux agents. La charte de référence est
[`DIRECTION-ARTISTIQUE.md`](DIRECTION-ARTISTIQUE.md) (DA-01) et le manuel
[`DESIGN-SYSTEM-SIGNAL-LAB.md`](DESIGN-SYSTEM-SIGNAL-LAB.md) ; ce fichier
résume ce qui est **appliqué dans le code** depuis le 2026-12-31 (lots
UI-01 → UI-06) et la mesure passe par `tools/audit-visuel.mjs` (tailles,
contrastes) et `tools/audit-couleurs.mjs` (inventaire chromatique réel),
plus `tools/capture-ecran.mjs` (capture CDP + inventaire DOM).

## Le style

**SIGNAL LAB — l'instrument de bureau** : coque ivoire/graphite claire,
écran de mesure sombre pour le signal, accents bleu/vert/orange à rôle
fixe. Un outil calme au repos, expressif dès qu'il travaille. Pas de
halo, pas de dégradé décoratif, pas de police pixel.

## Où sont les couleurs

Toutes dans `src/index.css`, bloc `:root` — **aucun hex dispersé** dans
les composants. Une couleur nouvelle nécessite un rôle (DS §2). Dans le
DOM : classes Tailwind shorthand `bg-(--token)`, `text-(--token)`,
alpha via `/20` (color-mix). Dans un **canvas** : couleurs réelles en
hex (le contexte 2D ne résout pas `var()`) — reprendre les tokens de
l'écran de mesure.

## Surfaces (atelier clair)

`--paper #F5F2E9` fond · `--panel #FCFAF4` table/panneaux ·
`--rail #E9E5DB` navigation/bandeaux · `--hover #EEEAE0` ·
`--pressed #E2DED3` · `--ink #202321` texte/action primaire ·
`--text-2 #595D59` secondaire · `--text-inv #FCFAF4` sur graphite ·
`--line #C8C5BA` séparations · `--control #85877E` contours de contrôle.

## Rôles (jamais interchangeables)

| Rôle | Token | Couleur |
|---|---|---|
| Sélection, focus, interaction | `--focus` | `#005CAA` (+ `--sel #DFEDF9` en fond) |
| Réussi, vérifié | `--success` | `#127044` (+ surface `#E0F2E7`) |
| Action hardware / kits / édition | `--hw` | `#B84608` (+ surface `#FBE8D9`) |
| Attention, limite | `--warning` | `#825604` (+ surface `#F6EBD4`) |
| Erreur, destruction | `--error` | `#A22D2E` (+ surface `#F9E4E2`) |

## Familles de données (DS §2.3) — jamais des couleurs d'état

drum `--drm #155A96` · bass/808 `--bas #694B8B` · mélodique `--mel #3D6D45` ·
voix `--vox #A14F51` · fx `--fx #8A611E` · loop `--loop #496777` ·
autre `--aut #5D625C`. Le rôle (kick, snare…) reste au libellé, pas à la
couleur.

## Écran de mesure (DS §2.2) — l'îlot sombre

`--display-bg #191F21` · texte `#DAE5DF` · axes `#B2C3C0` · grille
`#394542` / repère fort `#687873` · onde `--display-signal #64D9BC` ·
playhead/marqueur `#FF9A4D` · sélection `#93C9FF` · danger `#FF9F9F`.
Les 5 palettes d'onde historiques restent des options isolées à l'analyse ;
la palette par défaut est **signal-lab** (`waveform/themes.ts`).

## Typographie

- **IBM Plex Sans** (interface) + **IBM Plex Mono** (mesures, libellés
  techniques) — embarquées dans `src/assets/fonts/` (OFL, licence incluse),
  fallback Segoe UI / Cascadia Mono.
- Plancher **10px** (marquage décoratif seul) ; métadonnées 11-12px ;
  boutons 12px semibold ; `font-pixel` = alias historique de Plex Mono.
- Chiffres tabulaires (`font-variant-numeric`) pour les valeurs.

## Composants

- Primaire : graphite `--ink` plein, texte ivoire, 1px, presse 1px max,
  transitions 100-150ms. Secondaire : panel + `--control`. Hardware : orange.
- Sélection table : bande bleue + fond `--sel`, rangée 36px, séparateur 1px.
- Focus clavier : anneau 2px `--focus`, jamais masqué.
- Pas de halo (glow), pas d'ombre dure, `prefers-reduced-motion` respecté.

## Recette d'un écran nouveau

1. Lire la section DS correspondante avant d'écrire la classe.
2. Un token existe ? On l'utilise. Sinon : rôle justifié + ajout dans
   `:root` + mention dans ce fichier.
3. `npm run typecheck && npm run lint && npm test`, puis capture
   (`tools/capture-ecran.mjs`) et audits (0 contraste sous AA).
4. La suite `node tools/tester-complet.mjs` doit rester 39/39.
