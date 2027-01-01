# Réparations qualité — 2027-01-01

Base : `8cf0b6adbbf824281a2df94cc21a2e706ab15cef`. Suite à l'audit Signal Lab, corrections fonctionnelles avant cosmétique. Aucun fichier de bibliothèque utilisateur ou matériel utilisé.

## Correctifs P0

- OP-1 : PCM fixe à 44100 Hz, 12 s, 24 zones; le montage ne dilate plus les sons pour remplir les fenêtres. Conversion du taux indépendante de la longueur allouée. Les sons courts gardent leur durée; en cas de dépassement des 12 s, fins raccourcies et pads concernés affichés; silence restant hors marqueurs. Coupure de source séparée du marqueur de destination. Fade et gain limités par une atténuation commune au pad, plafond numérique −0,5 dBFS (pas une mesure true peak).
- Volume 0 respecte le silence intentionnel; volume de pad appliqué une fois à l'écoute, et une fois par le matériel à partir du PCM exporté et des métadonnées. Pitch/reverse/playmode préservés dans le pack v2; lecture rétrocompatible v1. Un bouton d'écoute auditionne le segment produit, pas le fichier entier.
- Contrôle avant export AIF, écriture/lecture du pack et transfert : toutes les sources des 24 pads doivent être chargées ; pas de pads silencieux involontaires ; au moins un pad audible et 6 sources/tranches déclarées distinctes. Ce seuil est une protection technique, pas un label Pro ni une preuve de l'indépendance perceptive des fichiers. Les 6 rôles restent affichés via table DSP, sans inventer des correspondances. CLI vérifie aussi les 6 rôles sur sa convention. Le format structurel des brouillons existants reste accepté pour édition.
- Bibliothèque indexée : résolution audio à la demande via dossier déjà autorisé, dédoublonnée pendant la requête ; réutilisée par lecteur, table, montage, Moteurs et convertisseur. Dossier changé → requête refusée. Aucune URL téléchargée par ce résolveur. Une source absente ne crée plus de fichier silencieux ni une annonce de conversion réussie. ZIP refuse un doublon de nom ou source absente, pas de sortie partielle; MP3 disponible uniquement avec un futur encodeur réel (option désactivée).

## Interface P1

Table et en-tête synchronisés horizontalement; sélection ne change plus les dimensions. Flèches sur curseurs natifs et Tab dans les modales fonctionnent sans navigation parasite dans la bibliothèque. Dialogues nommés, focus capturé et restauré, Escape ferme. Mesures manquantes affichées `—`, carte timbrale exclut les entrées non mesurées, fréquence 48 kHz fictive retirée de l'en-tête. Rails redimensionnables à budget de largeur ; Moteurs utilise un layout plus compact. Contraste des couleurs/accents et CSS legacy corrigés, sans refonte des parcours.

## Qualification

- `npm run typecheck` réussi; `npm test` 359/359 (38 fichiers). Tests synthétiques: fréquence test conservée, gain saturant corrigé, volume nul, réouverture pack v2, rejet alias/silence/sources absentes, ZIP compté/réel. Aucun fichier de musique ajouté.
- `npm run lint` : 0 erreur, 57 avertissements (non bloquants); `npm run build` réussi (avertissement chunk >500 kB).
- Chromium 1080×800 sur application Vite + 36 métadonnées synthétiques : bouton réel Pack Batterie ouvre dialogue nommé, 0/24 chargés affiché, export AIF désactivé; Tab reste dans la modale; Échap redonne le focus au bouton exact. Curseur Moteurs 0,50→0,49 à ArrowDown sans modifier la sélection de bibliothèque. Modale Convertisseur nommée. 0 erreur de page.
- Non qualifié sur ce passage : Electron/bridge disque réel, MIDI et OP-1 physiques, packs réels/50 kits, true peak, perception des variantes, workflows de transfert physique. Ne pas considérer le format AIF vérifié logiciel comme un test d'installation sur instrument.
