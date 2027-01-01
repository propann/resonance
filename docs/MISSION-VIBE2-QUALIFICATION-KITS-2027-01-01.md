# Mission Vibe 2 — qualification indépendante des 50 drumkits OP-1 Original

Projet : propann/resonance. Date : 01/01/2027.
Base de travail à récupérer : integration/studios-op1-original-2027-01-01 @ bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6 (PR #12). Vérifier git fetch et lire AGENTS.md avant tout. Créer une branche dédiée fix/qualification-kits-vibe2, de manière isolée (worktree distinct si nécessaire). Ne pas intervenir dans le worktree de Vibe 1.

## Pourquoi

Le script tools/audit-kits-zones.mts a accepté comme conforme un pack de 24 pads pointant tous vers le même fichier texte .wav, une fausse image .jpg et 19 zones de repli. Le chiffre historique 50/50 ne prouve donc pas la qualité acoustique des kits réellement enregistrés. Voir audit 06 et N76/N77/DK05, ainsi que docs/CONVENTION-KITS-PRO-2027-01-01.md, docs/GAMME-KITS.md, docs/CONVENTION-KITS.md.

## Périmètre qui ne chevauche pas Vibe 1

Vibe 1 travaille sur fix/qualite-conservation (PR #7, tête d40eff9 au relevé). Il possède audioAnalyzer, analyse/tri, manifestes, libraryDedupe, op1Pack.ts, fabrique-pack-batterie.mts, desktop et IPC. Ne modifier aucun de ces fichiers ni leur schéma dans ce lot. Ne pas modifier le registre maître ni les composants UI #12. Si correction du pipeline commun nécessaire, transmettre un diff/proposition dans le rapport, sans l'appliquer à la branche de Vibe 1.

Vibe 2 possède tools/audit-kits-zones.mts, un module de qualification dédié sous tools/ ou src/services/kitQualification* et les tests associés, un rapport et une recette. Réutiliser les décodeurs/mesures existants en lecture seule et ne pas créer un deuxième catalogue de styles. Toute dépendance commune est injectée ou adaptée à ce périmètre.

## Mission

1. Reproduire N77 à partir du harnais tools/audit-kit-verdict.mts (présent dans #12). Reproduire N76 par un contrôle du pack réellement stocké, indépendamment de la fabrique : modifier seulement une copie fictive d'un pack et prouver le refus. Démontrer que 24 alias de même PCM ne représentent pas 24 sources distinctes, même si les noms ou tailles déclarées diffèrent. Étiqueter les observations et non les confondre avec des tests de conformité.
2. Transformer l'audit en contrôle en lecture seule du pack existant : JSON et version simples validés (utiliser le contrat commun), 24 pads numérotés sans trous, provenance des sources, chemin relatif confiné sans liens sortants, existence et décodage PCM réel, fréquence/taux/canaux/durée mesurés. Recalculer les SHA-256 et empreintes de contenu PCM (normalisation documentée). Ne jamais créer, régénérer, déplacer, écraser ou supprimer les sources. Refuser les fichiers invalides et distinguer les doublons exacts des variations/tranches réellement différentes. Les tranches et leur son doivent réellement correspondre aux références.
3. Vérifier la matérialisation OG 12 secondes max, mono 16 bits 44,1 kHz, transitoires/tails coupées, silence, DC, clipping, marqueurs non chevauchants/cohérents, niveaux et audibilité de chaque pad. Vérifier les réglages réellement appliqués et les contraintes de style des 50 signatures existantes. Séparer rôle prévu (pads 1/4/6/8/10/12) et rôle mesuré, ne pas qualifier par simple nom. Garder les kits spécialisés et leur intention ; un fallback documenté n'est pas forcément un échec technique, mais doit empêcher une certification élevée si les rôles obligatoires du profil manquent. Couverture réellement décodable, pas simple présence de fichier.
4. Sortir trois verdicts distincts : invalide / techniquement matérialisable / qualité artistique à qualifier. Donner pour chacun 24 pads, contenu distinct en PCM, décibels, zones, provenance, style et écarts, sans inventer de précision acoustique. JSON + Markdown, code retour non nul pour invalide, comptage explicite des incomplets; pas de « conforme pro » automatique. Cas absent/erreur lecture signalés, jamais 0 kit = succès.
5. Tests rouges puis verts : faux WAV/JPG, pack corrompu, source modifiée/introuvable, chemin échappant au root, 24 alias de PCM, masse silencieuse/DC, conflit de marqueurs, role table mensongère, gain/clipping, duplicate hash/variantes légitimes, test green d'un vrai pack fictif. Utiliser uniquement impulsions, bruit déterministe et signaux tests synthétiques non musicaux, aucun sample tiers téléchargé. N76 est fermé seulement si le contrôle lit réellement le snapshot pack sur disque.
6. Si un stock déjà autorisé et une copie de qualification existent sur la machine, faire un audit strictement lecture seule ou dry-run, après validation des fixtures. Aucun fichier son ni données de chemin personnel dans Git. Sinon, livrer le protocole et signaler la qualification réelle non effectuée. Ne pas connecter l'OP-1, ni transférer de patch, ni reflasher. Cible OP-1 original, jamais Field.
7. Portes avant livraison : typecheck, lint (0 erreurs), tests, build, recette CLI depuis l'entrée réelle. Documenter commande exacte, versions, SHA, preuves et risques. Pousser uniquement la branche et ouvrir PR vers la branche candidate #12 ; fournir SHA + liste fichiers + ID et statut. Aucune fusion main, aucun déploiement, aucun force-push.

## Coordination

Vibe 1 poursuit les lots intégrité/tri/manifestes et traite les contre-tests de LOT02. Vibe 2 construit la qualification indépendante. Le responsable de convergence (Dot) relit les preuves, résout les conflits et met à jour le registre maître. Ne pas refermer un ticket ni promettre une qualité pro sans verdict réellement démontré.
