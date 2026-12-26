/** Positions à jouer contre Stockfish : finales de base (vérifiées au moteur, voir tests/drills.test.ts). */
import type { FinaleKind } from '../chess/position';

export type Goal = 'gagner' | 'annuler';

/**
 * Quand la position est-elle gagnée ? `mat` : il faut mater. `promotion` : un pion promu qui tient suffit.
 * `seul` : le roi adverse n'a plus rien. `avantage` : la position est devenue écrasante.
 */
export type Until = 'mat' | 'promotion' | 'seul' | 'avantage';

export interface Drill {
  id: string;
  kind: FinaleKind;
  titre: string;
  fen: string;
  goal: Goal;
  until: Until;
  /** L'idée à appliquer, montrée avant de jouer. */
  idee: string;
  /** Niveau conseillé : 1 = indispensable, 2 = utile, 3 = plus technique. */
  level: 1 | 2 | 3;
}

export const DRILLS: readonly Drill[] = [
  {
    id: 'mat-deux-tours',
    kind: 'tours',
    titre: 'Mater avec deux tours',
    fen: '8/8/8/3k4/8/8/8/R3K2R w - - 0 1',
    goal: 'gagner',
    until: 'mat',
    idee: 'Une tour barre une rangée, l’autre donne échec sur la suivante : le roi recule à chaque fois, jusqu’au bord. S’il s’approche d’une tour, envoie-la de l’autre côté du plateau.',
    level: 1,
  },
  {
    id: 'mat-dame',
    kind: 'dames',
    titre: 'Mater avec la dame',
    fen: '8/8/8/3k4/8/8/8/Q3K3 w - - 0 1',
    goal: 'gagner',
    until: 'mat',
    idee: 'Enferme le roi avec la dame à distance d’un saut de cavalier, puis amène ton roi. Vérifie à chaque coup qu’il lui reste une case : sinon c’est pat.',
    level: 1,
  },
  {
    id: 'mat-tour',
    kind: 'tours',
    titre: 'Mater avec la tour',
    fen: '8/8/8/3k4/8/8/8/R3K3 w - - 0 1',
    goal: 'gagner',
    until: 'mat',
    idee: 'La tour coupe le roi sur une rangée. Amène ton roi en face du sien, puis donne échec : il doit reculer d’une rangée.',
    level: 1,
  },
  {
    id: 'pion-sixieme',
    kind: 'pions',
    titre: 'Roi en sixième devant son pion',
    fen: '4k3/8/4K3/4P3/8/8/8/8 b - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Roi sur la sixième rangée devant le pion : c’est gagné, quel que soit le trait. Avance le roi du côté que l’adversaire abandonne, puis pousse.',
    level: 1,
  },
  {
    id: 'opposition-defense',
    kind: 'pions',
    titre: 'Tenir avec l’opposition',
    fen: '8/4k3/8/4K3/4P3/8/8/8 w - - 0 1',
    goal: 'annuler',
    until: 'promotion',
    idee: 'Tu défends. Reste en face du roi adverse, une case d’écart entre vous, quand c’est à lui de jouer. Si tu dois reculer, recule tout droit.',
    level: 1,
  },
  {
    id: 'opposition-attaque',
    kind: 'pions',
    titre: 'Gagner avec un temps de réserve',
    fen: '8/8/4k3/8/4K3/8/4P3/8 w - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Ton pion est encore derrière : il peut perdre un temps pour te donner l’opposition. Fais passer le roi avant le pion.',
    level: 2,
  },
  {
    id: 'pion-eloigne',
    kind: 'pions',
    titre: 'Le pion passé éloigné',
    fen: '8/5pk1/6p1/7p/P6P/6P1/5PK1/8 w - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Le pion a attire le roi adverse loin de ses pions. Pendant qu’il va le chercher, ton roi mange de l’autre côté.',
    level: 2,
  },
  {
    id: 'lucena',
    kind: 'tours',
    titre: 'Lucena : construire le pont',
    fen: '3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Ton roi est coincé devant son pion. Place la tour sur la quatrième rangée, sors le roi, et coupe les échecs avec la tour.',
    level: 2,
  },
  {
    id: 'philidor',
    kind: 'tours',
    titre: 'Philidor : la sixième rangée',
    fen: '4k3/R7/7r/3KP3/8/8/8/8 b - - 0 1',
    goal: 'annuler',
    until: 'promotion',
    idee: 'Tu défends. Garde ta tour sur la sixième rangée pour bloquer le roi. Dès que le pion y avance, descends-la tout en bas et donne des échecs par derrière.',
    level: 2,
  },
  {
    id: 'dame-pion',
    kind: 'dames',
    titre: 'Dame contre pion en septième',
    fen: '8/8/8/8/7K/8/3pk3/7Q w - - 0 1',
    goal: 'gagner',
    until: 'seul',
    idee: 'Donne des échecs jusqu’à forcer le roi à se mettre devant son pion : tu gagnes un coup pour rapprocher ton roi. Recommence.',
    level: 2,
  },
  {
    id: 'mauvais-fou',
    kind: 'legeres',
    titre: 'Le mauvais fou',
    fen: '6k1/8/5K2/7P/8/8/4B3/8 b - - 0 1',
    goal: 'annuler',
    until: 'promotion',
    idee: 'Tu défends avec une pièce de moins. Le fou ne contrôle pas la case de promotion : ton roi dans le coin suffit. N’en sors pas.',
    level: 2,
  },
  {
    id: 'deux-pions-lies',
    kind: 'pions',
    titre: 'Deux pions liés',
    fen: '8/8/2k5/8/1P6/P7/8/5K2 w - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Les deux pions se protègent l’un l’autre. Ne te presse pas : amène le roi avant de les pousser.',
    level: 1,
  },
  {
    id: 'tour-pion-plus',
    kind: 'tours',
    titre: 'Un pion de plus en finale de tours',
    fen: '8/5pk1/1r4p1/8/1P2K3/1R4P1/5P2/8 w - - 0 1',
    goal: 'gagner',
    until: 'promotion',
    idee: 'Le pion passé occupe la tour adverse. Pousse-le, puis escorte-le avec le roi : la tour noire ne peut pas tout bloquer.',
    level: 3,
  },
];
