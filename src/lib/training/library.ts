/** Conseils intégrés, par chantier : servent au programme sans Claude. */
import type { Level } from '../stats/level';
import type { MetricId } from '../stats/metrics';
import type { AxisId } from '../stats/profile';
import type { BlockType } from './plan';

export interface AxisGuide {
  titre: string;
  mecanisme: string;
  methode: string;
  /** Règle à suivre pendant une vraie partie. */
  regle: string;
  mesure: MetricId;
  /** Exercices adaptés, du plus utile au moins utile. */
  blocs: BlockType[];
  consigne: string;
}

export const GUIDE: Record<AxisId, AxisGuide> = {
  materiel: {
    titre: 'Ne plus rien laisser en prise',
    mecanisme:
      'Tu regardes ce que ton coup apporte, pas ce qu’il abandonne. La pièce perdue est souvent loin de l’endroit où tu réfléchis.',
    methode:
      'Avant de lâcher la pièce, cherche toutes les prises et tous les échecs que l’adversaire aura après ton coup. Trois secondes suffisent si tu le fais à chaque coup.',
    regle: 'Avant chaque coup : « Qu’est-ce qu’il peut prendre après ça ? »',
    mesure: 'piecesEnPrise',
    blocs: ['gaffe', 'revision', 'puzzles'],
    consigne: 'Cherche d’abord les prises et les échecs de l’adversaire.',
  },
  tactique: {
    titre: 'Voir les combinaisons à deux coups',
    mecanisme:
      'Les combinaisons reposent sur quelques motifs qui reviennent toujours. On les voit en partie quand on les a déjà reconnus des dizaines de fois à l’entraînement.',
    methode:
      'Dans chaque position, passe en revue les échecs, puis les prises, puis les menaces, pour les deux camps. Calcule jusqu’à ce qu’il n’y ait plus rien à prendre.',
    regle: 'À chaque coup : échecs, prises, menaces. Les tiens, puis les siens.',
    mesure: 'tactiquesRatees',
    blocs: ['puzzles', 'revision', 'gaffe'],
    consigne: 'Trouve toute la ligne avant de jouer le premier coup.',
  },
  mat: {
    titre: 'Mettre ton roi à l’abri et finir le sien',
    mecanisme:
      'Un roi se fait mater quand ses cases de fuite disparaissent une à une. Le dernier coup est facile à voir, les deux précédents beaucoup moins.',
    methode:
      'Compte les cases de fuite des deux rois. S’il en reste une ou deux, tout échec devient sérieux : calcule-le jusqu’au bout.',
    regle: 'Dès que les dames sont sur l’échiquier : combien de cases de fuite pour chaque roi ?',
    mesure: 'tactiquesSubies',
    blocs: ['puzzles', 'revision', 'gaffe'],
    consigne: 'Commence par les échecs, et regarde quelles cases il reste au roi.',
  },
  ouverture: {
    titre: 'Sortir de l’ouverture en bonne position',
    mecanisme:
      'Tes premiers coups te coûtent déjà du terrain : pièces qui bougent deux fois, roque retardé, pion central lâché. Tu joues ensuite le milieu de partie avec un handicap.',
    methode:
      'Garde une seule ouverture par couleur et retiens l’idée de chaque coup plutôt que la suite exacte. Corrige d’abord les positions que tu rencontres souvent.',
    regle: 'Dix premiers coups : une pièce nouvelle à chaque fois, et le roque.',
    mesure: 'precisionOuverture',
    blocs: ['ouverture', 'revision', 'partie'],
    consigne: 'Demande-toi quelle pièce ne joue pas encore.',
  },
  strategie: {
    titre: 'Choisir un plan et les bons échanges',
    mecanisme:
      'Quand il n’y a rien à prendre, tu joues un coup au hasard ou tu échanges pour simplifier. L’adversaire améliore ses pièces pendant ce temps.',
    methode:
      'Repère ta pièce la moins active et donne-lui une meilleure case. N’échange que si la pièce que tu gardes est meilleure que celle que tu donnes.',
    regle: 'Rien à calculer ? Améliore ta pire pièce.',
    mesure: 'precisionMilieu',
    blocs: ['revision', 'partie', 'puzzles'],
    consigne: 'Compare les deux camps pièce par pièce avant de choisir.',
  },
  finale: {
    titre: 'Jouer les finales avec méthode',
    mecanisme:
      'En finale, le roi devient une pièce d’attaque et chaque temps compte. Les réflexes du milieu de partie font perdre des positions simples.',
    methode:
      'Active ton roi dès l’échange des dames. Crée un pion passé, puis place ta tour derrière. Apprends quelques positions de base : elles reviennent souvent.',
    regle: 'Dames échangées : le roi au centre.',
    mesure: 'precisionFinale',
    blocs: ['finale', 'puzzles', 'revision'],
    consigne: 'Joue la position jusqu’au bout, sans reprendre de coup.',
  },
  conversion: {
    titre: 'Transformer l’avantage en victoire',
    mecanisme:
      'Une fois devant, tu relâches l’attention ou tu cherches à conclure trop vite. L’adversaire, lui, n’a plus rien à perdre et tente tout.',
    methode:
      'Avec du matériel en plus, échange les pièces, garde les pions, et retire à l’adversaire ses menaces une par une avant d’attaquer.',
    regle: 'Position gagnante : d’abord sa menace, ensuite mon plan.',
    mesure: 'conversion',
    blocs: ['conversion', 'gaffe', 'revision'],
    consigne: 'Simplifie, et supprime ses menaces avant de conclure.',
  },
  temps: {
    titre: 'Garder du temps pour les moments qui comptent',
    mecanisme:
      'Tu dépenses ton temps sur des coups ordinaires et il t’en manque quand la position se complique. Sous 10 % du temps, le nombre de fautes grimpe.',
    methode:
      'Joue vite l’ouverture que tu connais, puis réserve tes longues réflexions aux coups où il y a une prise, un échec ou un échange possible.',
    regle: 'Au 20e coup, il me reste au moins la moitié de mon temps.',
    mesure: 'zeitnot',
    blocs: ['puzzles', 'revision', 'partie'],
    consigne: 'Décide en moins d’une minute par position.',
  },
};

/** Sous 800 : une idée à la fois, en mots simples, et rien qui demande de voir plus de deux coups d'avance. */
const BEGINNER: Record<AxisId, AxisGuide> = {
  ...GUIDE,
  materiel: {
    titre: 'Ne plus donner de pièces',
    mecanisme:
      'Tu suis ton idée sans regarder ce que le dernier coup adverse attaque. La pièce perdue est souvent loin de l’endroit où tu réfléchis.',
    methode:
      'Deux questions à chaque coup. Quand il vient de jouer : « Qu’est-ce qu’il attaque maintenant ? » Juste avant de lâcher ta pièce : « Qu’est-ce qu’il pourra me prendre ? » Fais le tour de toutes tes pièces, pas seulement de celle que tu bouges.',
    regle: 'Qu’est-ce qu’il attaque ? Et après mon coup, que peut-il prendre ?',
    mesure: 'piecesEnPrise',
    blocs: ['gaffe', 'revision', 'puzzles'],
    consigne: 'Regarde ce que l’adversaire peut prendre, pièce par pièce.',
  },
  tactique: {
    titre: 'Prendre ce qui est gratuit',
    mecanisme:
      'Tes adversaires laissent aussi des pièces sans défense, et tu continues ton plan sans le voir. Presque toutes les combinaisons commencent par une pièce que rien ne protège.',
    methode:
      'Avant chaque coup, repère les pièces adverses que rien ne protège, puis les échecs possibles. Si un seul coup attaque deux choses à la fois, il ne peut en sauver qu’une : c’est une fourchette.',
    regle: 'Qu’est-ce que je peux prendre gratuitement ?',
    mesure: 'tactiquesRatees',
    blocs: ['puzzles', 'revision', 'gaffe'],
    consigne: 'Cherche d’abord les pièces que rien ne protège, puis les échecs.',
  },
  mat: {
    titre: 'Voir les mats en un ou deux coups',
    mecanisme:
      'Quand un roi est à découvert, le mat est souvent déjà sur l’échiquier, pour toi comme pour l’adversaire. On passe à côté quand on ne regarde pas tous les échecs.',
    methode:
      'Passe en revue tous tes échecs, même ceux qui ont l’air absurdes, et regarde où le roi peut fuir. Puis fais pareil pour les siens, surtout au début : la case f7, ou f2 pour les blancs, n’est protégée que par le roi.',
    regle: 'Avant chaque coup, tous les échecs : les miens, puis les siens.',
    mesure: 'matsRates',
    blocs: ['puzzles', 'revision', 'finale'],
    consigne: 'Essaie chaque échec dans ta tête, et regarde où le roi peut aller.',
  },
  ouverture: {
    titre: 'Sortir tes pièces et roquer',
    mecanisme:
      'Tu avances des pions ou tu rejoues la même pièce pendant que l’adversaire sort les siennes. Quand l’attaque arrive, ton roi est encore au centre et rien ne le défend.',
    methode:
      'Un pion au centre, les deux cavaliers, les deux fous, puis le roque. Ne touche pas au pion f : il protège ton roi. Pas d’attaque avec la dame avant d’avoir sorti deux ou trois pièces.',
    regle: 'Dix premiers coups : centre, cavaliers, fous, roque.',
    mesure: 'precisionOuverture',
    blocs: ['ouverture', 'revision', 'partie'],
    consigne: 'Quelle pièce n’est pas encore sortie ?',
  },
  strategie: {
    titre: 'Donner un rôle à chaque pièce',
    mecanisme: 'Quand il n’y a rien à prendre, tu joues un coup d’attente, et une de tes pièces reste sur sa case de départ.',
    methode: 'Cherche ta pièce qui ne fait rien et donne-lui une case plus proche du centre, là où personne ne peut la prendre.',
    regle: 'Rien à prendre ? Je sors la pièce qui ne joue pas.',
    mesure: 'precisionMilieu',
    blocs: ['revision', 'partie', 'puzzles'],
    consigne: 'Quelle pièce ne sert encore à rien ?',
  },
  finale: {
    titre: 'Savoir conclure',
    mecanisme: 'Avec peu de pièces, il faut un but clair : mener un pion à la promotion, puis mater. Sans méthode, on tourne en rond et la partie finit nulle.',
    methode: 'Sors ton roi : il ne risque plus grand-chose. Pousse le pion qui n’a plus de pion adverse devant lui, avec le roi à côté. Puis mate avec la dame ou avec deux tours.',
    regle: 'Peu de pièces : mon roi avance, et mon pion aussi.',
    mesure: 'precisionFinale',
    blocs: ['finale', 'puzzles', 'revision'],
    consigne: 'Joue jusqu’au mat ou à la promotion.',
  },
  conversion: {
    titre: 'Gagner avec une pièce de plus',
    mecanisme: 'Une fois devant, tu continues d’attaquer et tu laisses une pièce à ton tour. L’avantage disparaît en un seul coup.',
    methode:
      'Avec une pièce de plus, échange : moins il en reste, plus la tienne compte. Garde tes pions, amène-en un à la promotion, puis mate. Quand le roi adverse est presque seul, laisse-lui toujours une case : sinon c’est pat, et la partie est nulle.',
    regle: 'Une pièce de plus : j’échange, et je regarde ce qu’il attaque.',
    mesure: 'conversion',
    blocs: ['conversion', 'finale', 'gaffe'],
    consigne: 'Échange les pièces, garde les pions, et surveille ses menaces.',
  },
};

export const guideFor = (level: Level): Record<AxisId, AxisGuide> => (level === 'debutant' ? BEGINNER : GUIDE);
