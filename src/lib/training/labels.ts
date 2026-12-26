/** Libellés français des thèmes, chantiers, causes… Un seul vocabulaire dans toute l'app. */
import type { EndKind, HangCause, Phase, Severity, Theme, TimeClass } from '../types';
import type { AxisId } from '../stats/profile';
import type { FinaleKind } from '../chess/position';
import type { BlockType } from './plan';

export const THEME_LABEL: Record<Theme, string> = {
  pieceEnPrise: 'Pièce en prise',
  pion: 'Pion en prise',
  fourchette: 'Fourchette',
  clouage: 'Clouage',
  enfilade: 'Enfilade',
  decouverte: 'Attaque à la découverte',
  defenseur: 'Défenseur éliminé',
  piege: 'Pièce enfermée',
  mat: 'Mat',
  couloir: 'Mat du couloir',
  promotion: 'Pion passé',
  calcul: 'Combinaison',
  roi: 'Attaque sur le roi',
  echange: 'Mauvais échange',
  ouverture: 'Ouverture',
  positionnel: 'Jeu positionnel',
  finale: 'Finale',
};

export const THEME_PLURAL: Record<Theme, string> = {
  pieceEnPrise: 'Pièces en prise',
  pion: 'Pions en prise',
  fourchette: 'Fourchettes',
  clouage: 'Clouages',
  enfilade: 'Enfilades',
  decouverte: 'Attaques à la découverte',
  defenseur: 'Défenseurs éliminés',
  piege: 'Pièces enfermées',
  mat: 'Mats',
  couloir: 'Mats du couloir',
  promotion: 'Pions passés',
  calcul: 'Combinaisons',
  roi: 'Attaques sur le roi',
  echange: 'Mauvais échanges',
  ouverture: 'Coups d’ouverture',
  positionnel: 'Choix positionnels',
  finale: 'Coups de finale',
};

/** Chaque motif en une phrase, pour qui ne connaît pas encore les mots. */
export const THEME_PLAIN: Partial<Record<Theme, string>> = {
  pieceEnPrise: 'En prise : une pièce que l’autre camp peut prendre sans rien donner en échange.',
  fourchette: 'Fourchette : une seule pièce en attaque deux à la fois.',
  clouage: 'Clouage : une pièce ne peut pas bouger sans en laisser prendre une plus précieuse derrière elle.',
  enfilade: 'Enfilade : la pièce attaquée s’écarte, et celle qui était derrière se fait prendre.',
  decouverte: 'Attaque à la découverte : une pièce bouge et laisse passer l’attaque de celle qui était derrière.',
  defenseur: 'Défenseur éliminé : on prend ou on chasse la pièce qui en protégeait une autre.',
  piege: 'Pièce enfermée : elle est attaquée et n’a aucune case sûre où aller.',
  couloir: 'Mat du couloir : le roi est bloqué sur sa dernière rangée par ses propres pions.',
  promotion: 'Pion passé : plus aucun pion adverse ne peut l’arrêter.',
  calcul: 'Combinaison : des coups forcés qui finissent par gagner une pièce.',
};

export const AXIS_LABEL: Record<AxisId, string> = {
  materiel: 'Pièces et pions en prise',
  tactique: 'Combinaisons',
  mat: 'Mats et sécurité du roi',
  ouverture: 'Ouvertures',
  strategie: 'Plans et échanges',
  finale: 'Finales',
  conversion: 'Gagner les positions gagnantes',
  temps: 'Gestion du temps',
};

export const CAUSE_LABEL: Record<HangCause, string> = {
  posee: 'posée sur une case attaquée',
  oubliee: 'déjà attaquée, menace pas vue',
  defenseurParti: 'son défenseur est parti',
  ligneOuverte: 'ton coup a ouvert la ligne',
  echange: 'échange mal calculé',
};

export const PHASE_LABEL: Record<Phase, string> = { ouverture: 'Ouverture', milieu: 'Milieu de partie', finale: 'Finale' };

export const SEVERITY_LABEL: Record<Severity, string> = { gaffe: 'Gaffe', erreur: 'Erreur', imprecision: 'Imprécision' };

export const CLASS_LABEL: Record<TimeClass | 'toutes', string> = {
  rapid: 'Rapide',
  blitz: 'Blitz',
  bullet: 'Bullet',
  daily: 'Différé',
  toutes: 'Toutes',
};

export const END_LABEL: Record<EndKind, string> = {
  mat: 'mat',
  abandon: 'abandon',
  temps: 'temps',
  quitte: 'partie quittée',
  accord: 'accord mutuel',
  repetition: 'répétition',
  pat: 'pat',
  materiel: 'matériel insuffisant',
  cinquante: 'règle des 50 coups',
  autre: 'autre',
};

export const FINALE_LABEL: Record<FinaleKind, string> = {
  pions: 'Finales de pions',
  tours: 'Finales de tours',
  legeres: 'Finales de pièces légères',
  dames: 'Finales de dames',
  mixte: 'Finales mixtes',
};

export const BLOCK_LABEL: Record<BlockType, string> = {
  revision: 'Tes erreurs',
  puzzles: 'Exercices',
  gaffe: 'Sûr ou gaffe ?',
  ouverture: 'Ouvertures',
  finale: 'Finale contre Stockfish',
  conversion: 'Gagner la position',
  partie: 'Partie réelle',
};
