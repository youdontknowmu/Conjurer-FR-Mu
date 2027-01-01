# Changelog

## 1.2.0
- Borderless : l'illustration reste nette autour des cases (à gauche et à droite du texte, autour du titre) ; seul le dessous
  des cases est flouté. Option *Borderless net autour des cases* (activée par défaut), à décocher si le cadre anglais dépasse.
  Les cadres d'une autre forme (showcase, textless, poster…) gardent l'ancien flou sur toute la largeur.

## 1.1.0

- **Liste et retouches conservées** : la liste, les tailles, positions, cadrages et textes corrigés sont gardés d'une carte
  à l'autre et après fermeture. *Refaire* repart de zéro. Enregistrer à nouveau une carte remplace son fichier.
- **Préparer toute la liste** : les cartes sont reconstruites à la suite et celles à regarder de près passent en orange, avec la
  raison au survol. Rien n'est enregistré sans un clic sur *Enregistrer*.
- **Traduire avec Claude** : pour les textes absents en français chez Scryfall, une demande à copier dans Claude et sa réponse
  à recoller (une ou plusieurs cartes à la fois). Symboles et nombres sont comparés au texte anglais. Traductions réutilisées ensuite.
- **Cartes jamais imprimées en français** : reconstruites au lieu d'afficher une erreur.
- **Jetons et emblèmes** : `jeton Trésor`, `t:rhino`, `tMH3 5` ; cadres de jeton (avec ou sans texte, borderless, recto verso),
  noms, types, mots-clés et textes courants traduits.
- Correction : une carte normale ouverte juste après une carte split s'arrêtait sur une erreur.
- Tests automatiques sur les cartes pièges (`npm test`).

## 1.0.7
- Force/endurance : le cadre descend avec le texte (automatique et flèches « Position F/E »).
- Texte de règles : quand Scryfall range le texte anglais dans une impression française (Emry, guetteuse du loch…), le texte français est pris sur une autre impression française ; s'il n'existe nulle part, une note le signale.

## 1.0.6

- Force/endurance descendue (jusqu'à ~1,5 mm) seulement quand le texte de règles la gêne, avant de raccourcir
  la case ; flèches *Position F/E* pour la régler à la main.
- Texte d'ambiance : un mot marqué en italique par Scryfall (`<i>…</i>`) ressort en romain, comme imprimé
  (au lieu d'afficher les balises).
- Ligne de type absente de l'impression française chez Scryfall (ex. MSH) : reconstituée, types traduits et
  sous-types repris d'autres cartes françaises (« dieu et ensorceleur et méchant »), avec une note.

## 1.0.5

- Impressions françaises incomplètes chez Scryfall (vieilles éditions : nom sans ligne de type ni texte) :
  champs manquants repris d'une autre impression française (sinon de l'anglais) au lieu de l'erreur
  « Cannot read properties of undefined (reading 'lang') ». Ex. Arcbound Ravager.

## 1.0.4

- Planeswalkers à quatre capacités (statique + trois de loyauté) : cadre « Tall » comme les cartes imprimées
  (case de texte plus haute) ; plus de ligne de type en double avec l'illustration de la carte entière.
- Noms français repris d'une autre impression française quand celle utilisée a gardé les noms anglais
  (ex. Usure // Déchiqueture).

## 1.0.3

- Planeswalkers : illustration prise sur la carte anglaise entière (elle passe derrière tout le cadre) ;
  même taille de texte pour toutes les capacités, statique comprise, avec marges ; dernière capacité arrêtée
  avant la loyauté.
- Battles : illustration remise en paysage (Scryfall la stocke debout) ; le texte s'arrête avant la F/E du verso
  au lieu de rétrécir.
- Split : chaque moitié a son propre nom français (les données françaises ne le donnent pas toujours).

## 1.0.2

- Sagas : marges dans les cases comme sur les cartes imprimées, plus d'interligne resserré automatiquement
  (réservé au texte de règles).
- Symboles en fin de ligne : ils passent à la ligne avec le mot qui les précède et leur ponctuation
  (correctif du retour à la ligne de Card Conjurer, appliqué au chargement).
- Typographie française : guillemets, deux-points, points-virgules, ! et ? liés au mot voisin
  (plus de « » » ou de « : » seuls en début de ligne).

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
