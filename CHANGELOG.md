# Changelog

## 1.0.1

- Planeswalkers, sagas, battles (tournées en portrait pour SCM) et cartes split / fusion.
- Borderless : coins de l'image d'origine ignorés (blancs après l'IA), flou sans texte net qui transparaît aux bords.

## 1.0.0

Première version utilisée en production.

- Reconstruction en français avec Card Conjurer : texte imprimé de Scryfall, illustration de la version anglaise,
  cadre choisi sur le texte anglais (couronnes légendaires, terrains, artefacts, véhicules).
- Aventures, doubles faces modales et transformation (recto dans `front`, verso dans `double_sided` sous le même nom),
  doubles faces borderless.
- Borderless : illustration de la carte anglaise entière (zones de texte floutées), case de texte bicolore en fondu.
- Taille du texte à l'impression affichée en points, rappel retiré et interligne resserré quand c'est trop petit,
  boutons ½ pt, mode libre.
- Symboles d'extension récents à partir de Scryfall, dessinés comme ceux de Card Conjurer.
- Image FR officielle pour les cadres non reproductibles, note MuProxy, coins droits.
- Illustration agrandie ×4 par IA (UltraMix Balanced, moteur Upscayl livré avec l'application) avant d'être posée dans la carte.
- Application Windows (Electron) construite par GitHub Actions à chaque tag `v*`, avec mises à jour automatiques.
- `Lancer Conjurer FR.bat` (développement) : mise à jour, dépendances, serveur et navigateur en un double-clic.
