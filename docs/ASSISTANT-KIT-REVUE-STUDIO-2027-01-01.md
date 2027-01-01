# Studio OG — import de proposition et vérification avant écoute

Base PR21 `099b1b2`. Nouveau bouton **Proposition IA** dans l'éditeur existant (un seul studio, pas de fenêtre concurrente). Il prend un manifeste JSON de candidats A5, recalcule la proposition, vérifie chaque source WAV native et sa tranche, puis charge les pads dans l'éditeur pour audition. Une source invalide, un chemin changé ou une modification utilisateur pendant la vérification laisse le projet précédent intact ; confirmation d'abandon des modifications existantes avant remplacement. Les pads manquants restent vides.

## Contrat commun avec l'agent IA

Le manifeste ajoute `fingerprintVersion: "mono-native-f32le-rate-v1"`. Import limité à 4 Mio, 4096 candidats de la proposition, 24 sources de pads au plus. La clé `sourceSha256` est le SHA-256 du **fichier exact**. La clé `pcmSha256` est le SHA-256 des octets suivants, en ordre little-endian :
1. uint32 : fréquence native de l'échantillon ;
2. uint32 : nombre de trames de la tranche ;
3. flottants IEEE754 32 bits du signal mono, à la fréquence native, de `startFrame` inclus à `endFrame` exclu. Calculer la moyenne des canaux en double, convertir en float32, normaliser -0 en +0. Ne pas modifier le gain, le pitch, la durée ou les bornes. `monoAcPeak` = max(|min-moyenne|, |max-moyenne|) des float32 de la tranche, moyenne calculée en double.

Ce fingerprint est exact à fréquence native, **pas** une preuve de quasi-duplicat au travers d'un rééchantillonnage. Deux fichiers de conteneurs différents mais même PCM à taux identique peuvent partager l'empreinte; le rééchantillonnage et l'alignement quasi-duplicat sont des étapes futures distinctes. Les empreintes de canaux A4 sont conservées et ne sont pas confondues avec celle-ci. Le modèle A0 doit produire cette version et les empreintes exactes ; ne pas convertir d'anciens index automatiquement. Ce pilote n'accepte que WAV PCM 16/24-bit et float32 natifs, pas MP3, AIFF ou WAV ambigu. Le décodeur partagé DataView est le même que le CLI ; mode strict exige RIFF complet, tailles cohérentes, format et données uniques. La fréquence n'est jamais celle imposée par Web Audio.

`fs:readAudioBounded` exige la racine de bibliothèque attendue, fichier WAV ordinaire relatif, aucun lien de source, taille ≤16 Mio, handle et identité avant/après, aucune lecture de PCM depuis un autre fichier. Lecture de source unique pour hash puis décodage, 64 Mio maximum de fichier pour un aperçu, 96 Mio PCM décodé. Les contrôles de chemins et d'identité réduisent les courses ; une qualification du stockage Windows et du retrait de volume reste nécessaire. La proposition ne fournit pas de confiance ni un score de classification acquis.

## Écoute avant publication

La source vérifiée est chargée sur les trames natives avec buffer partagé et rendu OG existant. Le moteur refuse un rendu qui tronquerait des tranches par manque de durée. Une annulation ou un mono silencieux ne passent pas. Le gain de loudness et punch ne sont pas appliqués par défaut. Les réglages de l'éditeur restent accessibles à l'écoute. Toute sauvegarde de pack, export AIF, convention, lot ou transfert depuis ce kit est **suspendue en revue IA** jusqu'à alignement du contrat de sauvegarde (PR15) et requalification du chemin réel ; cela ne supprime pas les exports des autres kits ordinaires.

Le bouton de découpe du studio batterie utilise maintenant le même plan de transitoires que le slicer/CLI de PR20, pas 24 divisions arbitraires. Pas de source choisie par défaut, pas de rôle de percussion inventé; les parties qui ne rentrent pas dans le budget restent absentes. Le bouton de rangement heuristique est étiqueté DSP et distinct de la proposition IA.

Aucun modèle exécuté ici, aucun stock réel ouvert. Tests : hash divergent, empreinte de tranche divergente, mono antiphase, taux natif, source unique, lecture bornée et liens, vraie entrée du studio avec pont simulé, refus de sauvegarde/export et préservation de l'éditeur après import divergent. Commandes : npm test, npm run typecheck, npm run lint, npm run build. Le raccordement au moteur IA réel, aux remplacements interactifs et à la sauvegarde vérifiée reste à faire.

Résultats au 01/01 : 452/452 tests (65 fichiers), TypeScript et build verts, ESLint zéro erreur (67 avertissements historiques). Tests du vrai handler Electron simulé : racine absente/étrangère refusée, WAV exact récupéré ; liens, parcours hors racine et fichier 16 Mio+ refusés, octets intacts. Test composant studio : import réel d'un manifeste synthétique, aperçu chargé, clics publication indisponibles, erreur SHA laisse le kit précédent intact. Pas de recette physique, ni test du modèle réel, ni téléchargement de contenu audio.
