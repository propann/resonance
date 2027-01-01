# Contre-recette indépendante du LOT 02 reconnaissance

SHA vérifié de PR #7 : 4e560f0ac0bfb8c380054cad5a9455e3d1bb4bfb. Les tests de Vibe démontrent des améliorations ciblées, mais certains cas adjacents restent ouverts. Tests strictement fictifs, aucun déplacement/stock/appareil.

| ID existant | Observation sur ce SHA | Conclusion |
|---|---|---|
| N35/N46 | Tableau de 4410 valeurs DC constantes 0,4 reçoit type kick, confiance 0,92 ; gate vérifie pic absolu, pas énergie alternative après retrait de DC | Silence nul corrigé, DC encore accepté par classificateur app ; ne pas assimiler correction CLI à app. |
| E11 | Signal ±0,5 en opposition de phase stéréo : pic -6 dBFS, RMS -100 dBFS, ZCR 0,501 | Pic amélioré, énergie d'un seul downmix n'est pas mesure de tous les canaux. Distinguer énergie par canal et mono effectivement exporté. |
| N36 | Sinus 1000 Hz canal gauche vs droit inversé : ZCR 0,045 vs 0,501 ; approximation fréquence 992 vs 11047 Hz | s courant est moyenne canaux mais comparaison à data[i-1] canal 0. Le taux de passage zéro doit comparer la même grandeur ; proxy ZCR n'est pas centroïde spectral, mesurer réellement FFT ou nommer proxy. |
| N43 | Même sinus nommé kick_fixture.wav : confiance acoustique 0,98 et détail Keyword: Kick Drum | Branche AZ corrigée, branche keyword non AZ reste fausse confiance. Confiance acoustique ≠ probabilité d'un nom. |

Rejouer au SHA ci-dessus : node --import tsx tools/audit-vibe-lot02.mts. Résultats docs/audits/2027-01-01/vibe-lot02-review.json. Il s'agit d'observations de défauts, pas de tests normatifs exigeant l'ancien comportement.

## Ordre opérateur à Vibe (qualité / PR #7)

1. Lire AGENTS.md dans PR #12 et registre master PR #6, ne pas réécrire les 160 entrées avec une version antérieure. Maintenir les ID existants ; les rapports de lot servent à justifier le passage partiel/candidat, pas à remplacer les preuves.
2. Corriger précisément ces quatre cas : mesures AC par canal, DC/silence/NaN/out-of-range détectés, swap gauche/droite invariant, distinguer multicanal et downmix, retirer tous les faux scores de confiance par noms (AZ et mots-clés), garder indication de provenance, abstention. Tests rouge → vert sur ces fixtures et suite complète. Clarifier N36 : fréquence approximative depuis ZCR n'est pas un centroïde spectral mesuré.
3. Corriger N77/N76/DK05 : audit-kits-zones doit refuser le pack illisible, faux WAV/JPG, 24 pads sur même PCM ; différencier audit structurel/qualité et lire les packs réellement enregistrés lors d'un --check, ne pas les régénérer. Tester variantes légitimes et cas ambigus, mesures sur audio décodé, rôles déclarés versus mesurés distincts. Aucune certification pro sur chemins.
4. Continuer les lots conservation/manifestes avec la liste des tickets et le rapport. Pas de modification concurrente des composants UI de PR #12. Pas de fusion main, pas de transfert OP-1, ni tri de stock réel. Publier SHA + tests et rapport par lot. La convergence nécessite un merge contrôlé de PR #7 sur PR #12 avec résolution objet par objet du garde IPC (pas d'écrasement de l'autre travail).

Le seuil ≥98 % est un objectif de précision sur corpus indépendant, pas le score d'un heuristique. Qualifier avec une copie autorisée étiquetée avant toute application.
