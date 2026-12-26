/** Types partagés par toute l'app. */

export type Side = 'w' | 'b';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'daily';
export type Phase = 'ouverture' | 'milieu' | 'finale';

export type EndKind =
  | 'mat'
  | 'abandon'
  | 'temps'
  | 'quitte'
  | 'accord'
  | 'repetition'
  | 'pat'
  | 'materiel'
  | 'cinquante'
  | 'autre';

/** Une partie, vue du côté du joueur suivi. */
export interface Game {
  id: string;
  url: string | null;
  /** Fin de partie, secondes UNIX. */
  t: number;
  /** Début de partie, secondes UNIX, quand la source le donne. */
  t0?: number;
  /** Cadence telle que chess.com l'écrit : "600+5", "1/86400"… */
  tc: string;
  /** Temps de départ et incrément, en secondes (0 en correspondance). */
  base: number;
  inc: number;
  cls: TimeClass;
  rated: boolean;
  side: Side;
  me: number;
  opp: number;
  oppName: string;
  score: 0 | 0.5 | 1;
  end: EndKind;
  eco: string | null;
  /** Identifiant d'ouverture de chess.com, ex. "Sicilian-Defense-Najdorf-Variation". */
  opening: string | null;
  /** Coups en UCI séparés par des espaces. */
  moves: string;
  /** Temps restant après chaque demi-coup, en dixièmes de seconde. */
  clk: number[] | null;
  /** Précision calculée par chess.com [moi, adversaire], si la partie y a été analysée. */
  acc: [number, number] | null;
}

/** Thèmes d'erreur. Chaque erreur en reçoit un seul, le principal. */
export const THEMES = [
  'pieceEnPrise',
  'pion',
  'fourchette',
  'clouage',
  'enfilade',
  'decouverte',
  'defenseur',
  'piege',
  'mat',
  'couloir',
  'promotion',
  'calcul',
  'roi',
  'echange',
  'ouverture',
  'positionnel',
  'finale',
] as const;
export type Theme = (typeof THEMES)[number];

/** « raté » : l'occasion était pour moi. « subi » : je l'ai offerte à l'adversaire. */
export type Way = 'rate' | 'subi' | null;

/** Pourquoi une pièce ou un pion s'est retrouvé en prise. */
export type HangCause = 'posee' | 'oubliee' | 'defenseurParti' | 'echange' | 'ligneOuverte';

export interface ErrorRec {
  /** Index du demi-coup joué (0 = premier coup blanc). */
  ply: number;
  side: Side;
  played: string;
  best: string;
  /** Ligne du moteur à partir du meilleur coup. */
  line: string[];
  /** Suite du moteur après le coup joué. */
  refute: string[];
  /** Évaluations du point de vue du joueur fautif (centipions, mats encodés). */
  before: number;
  after: number;
  /** Points de chances de gain perdus (0 à 100). */
  drop: number;
  theme: Theme;
  way: Way;
  cause: HangCause | null;
  phase: Phase;
  /** Secondes dépensées sur ce coup, secondes restantes après. */
  spent: number | null;
  left: number | null;
  /** Coups acceptables vérifiés plus en profondeur (réservé à mes erreurs). */
  good: string[] | null;
  /** Nombre de coups à voir d'avance pour comprendre l'erreur, null s'il n'y a rien de concret à voir (voir stats/level.ts). */
  depth?: number | null;
}

export interface GameAnalysis {
  id: string;
  v: number;
  nodes: number;
  at: number;
  /** Évaluation de chaque position, point de vue des blancs. */
  ev: number[];
  /** Meilleur coup dans chaque position ('' si la partie est finie). */
  best: string[];
  /** Précision [moi, adversaire]. */
  acc: [number | null, number | null];
  /** Précision par phase [moi, adversaire]. */
  phases: Record<Phase, [number | null, number | null]>;
  /** Nombre d'imprécisions, d'erreurs et de gaffes [moi, adversaire]. */
  counts: { imprecision: [number, number]; erreur: [number, number]; gaffe: [number, number] };
  errs: ErrorRec[];
  /** Erreurs d'inattention que le joueur a mises de côté, retirées de `errs`. Présent dès que la partie est triée, jamais enregistré. */
  aside?: ErrorRec[];
}

export const ANALYSIS_VERSION = 1;

/** Au-delà de ces pertes de chances de gain (en points), un coup est… (seuils de Lichess) */
export const DROP = { imprecision: 5, erreur: 10, gaffe: 15 } as const;

export type Severity = keyof typeof DROP;

export const severity = (drop: number): Severity | null =>
  drop >= DROP.gaffe ? 'gaffe' : drop >= DROP.erreur ? 'erreur' : drop >= DROP.imprecision ? 'imprecision' : null;
