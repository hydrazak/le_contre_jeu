# Contre-jeu

Un entraîneur d'échecs personnel, sur téléphone, à partir de tes parties chess.com.

1. **Import** : l'app télécharge tout ton historique chess.com avec ton seul pseudo.
2. **Analyse** : Stockfish 19 relit chaque partie sur ton appareil et classe chaque erreur (pièce en prise, fourchette, attaque sur le roi, finale…).
3. **Diagnostic** : Claude lit le résultat, nomme ce qui te coûte le plus de points et en tire un programme de sept séances.
4. **Entraînement** : rejouer tes propres erreurs, exercices sur tes motifs faibles, « sûr ou gaffe ? », ouvertures ratées à répétition, finales et positions gagnantes contre Stockfish, vraie partie avec une seule règle.
5. **Progrès** : classement, précision, évolution de chaque point faible depuis le diagnostic, positions à revoir au bon moment.

Les conseils suivent ton classement. Sous 800, le programme ne garde que les erreurs visibles en un ou deux coups, l'app explique chaque mot du métier, et l'adversaire des positions à conclure joue à peu près à ton niveau.

## Comprendre chaque erreur

Quand tu rejoues une erreur, deux commentaires s'affichent : pourquoi ton coup est mauvais, pourquoi celui de Stockfish est mieux. Sous l'échiquier, choisis « Mon coup » ou « Meilleur coup », puis avance avec les flèches ou touche un coup de la suite. Si tu essaies un autre mauvais coup, l'app explique aussi celui-là, sans montrer la solution.

Ces commentaires ne viennent pas de Claude : l'app les écrit à partir de l'échiquier et de la suite de Stockfish (`src/lib/training/comment.ts`). Ils sont immédiats, gratuits et disponibles hors connexion. « Approfondir avec Claude » va plus loin si tu en as besoin.

Pendant la recherche, rien ne montre ton coup sur l'échiquier : la flèche rouge n'arrive qu'avec les explications, sous « Mon coup ».

## Reprendre où tu t'es arrêté

Chaque réponse est enregistrée aussitôt. Ferme l'app au milieu d'une séance, ou reçois une mise à jour : tu reprends au même exercice, et une partie contre Stockfish au même coup. Un programme commencé n'est jamais remplacé sans que tu le demandes.

Au bout des sept séances, « Nouveau diagnostic » prépare la suite à partir de ce que le précédent n'a pas vu : tes nouvelles parties s'il y en a au moins 15, sinon tes 15 dernières. Ton classement suit, et le bilan dit ce qui a bougé depuis. Seul le premier diagnostic lit tout ton historique.

## Mettre de côté une faute d'inattention

Une erreur que tu sais éviter n'a pas besoin d'exercices. Mise de côté, elle sort du bilan, du programme et des révisions, mais reste visible dans la partie, et se compte à part dans Progrès.

- **Après une partie** : « Trier mes erreurs » montre tes erreurs récentes une par une. Le bouton « C'était de l'inattention » se trouve aussi sous chaque erreur.
- **Pendant une partie** : ton téléphone peut afficher un bouton transparent par-dessus chess.com. Il note l'heure dans un fichier, et l'app retrouve l'erreur à partir des pendules de la partie. Réglages, « Bouton pendant la partie », donne la marche à suivre sur iPhone (Raccourcis et AssistiveTouch) et sur Android (MacroDroid). Ce bouton ne lit pas l'échiquier et n'aide pas à jouer.

Stockfish calcule, Claude interprète. Claude ne reçoit que des chiffres et des positions tirés de l'analyse, et l'app vérifie ce qu'il cite : un chiffre ou un coup absent des données est corrigé, retiré ou signalé.

## Deux façons de l'utiliser

| | App installée | Page claude.ai |
|---|---|---|
| Parties chess.com | Import et mise à jour automatiques | Fichiers PGN, ou chargement par Claude |
| Claude | Ta clé API (facturée à l'usage) | Ton compte claude.ai, sans clé |
| Données | Sur l'appareil | Dans ton compte claude.ai |
| Hors connexion | Oui, sauf import et Claude | Non |

Chaque version garde sa propre progression. Pour passer de l'une à l'autre : Réglages, « Emporter ta progression », copie d'un côté, colle de l'autre. Les deux s'ajoutent. Le texte copié ne contient ni ta clé API ni ta discussion avec Claude.

### Installer l'app

Le dossier `dist` est un site statique : n'importe quel hébergeur en HTTPS convient.

- **GitHub Pages** : avec un compte gratuit, le dépôt doit être public. Choisis « GitHub Actions » dans Settings, Pages, Source, puis lance « Publier » dans l'onglet Actions. Ensuite, chaque envoi sur `main` teste et met en ligne l'app (`.github/workflows/pages.yml`). Tant que le dépôt est privé, il ne fait que la tester.
- **Netlify, Cloudflare Pages, etc.** : dépose le dossier `dist` tel quel.

Ouvre ensuite l'adresse sur ton téléphone et ajoute-la à l'écran d'accueil (Safari : Partager ; Chrome : menu, « Installer l'application »). Donne ton pseudo chess.com et garde l'app ouverte pendant la première analyse : compte quelques secondes par partie, les plus récentes d'abord. Le programme arrive dès la dixième partie. Un long historique peut s'analyser en plusieurs fois : l'app reprend là où elle s'est arrêtée.

### Brancher Claude

Dans Réglages, colle une clé créée sur [platform.claude.com](https://platform.claude.com/settings/keys). Fixe d'abord une limite de dépense sur ce compte. L'app affiche le coût estimé avant un diagnostic, puis le coût constaté.

Trois modèles au choix : Opus 5.6 (par défaut), Sonnet 5.6 et Haiku 5.5. Si Opus ou Sonnet refuse une demande, un autre modèle de Claude prend le relais. Opus 5.6 impose une conservation des données de 30 jours chez Anthropic.

Sans clé, tout le reste marche : le programme est alors construit par des règles, et l'app le dit.

## Tes données

- Parties, analyses, programme et progression restent sur l'appareil (ou dans ton compte claude.ai pour la page).
- La clé API reste sur l'appareil et n'est envoyée qu'à l'API de Claude.
- Claude reçoit des statistiques, des coups et des positions, jamais ton pseudo ni celui de tes adversaires.
- Aucun serveur intermédiaire, aucune mesure d'audience.

## Comment les erreurs sont mesurées

- Chances de gain et précision : formules publiques de Lichess, à partir de l'évaluation de Stockfish.
- Un coup qui fait perdre 5 points de chances de gain est une imprécision, 10 une erreur, 15 une gaffe.
- Ton point de comparaison : les erreurs de tes adversaires dans les mêmes parties.
- Le motif d'une erreur vient d'une vérification sur l'échiquier, le long de la suite calculée par Stockfish.

## Développer

```sh
npm install
npm run dev            # serveur local
npm test               # tests
npm run build          # app installable, dans dist/
npm run build:claude   # page claude.ai, dans dist-claude/
```

- `src/lib` : import, analyse, statistiques, programme, Claude. Aucun lien avec l'interface.
- `src/ui` : écrans et plateau (React).
- `tools` : préparation des exercices, des parties d'exemple et des icônes. `tools/charger.ts` télécharge et analyse l'historique d'un joueur pour la page claude.ai.

## Licence et crédits

Contre-jeu est un logiciel libre sous licence GNU GPL 3.0 ou ultérieure (`LICENSE`). Il n'est lié ni à chess.com ni à Lichess.

- Moteur : [Stockfish](https://stockfishchess.org) 19, compilé par [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL 3.0)
- Règles et plateau : [chessops](https://github.com/niklasf/chessops) et [chessground](https://github.com/lichess-org/chessground) (GPL 3.0 ou ultérieure)
- Exercices : [base d'exercices de Lichess](https://database.lichess.org/#puzzles) (CC0), dans l'extrait publié avec [searchless_chess](https://github.com/google-deepmind/searchless_chess)
- Pièces : Colin M. L. Burnett (GPL 2 ou ultérieure)
- Caractères : Barlow, de Jeremy Tribby (SIL OFL 1.1)
- Bibliothèques : React et zod (MIT), SDK d'Anthropic (Apache 2.0), idb (ISC)

Les parties d'exemple sont celles d'un joueur fictif : débuts tirés de parties anonymes de Lichess, suites simulées.
