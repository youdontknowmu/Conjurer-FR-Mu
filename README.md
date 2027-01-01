# Conjurer FR (Mu)

Reconstruit des cartes Magic en **français** avec le moteur de [Card Conjurer](https://github.com/Investigamer/cardconjurer) :
texte français imprimé (Scryfall), **illustration de la version anglaise** (bien plus nette), cadre assorti à la version choisie,
puis enregistrement direct dans la **Library de SCMUI-MU** (onglet Saved Cards).

Outil personnel, complément de [SCM-UI_MU](https://github.com/youdontknowmu/SCM-UI_MU).

## Installer (application Windows)

Télécharger `Conjurer-FR-Setup-<version>.exe` dans les
[Releases](https://github.com/youdontknowmu/Conjurer-FR-Mu/releases) et l'installer. L'application vérifie
les mises à jour à chaque démarrage, les télécharge en arrière-plan et les installe à la fermeture
(ou tout de suite si on accepte de redémarrer). Son cache Card Conjurer et ses réglages sont dans
`%APPDATA%\conjurer-fr-mu`.

**Publier une version** : changer `version` dans `package.json`, pousser, puis
`git tag vX.Y.Z` et `git push origin vX.Y.Z` : GitHub Actions construit l'installateur et crée la release.

## Lancer en développement

Double-clic sur **`Lancer Conjurer FR.bat`** : il récupère la dernière version (`git pull`), installe ce qui manque,
démarre le serveur et ouvre **http://localhost:4300/app/**. Fermer la fenêtre arrête le serveur.

À la main :

```powershell
cd C:\Dev\Conjurer-FR-Mu
npm.cmd install          # la première fois
npm.cmd run dev
```

Puis ouvrir **http://localhost:4300/app/**. Pour un autre port : `$env:PORT=4301; npm.cmd run dev`.

Card Conjurer n'est pas installé en entier (5 Go) : ses fichiers (cadres, polices, symboles) sont téléchargés
**à la demande** depuis GitHub et gardés dans `cc-cache/`, soit quelques Mo par type de cadre utilisé.
Avec une copie complète de Card Conjurer sur le disque : `$env:CC_LOCAL_DIR="D:\cardconjurer"` avant `npm.cmd run dev`.

## Utilisation

1. **Liste** : coller une liste (une carte par ligne, nom anglais ou français, format Moxfield accepté :
   `1 Hired Claw (BLB) 140`), puis *Ajouter*.
2. **Version anglaise** : la version de la decklist si elle est indiquée, sinon la plus récente au cadre standard.
   Les autres versions sont à droite, avec le type de cadre (Standard, Borderless, Extended Art, ancien cadre…).
3. **Retouches** : taille du texte (titre, type, texte, force/endurance), position et taille du symbole d'extension,
   cadrage de l'illustration, correction du texte, ligne de collection. *Recaler* refait les ajustements automatiques.
   L'éditeur Card Conjurer complet est disponible en bas pour tout le reste.
4. **Dans SCMUI** : *Enregistrer dans SCMUI* écrit `Nom FR (SET numéro) FR.png` dans la Library et passe à la carte suivante.

**Toute une liste** : *Préparer toute la liste* reconstruit les cartes à la suite et met en orange celles à regarder de près
(raison au survol). Rien n'est enregistré : chaque carte part dans SCMUI seulement avec le bouton *Enregistrer*.

**Jetons** : `jeton Trésor`, `token Rhino`, `t:rhino`, `1 Treasure (TMH3) 5` ou `tMH3 5`.

**Texte français absent chez Scryfall** : *Traduire avec Claude* copie une demande à coller dans une conversation Claude ;
sa réponse, recollée dans la fenêtre, est contrôlée puis utilisée.

La liste, les retouches et les traductions sont gardées sur le disque (`session.json` et `translations.json`, à côté de `config.json`).
Les changements de cadre faits dans l'éditeur Card Conjurer complet ne sont pas gardés.

La Library est détectée automatiquement (SCMUI installé : `%APPDATA%\SCMUI\src\Library\front`,
SCMUI en développement : `C:\Dev\SCM-UI_MU\src\Library\front`) et peut être changée dans l'en-tête.

## Automatismes

- **Texte français** : version française de la **même édition** que l'illustration si elle existe, sinon la plus récente.
  Scryfall transcrit le texte tel qu'imprimé (pas d'errata sur les cartes traduites).
- **Cadre** choisi sur le **texte anglais** puis figé avant de mettre le texte français : l'auto-cadre de Card Conjurer
  ne comprend que l'anglais (Land, Legendary, Artifact, Vehicle, « Add {G} »…). Sinon, en français : pas de couronne
  légendaire, terrains et artefacts avec la mauvaise couleur.
- **Cadre** choisi d'après la version anglaise : borderless → *Borderless*, extended art → *Extended Art*,
  cadres 1993/1997 → *Seventh*, 2003 → *8th*, sinon *Regular*. Les cadres spéciaux (showcase…) que Card Conjurer
  ne sait pas reproduire passent en *Regular*, avec un avertissement.
- **Chevauchements** : le texte de règles s'arrête au-dessus du cadre force/endurance (Card Conjurer réduit alors la police),
  la ligne de type s'arrête avant le symbole d'extension.
- **Symboles d'extension** récents (absents de Card Conjurer) : icône de Scryfall, colorée selon la rareté.
- L'illustration passe par le serveur local : pas de blocage du navigateur comme avec « Via URL ».

## Illustration agrandie par IA

L'illustration de Scryfall est petite (environ 626 px de large) : avant d'être posée dans la carte, elle est
agrandie ×4 par **UltraMix Balanced** (le modèle « illustration » du Zone upscale de SCMUI), avec le moteur Upscayl.
C'est sur l'image d'origine que l'IA reconstruit du détail : agrandir la carte finie dans SCMUI n'apporte presque
rien. Option *Illustration IA ×4* (activée par défaut) ; résultats gardés en cache.

Moteur : celui livré avec l'application ; sinon celui de SCMUI-MU (mu.7 et suivantes) ou d'Upscayl s'ils sont
installés ; en développement, `npm run fetch-upscayl` le télécharge dans `./upscayl`.

## Borderless

- **Illustration** : l'*art crop* de Scryfall ne garde que la fenêtre d'illustration classique (paysage) ; sur un
  borderless (portrait) elle devait être très agrandie. L'outil prend l'image de la **carte anglaise entière**, floute
  ce qui passe sous nos cases et la cale exactement sur la carte. Autour des cases, l'illustration reste nette
  (option *Borderless net autour des cases*, à décocher si le cadre anglais dépasse autour du nôtre).
- **Doubles faces borderless** (Pathways de Secret Lair…) : cadre borderless avec l'illustration de chaque face
  entière, plus le titre à flèche et la barre du bas des modales (ou l'icône de transformation).
- **Cartes bicolores** : la case de texte est teintée des deux couleurs, la seconde en fondu (Card Conjurer n'y met
  qu'un noir translucide).

## Planeswalkers, sagas, battles, split

- **Planeswalker** : capacités et coûts de loyauté (le « +2 : » français est remis au format de Card Conjurer),
  hauteur des cases répartie selon la longueur des textes.
- **Saga** : rappel en tête, chapitres « I — », « II, III — » dans leurs cases avec leurs pastilles.
- **Battle** (recto des cartes « Invasion ») : cadre battle avec la défense et la F/E du verso ; dessinée en
  paysage, l'image est **tournée en portrait** pour SCM (tourner la carte vers la droite pour la lire).
- **Split / fusion** : les deux moitiés dans le même cadre, chacune à sa couleur ; illustrations prises sur la
  carte anglaise entière.

## Aventures et doubles faces

- **Aventure** : cadre « livre », aventure sur la page de gauche (titre, coût, type, texte), carte sur la page de droite.
- **Double face modale** (Pathways, sorts // terrains de ZNR) et **transformation** : boutons *Recto* / *Verso*.
  *Enregistrer le recto* écrit le recto dans `Library/front` puis affiche le verso ; *Enregistrer le verso* l'écrit dans
  `Library/double_sided` **sous le même nom**, ce qui suffit à SCM pour imprimer le verso au dos du recto.
  Barre du bas des modales (type et coût ou mana de l'autre face), icônes de transformation (soleil/lune, boussole…),
  force/endurance du verso sur le recto.

## Cadres d'extension (showcase)

Les cadres propres à une extension (Bloomburrow, Duskmourn…) ne sont pas dans Card Conjurer : la carte est refaite
en cadre générique, avec un avertissement. Quand Scryfall a l'image de **cette version en français**, le bouton
**Image FR officielle** l'enregistre telle quelle dans la Library (cadre d'origine, 745×1040 px : à passer en
Zone upscale dans SCMUI). Pour une double face, le verso part dans `double_sided` sous le même nom.

Chaque carte reconstruite porte la note **MuProxy** dans la ligne de collection, après la rareté.

## Taille du texte

Card Conjurer réduit le texte jusqu'à ce qu'il tienne dans sa case ; le français, plus long, finit parfois très petit.
La taille réelle à l'impression est affichée au-dessus de la carte (en points), en orange sous 6,5 pt, en rouge sous 6 pt.
Sous 6,5 pt, le texte de rappel (entre parenthèses, en italique) de la case est retiré automatiquement ;
*Remettre le rappel* l'annule. Si c'est encore trop petit, l'interligne est resserré (jusqu'à −10).
Les pages des aventures sont aussi un peu agrandies.

Dans *Taille du texte*, chaque case affiche sa taille à l'impression et chaque clic vaut ½ pt. Sur une case pleine,
*+* resserre d'abord l'interligne (jusqu'à −15) pour faire de la place. Au-delà, **Mode libre** (Options, pour les
tests) laisse *+* agrandir la case vers le bas : à vérifier à l'œil, le texte peut alors déborder sur le cadre.

## Limites connues

- Cadres spéciaux des aventures (borderless, Storybook) et doubles faces extended art : cadre standard à la place.
- Cartes flip et aftermath : seule la première moitié est reconstruite.
- Planeswalkers, sagas, battles et split : cadre standard seulement (pas de borderless, showcase…).
- Card Conjurer est figé sur une version de juin 2024 (le dépôt local de référence) : les cadres plus récents
  du site en ligne n'y sont pas.

## Mentions

Card Conjurer : © Kyle Burton et contributeurs. Polices, cadres et symboles Magic : © Wizards of the Coast ; ils sont
téléchargés à la demande et ne font pas partie de ce dépôt. Données et images de cartes : [Scryfall](https://scryfall.com).
Usage personnel, non commercial.

## Tests

```powershell
npm.cmd run test:unit                 # rapide, sans navigateur
npx.cmd playwright install chromium   # une seule fois
npm.cmd run test:cards                # reconstruit les cartes pièges (environ 10 minutes)
```

Les données Scryfall sont simulées (`tests/cards.json`) : pour ajouter une carte piège, y copier sa version anglaise et ses
versions françaises.
