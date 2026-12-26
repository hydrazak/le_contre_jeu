/**
 * Commente une erreur en français : pourquoi le coup joué est mauvais, pourquoi celui de Stockfish est meilleur.
 *
 * Rien n'est supposé : chaque phrase décrit un fait vérifié sur l'échiquier (qui attaque, qui défend, ce qui est pris
 * dans la suite du moteur). Quand rien de concret n'apparaît, le commentaire le dit.
 */
import { attacks, between } from 'chessops/attacks';
import { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import type { Color, Role, Square } from 'chessops/types';
import { makeSquare, opposite, squareFile, squareRank } from 'chessops/util';
import { realGain, realPawn } from '../analysis/analyse';
import {
  attackersOf,
  balance,
  bestCapture,
  exchange,
  hangCause,
  isTrade,
  loose,
  motif,
  pieceBalance,
  pinsOn,
  realTargets,
  uncovered,
  walk,
  type Gain,
  type Motif,
  type Step,
} from '../chess/motifs';
import { VALUE, legalMove, numberedMove, type Notation } from '../chess/position';
import { mateIn, winPct } from '../chess/score';
import { pct, plural } from '../format';
import type { Phase, Theme } from '../types';

export interface Mistake {
  pos: Chess;
  played: string;
  /** Suite du moteur, en commençant par le meilleur coup. */
  line: readonly string[];
  /** Suite du moteur après le coup joué. */
  refute: readonly string[];
  /** Évaluations du point de vue du joueur. */
  before: number;
  after: number;
  phase: Phase;
}

export interface Comment {
  /** Pourquoi le coup joué est une erreur. Ne dévoile jamais le meilleur coup. */
  bad: string;
  /** Pourquoi le meilleur coup l'est. */
  good: string;
  /** Chances de gain avec l'un et avec l'autre. */
  odds: string;
  /** Ce dont parle `bad`, quand c'est plus simple que le motif retenu pour les statistiques. */
  theme: Theme | null;
}

/* ---------- Mots ---------- */

const NOUN: Record<Role, [name: string, feminine: boolean]> = {
  pawn: ['pion', false],
  knight: ['cavalier', false],
  bishop: ['fou', false],
  rook: ['tour', true],
  queen: ['dame', true],
  king: ['roi', false],
};
const she = (r: Role): boolean => NOUN[r][1];
const e = (r: Role): string => (she(r) ? 'e' : '');
const it = (r: Role): string => (she(r) ? 'la' : 'le');
const he = (r: Role): string => (she(r) ? 'elle' : 'il');
const ifIt = (r: Role): string => (she(r) ? 'si elle' : 's’il');
const one = (r: Role): string => `${she(r) ? 'une' : 'un'} ${NOUN[r][0]}`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const and = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`);

/** « une tour et deux pions », de la plus précieuse à la moins précieuse. */
function pieces(roles: readonly Role[]): string {
  const count = new Map<Role, number>();
  for (const r of roles) count.set(r, (count.get(r) ?? 0) + 1);
  const words = ['', '', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit'];
  return and(
    [...count].sort((a, b) => VALUE[b[0]] - VALUE[a[0]]).map(([r, n]) => (n === 1 ? one(r) : `${words[n] ?? n} ${NOUN[r][0]}s`)),
  );
}

/** Le joueur dit « tu » ; tout ce qui est à l'adversaire est « son », « sa ». */
class Voice {
  constructor(
    readonly me: Color,
    readonly notation: Notation,
  ) {}

  /** « ton cavalier », « sa tour ». */
  piece(role: Role, color: Color): string {
    const mine = color === this.me;
    return `${mine ? (she(role) ? 'ta' : 'ton') : she(role) ? 'sa' : 'son'} ${NOUN[role][0]}`;
  }

  /** « ton cavalier en e5 ». Le roi se passe de case : il n'y en a qu'un. */
  at(pos: Chess, sq: Square): string {
    const p = pos.board.get(sq)!;
    return p.role === 'king' ? this.piece('king', p.color) : `${this.piece(p.role, p.color)} en ${makeSquare(sq)}`;
  }

  /** « 14…Cxe5 ». */
  move(s: Step): string {
    return numberedMove(s.before, s.uci, this.notation);
  }
}

/* ---------- Faits sur une position ---------- */

/** Gain matériel que `by` obtiendrait en prenant sur cette case, 0 s'il n'y a rien à y gagner. */
const threat = (pos: Chess, sq: Square, by: Color): number => Math.max(0, bestCapture(pos, sq, by)?.gain ?? 0);

/** Case de la pièce prise (celle du pion pour une prise en passant). */
const takenOn = (s: Step): Square =>
  s.role === 'pawn' && !s.before.board.has(s.move.to) ? squareRank(s.move.from) * 8 + squareFile(s.move.to) : s.move.to;

/** Coup qui matérait tout de suite si le camp qui vient de jouer rejouait. */
function mateThreat(s: Step): string | null {
  if (s.after.isCheck() || s.after.isEnd()) return null;
  const setup = s.after.toSetup();
  setup.turn = s.before.turn;
  setup.epSquare = undefined;
  return Chess.fromSetup(setup).unwrap(mateInOne, () => null);
}

function mateInOne(pos: Chess): string | null {
  for (const [from, dests] of pos.allDests()) {
    for (const to of dests) {
      const promotion = pos.board.getRole(from) === 'pawn' && (to >= 56 || to < 8) ? ('queen' as const) : undefined;
      const next = pos.clone();
      next.play({ from, to, promotion });
      if (next.isCheckmate()) return makeSquare(to);
    }
  }
  return null;
}

const HOME: Record<Color, SquareSet> = { white: SquareSet.fromRank(0), black: SquareSet.fromRank(7) };

/** Cavaliers et fous encore sur leur case de départ. */
const asleep = (pos: Chess, color: Color): SquareSet => {
  const at = color === 'white' ? 0 : 56;
  return SquareSet.empty()
    .with(at + 1)
    .with(at + 6)
    .intersect(pos.board.pieces(color, 'knight'))
    .union(SquareSet.empty().with(at + 2).with(at + 5).intersect(pos.board.pieces(color, 'bishop')));
};

const castles = (s: Step): boolean => s.role === 'king' && s.before.board.getColor(s.move.to) === s.before.turn;

/** Plus aucun pion adverse devant, ni sur les colonnes voisines. */
function isPassed(pos: Chess, sq: Square, color: Color): boolean {
  for (const p of pos.board.pieces(opposite(color), 'pawn')) {
    if (Math.abs(squareFile(p) - squareFile(sq)) > 1) continue;
    if (color === 'white' ? squareRank(p) > squareRank(sq) : squareRank(p) < squareRank(sq)) return false;
  }
  return true;
}

const fromCentre = (sq: Square): number => Math.max(Math.abs(squareFile(sq) - 3.5), Math.abs(squareRank(sq) - 3.5));

/* ---------- Ce que fait un coup ---------- */

interface Effect {
  kind: 'mat' | 'prise' | 'echec' | 'menace' | 'attaque' | 'abri' | 'defense' | 'plan';
  /** Suite de « 14.Cxe5 … ». */
  text: string;
}

/**
 * Effets vérifiables d'un coup, du plus fort au plus discret. `back` : il reprend une pièce qui vient de prendre.
 * `next` : le coup qui suit dans la ligne du moteur.
 */
function effects(s: Step, v: Voice, phase: Phase, next: Step | undefined, back = false): Effect[] {
  const out: Effect[] = [];
  const me = s.before.turn;
  const foe = opposite(me);
  const { from, to } = s.move;
  if (s.after.isCheckmate()) return [{ kind: 'mat', text: 'fait mat' }];

  const check = s.after.isCheck();
  if (s.capture) {
    out.push({ kind: 'prise', text: `${captureText(s, v, back, next)}${check ? ' avec échec' : ''}` });
  }
  else if (check) out.push({ kind: 'echec', text: `met ${v.piece('king', foe)} en échec` });
  if (s.move.promotion) out.push({ kind: 'prise', text: `transforme le pion en ${NOUN[s.move.promotion][0]}` });
  const mate = mateThreat(s);
  if (mate) out.push({ kind: 'menace', text: `menace mat en ${mate}` });

  // Une pièce qui se fait prendre n'attaque rien.
  const now = castles(s) ? undefined : s.after.board.get(to);
  if (now && !threat(s.after, to, foe)) {
    const old = attacks(s.before.board.get(from)!, from, s.before.board.occupied);
    const hits = realTargets(s.after, to)
      .filter((q) => s.after.board.getRole(q) !== 'king' && !old.has(q))
      .sort((a, b) => VALUE[s.after.board.getRole(b)!] - VALUE[s.after.board.getRole(a)!]);
    if (hits.length) out.push({ kind: 'attaque', text: `attaque ${and(hits.slice(0, 2).map((q) => v.at(s.after, q)))}` });
    const hidden = uncovered(s, me);
    if (hidden && s.after.board.getRole(hidden.target) !== 'king') {
      out.push({ kind: 'attaque', text: `ouvre la ligne de ${v.at(s.after, hidden.from)} vers ${v.at(s.after, hidden.target)}` });
    }
  }

  const saved = rescue(s, v);
  if (saved) out.push(saved);

  if (castles(s)) out.push({ kind: 'plan', text: `met ${v.piece('king', me)} à l’abri` });
  else if (phase !== 'finale' && asleep(s.before, me).has(from)) out.push({ kind: 'plan', text: `fait entrer ${v.piece(s.role, me)} dans la partie` });
  else if (phase === 'ouverture' && s.role === 'pawn' && !s.capture && [27, 28, 35, 36].includes(to)) out.push({ kind: 'plan', text: 'prend de la place au centre' });
  if (s.role === 'pawn' && !s.move.promotion && isPassed(s.after, to, me) && (me === 'white' ? squareRank(to) >= 4 : squareRank(to) <= 3)) {
    out.push({ kind: 'plan', text: 'pousse un pion passé, que plus aucun pion ne peut arrêter' });
  }
  if (phase === 'finale' && s.role === 'king' && !s.capture && fromCentre(to) < fromCentre(from)) {
    out.push({ kind: 'plan', text: `rapproche ${v.piece('king', me)} du centre, où il est utile en finale` });
  }
  if (s.role === 'rook' && squareFile(from) !== squareFile(to) && SquareSet.fromFile(squareFile(to)).intersect(s.after.board.pawn).isEmpty()) {
    out.push({ kind: 'plan', text: `place ${v.piece('rook', me)} sur une colonne ouverte` });
  }
  return out;
}

function captureText(s: Step, v: Voice, back: boolean, next: Step | undefined): string {
  if (back) return 'reprend';
  const me = s.before.turn;
  const sq = takenOn(s);
  const what = v.at(s.before, sq);
  const traded = !next || (next.capture !== null && next.move.to === s.move.to);
  if (traded && (s.capture !== 'pawn' || s.role === 'pawn') && Math.abs(VALUE[s.capture!] - VALUE[s.role]) <= 1 && exchange(s.before, s.move) <= 0) {
    return s.capture === s.role ? `échange les ${NOUN[s.role][0]}s` : `échange ${v.piece(s.role, me)} contre ${what}`;
  }
  // La pièce prise en menaçait-elle une plus précieuse ?
  const hit = [...attacks(s.before.board.get(sq)!, sq, s.before.board.occupied).intersect(s.before.board[me])]
    .filter((q) => q !== s.move.from && s.before.board.getRole(q) !== 'king' && threat(s.before, q, opposite(me)) > 0 && !threat(s.after, q, opposite(me)))
    .sort((a, b) => VALUE[s.before.board.getRole(b)!] - VALUE[s.before.board.getRole(a)!])[0];
  return hit === undefined ? `prend ${what}` : `prend ${what}, qui attaquait ${v.at(s.before, hit)},`;
}

/** Le coup règle-t-il une menace déjà présente ? */
function rescue(s: Step, v: Voice): Effect | null {
  const me = s.before.turn;
  const foe = opposite(me);
  const { from, to } = s.move;
  if (castles(s)) return null;
  let worst: { sq: Square; gain: number } | null = null;
  for (const sq of s.before.board[me]) {
    if (s.before.board.getRole(sq) === 'king') continue;
    const gain = threat(s.before, sq, foe);
    if (gain > (worst?.gain ?? 0) && (sq === from ? !threat(s.after, to, foe) : !threat(s.after, sq, foe))) worst = { sq, gain };
  }
  if (!worst) return null;
  const by = bestCapture(s.before, worst.sq, foe)!.from;
  const what = v.at(s.before, worst.sq);
  const who = v.at(s.before, by);
  if (worst.sq === from) return { kind: 'abri', text: `met ${v.piece(s.role, me)} à l’abri de ${who}` };
  // L'attaquant est pris : la prise elle-même le raconte.
  if (s.capture && attackersOf(s.before, worst.sq, foe).has(takenOn(s))) return null;
  for (const a of attackersOf(s.before, worst.sq, foe)) {
    if (between(a, worst.sq).has(to)) return { kind: 'defense', text: `barre la route à ${v.at(s.before, a)} vers ${what}` };
  }
  const guards = attackersOf(s.after, worst.sq, me);
  const role = s.before.board.getRole(worst.sq)!;
  if (guards.diff(attackersOf(s.before, worst.sq, me)).nonEmpty()) return { kind: 'defense', text: `défend ${what}, que ${who} pouvait prendre` };
  if (s.after.isCheck()) {
    const free = [...s.after.allDests()].some(([, dests]) => dests.has(worst.sq));
    return free ? null : { kind: 'defense', text: `ne laisse pas à ton adversaire le temps de prendre ${what}` };
  }
  return { kind: 'defense', text: `protège ${what} : ${who} ne peut plus ${it(role)} prendre sans perte` };
}

/* ---------- Matériel ---------- */

interface Outcome {
  /** Pièces perdues par la victime, et prises qu'elle a faites en échange. */
  lost: Role[];
  won: Role[];
  /** Points nets, confirmés par le moteur. */
  net: number;
  /** Étape où le compte est arrêté. */
  stop: number;
}

/**
 * Prises jusqu'au moment où le gain est acquis, échanges égaux retirés. `prior` : coup joué juste avant la ligne, s'il
 * prenait déjà quelque chose. Renvoie null si le compte ne retombe pas sur le gain mesuré.
 */
function outcome(steps: readonly Step[], gain: Gain, start: number, prior: Step | null): Outcome | null {
  const winner = steps[0].before.turn;
  let stop = gain.at;
  let least = Infinity;
  for (let i = gain.at; i < Math.min(steps.length, gain.at + 5); i++) {
    const d = balance(steps[i].after.board, winner) - start;
    if (d < least) [least, stop] = [d, i];
  }
  const all = tally(steps, stop, prior);
  return all && all.net === least && all.lost.length ? all : null;
}

/** Prises jusqu'à l'étape `stop`, échanges égaux retirés. */
function tally(steps: readonly Step[], stop: number, prior: Step | null): Outcome | null {
  const lost: Role[] = [];
  const won: Role[] = [];
  if (prior?.capture) won.push(prior.capture);
  for (const [i, s] of steps.slice(0, stop + 1).entries()) {
    if (s.move.promotion) return null;
    if (s.capture) (i % 2 === 0 ? lost : won).push(s.capture);
  }
  // Échanges : d'abord dame contre dame, puis cavalier contre fou.
  for (const same of [(a: Role, b: Role) => a === b, (a: Role, b: Role) => VALUE[a] === VALUE[b]]) {
    for (const r of [...won]) {
      const i = lost.findIndex((x) => same(x, r));
      if (i < 0) continue;
      lost.splice(i, 1);
      won.splice(won.indexOf(r), 1);
    }
  }
  const net = lost.reduce((a, r) => a + VALUE[r], 0) - won.reduce((a, r) => a + VALUE[r], 0);
  return { lost, won, net, stop };
}

/** Une pièce encore plus précieuse tombe-t-elle au coup suivant ? Plus loin, le compte n'explique plus l'erreur. */
function nextCatch(steps: readonly Step[], start: number, prior: Step | null, base: Outcome | null): { key: Step; all: Outcome } | null {
  const key = steps[2];
  if (!base || base.stop >= 2 || !key?.capture || VALUE[key.capture] < base.net) return null;
  const winner = key.before.turn;
  const nets = steps.map((s) => balance(s.after.board, winner) - start);
  const low = Math.min(...nets.slice(2, 6), ...(steps.length <= 6 ? [settled(steps, winner) - start] : []));
  if (low < base.net + 2) return null;
  const all = tally(steps, nets.indexOf(low, 2), prior);
  return all?.lost.length && all.net === low ? { key, all } : null;
}

/** « Tu perds un cavalier. Ensuite, 10.Cxd7 prend ta dame en d7. Au total, tu perds une dame. » */
function totalText(verb: 'perds' | 'gagnes', steps: readonly Step[], gain: Gain, start: number, prior: Step | null, v: Voice, lead = 'Dans la suite, tu'): string[] {
  const base = outcome(steps, gain, start, prior);
  const out = [`${gain.at > 0 ? lead : 'Tu'} ${verb} ${haul(base, gain)}.`];
  const more = nextCatch(steps, start, prior, base);
  if (more) out.push(`Ensuite, ${v.move(more.key)} prend ${v.at(more.key.before, takenOn(more.key))}.`, `Au total, tu ${verb} ${haul(more.all, gain)}.`);
  return out;
}

/** « une tour contre un cavalier (2 points) ». */
function haul(o: Outcome | null, gain: Gain): string {
  if (!o) return `${plural(gain.points, 'point')} de matériel`;
  return o.won.length ? `${pieces(o.lost)} contre ${pieces(o.won)} (${plural(o.net, 'point')})` : pieces(o.lost);
}

/* ---------- Motifs racontés ---------- */

/** Raconte le motif d'une ligne. `s` : étape où il apparaît. */
function motifText(m: Motif, steps: readonly Step[], v: Voice): string | null {
  if (!('at' in m)) return null;
  const s = steps[m.at];
  const me = s.before.turn;
  const foe = opposite(me);
  const mv = `${m.at ? 'Ensuite, ' : ''}${v.move(s)}`;
  const mover = v.piece(s.move.promotion ?? s.role, me);
  switch (m.theme) {
    case 'fourchette': {
      const hits = [...m.targets].sort((a, b) => VALUE[s.after.board.getRole(b)!] - VALUE[s.after.board.getRole(a)!]).slice(0, 3);
      const save = foe === v.me ? 'Tu ne peux pas tout sauver' : 'Il ne peut pas tout sauver';
      return `${mv} est une fourchette : ${mover} attaque en même temps ${and(hits.map((q) => v.at(s.after, q)))}. ${save}.`;
    }
    case 'decouverte':
      return `${mv} est une attaque à la découverte : en bougeant, ${mover} laisse passer ${v.at(s.after, m.from)}, qui attaque ${v.at(s.after, m.target)}.`;
    case 'enfilade': {
      const front = s.after.board.getRole(m.front)!;
      return `${mv} est une enfilade : ${mover} attaque ${v.at(s.after, m.front)}, et quand ${he(front)} s’écarte, ${v.at(s.after, m.behind)} se fait prendre.`;
    }
    case 'defenseur': {
      const target = v.at(s.before, m.target);
      const guard = m.how === 'pris' ? v.at(s.before, m.guard) : v.at(s.after, m.guard);
      if (m.how === 'pris') return `${mv} prend ${guard}, qui défendait ${target}.`;
      if (m.how === 'attire') return `${mv} attire ${guard} ailleurs : ${target} n’a plus de défenseur.`;
      if (m.how === 'coupe') return `${mv} se met entre ${guard} et ${target}, qui n’est plus défendu${e(s.before.board.getRole(m.target)!)}.`;
      return `${mv} oblige ${guard} à partir : ${target} n’a plus de défenseur.`;
    }
    case 'clouage': {
      if ('square' in m) return m.at ? `${mv} profite d’un clouage : la pièce qui défend cette case ne peut pas bouger.` : null;
      const pinned = s.after.board.getRole(m.pinned)!;
      const behind = v.at(s.after, m.behind);
      const why = s.after.board.getRole(m.behind) === 'king' ? `${he(pinned)} ne peut pas bouger sans mettre ${behind} en échec` : `${ifIt(pinned)} bouge, ${behind} se fait prendre`;
      if (m.from === s.move.to) return `${mv} cloue ${v.at(s.after, m.pinned)} : ${why}.`;
      return `Après ${v.move(s)}, ${v.at(s.after, m.pinned)} est cloué${e(pinned)} par ${v.at(s.after, m.from)} : ${why}.`;
    }
    case 'piege': {
      const role = s.after.board.getRole(m.square)!;
      return `${mv} enferme ${v.at(s.after, m.square)} : ${he(role)} est attaqué${e(role)} et n’a plus aucune case sûre.`;
    }
    case 'promotion':
      return `${m.at ? 'Au bout de la suite' : v.move(s)}, ${v.piece('pawn', me)} arrive en ${makeSquare(s.move.to)} et devient une ${NOUN[s.move.promotion ?? 'queen'][0]}.`;
  }
}

/**
 * Une prise directe : pourquoi elle rapporte. `s` prend une pièce de la victime.
 * « Aucune pièce ne peut reprendre », « une tour vaut 5 points, un cavalier 3 »…
 */
function captureReason(s: Step, v: Voice): string {
  const victim = opposite(s.before.turn);
  const target = s.capture!;
  const mine = victim === v.me;
  const you = mine ? 'tu' : 'il';
  const back = [...s.after.allDests()].filter(([, dests]) => dests.has(s.move.to)).length;
  const guards = attackersOf(s.after, s.move.to, victim);
  if (!back) {
    if (guards.isEmpty()) return `${cap(he(target))} n’est pas défendu${e(target)}.`;
    const guard = guards.first()!;
    const role = s.after.board.getRole(guard)!;
    if (role === 'king') return `${cap(v.piece('king', victim))} ne peut pas reprendre : la case est défendue.`;
    const pin = pinsOn(s.after, guard, s.before.turn)[0];
    if (pin && s.after.board.getRole(pin.behind) === 'king') return `${cap(v.at(s.after, guard))} est cloué${e(role)} devant ${v.piece('king', victim)} : ${he(role)} ne peut pas reprendre.`;
    return s.after.isCheck() ? `${mine ? 'Tu dois' : 'Il doit'} d’abord répondre à l’échec, et ne ${mine ? 'peux' : 'peut'} pas reprendre.` : 'Rien ne peut reprendre.';
  }
  if (VALUE[target] > VALUE[s.role]) {
    return `Même ${mine ? 'si tu' : 's’il'} reprend${mine ? 's' : ''}, ${you} y ${mine ? 'perds' : 'perd'} : ${one(target)} vaut ${VALUE[target]} points, ${one(s.role)} ${VALUE[s.role]}.`;
  }
  return `${cap(he(target))} n’est pas assez défendu${e(target)}.`;
}

/* ---------- Pourquoi c'est une erreur ---------- */

interface Read {
  c: Mistake;
  v: Voice;
  me: Color;
  foe: Color;
  played: Step;
  best: Step;
  theirs: Step[];
  mine: Step[];
  /** Ce que l'adversaire gagne après le coup joué, ce que le meilleur coup gagnait. */
  lost: Gain | null;
  missed: Gain | null;
  start: number;
  /** Matériel gagné ou perdu au bout de la suite du meilleur coup. */
  ends: number;
  owed: number;
  /** Seul un pion aussitôt repris change de main : ne pas parler de pion perdu. */
  loose: boolean;
}

/** Un pion qu'on peut reprendre aussitôt n'est pas perdu, même si le moteur préfère jouer autre chose. */
const sure = (steps: readonly Step[], gain: Gain | null, owed: number): Gain | null => (gain && (gain.at > 0 || direct(steps, gain, owed)) ? gain : null);

/** Équilibre matériel au bout d'une ligne, une fois la dernière prise évidente faite. */
function settled(steps: readonly Step[], me: Color): number {
  const last = steps[steps.length - 1]?.after;
  if (!last) return Number.NEGATIVE_INFINITY;
  return balance(last.board, me) + (last.turn === me ? loose(last) : -loose(last));
}

function read(c: Mistake, notation: Notation): Read {
  const me = c.pos.turn;
  const [played] = walk(c.pos, [c.played], 1);
  const theirs = walk(played.after, c.refute);
  const mine = walk(c.pos, c.line);
  const start = balance(c.pos.board, me);
  const pieceStart = pieceBalance(c.pos.board, me);
  // Du matériel gagné ou perdu dans les deux suites n'explique pas l'écart entre les deux coups.
  const kept = settled(theirs, me) - start;
  const owed = balance(played.after.board, me) - start;
  const pawnLost = realPawn(theirs, -start, -c.after);
  const pawnMissed = realPawn(mine, start, c.before);
  const lost = realGain(theirs, -start, -pieceStart, -c.after) ?? sure(theirs, pawnLost, owed);
  const missed = realGain(mine, start, pieceStart, c.before) ?? sure(mine, pawnMissed, 0);
  return {
    c,
    v: new Voice(me, notation),
    me,
    foe: opposite(me),
    played,
    best: mine[0],
    theirs,
    mine,
    lost,
    missed: missed && kept >= missed.points ? null : missed,
    start,
    ends: settled(mine, me) - start,
    owed,
    loose: !lost && !missed && (pawnLost !== null || pawnMissed !== null),
  };
}

/** Le gain vient-il d'une prise immédiate ? Les échanges qui suivent sur d'autres cases n'y changent rien. */
function direct(steps: readonly Step[], gain: Gain, owed: number): boolean {
  if (!steps[0].capture) return false;
  const now = exchange(steps[0].before, steps[0].move) - owed;
  return now >= (gain.at ? gain.points : 1);
}

/** Comment la pièce s'est retrouvée en prise. */
function hangText(r: Read): string {
  const { v, played, theirs, me } = r;
  const hit = theirs[0];
  const sq = takenOn(hit);
  const role = hit.capture!;
  const what = v.at(hit.before, sq);
  const who = v.at(hit.before, hit.move.from);
  const mv = v.move(played);
  const worth = Math.min(2, exchange(hit.before, hit.move) - r.owed);
  const { from } = played.move;
  switch (hangCause(played, hit.move, worth)) {
    case 'echange':
      return `Tu prends ${one(played.capture!)} avec ${v.piece(played.role, me)}, mais ${who} reprend.`;
    case 'posee':
      return `Tu mets ${v.piece(role, me)} en ${makeSquare(sq)}, où ${who} peut ${it(role)} prendre. ${captureReason(hit, v)}`;
    case 'oubliee': {
      const already = attackersOf(played.before, sq, r.foe).has(hit.move.from);
      return `${cap(what)} était déjà ${already ? `attaqué${e(role)} par ${who}` : 'en danger'}, et ${mv} n’y change rien. ${captureReason(hit, v)}`;
    }
    case 'ligneOuverte':
      return `En quittant ${makeSquare(from)}, ${v.piece(played.role, me)} ouvre la ligne : ${who} attaque maintenant ${what}. ${captureReason(hit, v)}`;
    case 'defenseurParti': {
      const guarded = attacks(played.before.board.get(from)!, from, played.before.board.occupied).has(sq);
      if (!guarded) {
        const cut = [...attackersOf(played.before, sq, me)].find((q) => between(q, sq).has(played.move.to));
        if (cut !== undefined) {
          return `En ${makeSquare(played.move.to)}, ${v.piece(played.role, me)} coupe la ligne de ${v.at(played.before, cut)}, qui défendait ${what}. ${cap(who)} peut maintenant ${it(role)} prendre.`;
        }
        return `Après ${mv}, ${who} peut prendre ${what}. ${captureReason(hit, v)}`;
      }
      const alone = attackersOf(hit.after, hit.move.to, me).isEmpty();
      const left = `En ${makeSquare(from)}, ${v.piece(played.role, me)} défendait ${what}. En partant, ${he(played.role)} ${it(role)} laisse`;
      return alone ? `${left} sans défense face à ${who}.` : `${left} à ${who}. ${captureReason(hit, v)}`;
    }
  }
}

/** Le premier coup adverse en une phrase, s'il a un effet concret. */
function replyText(r: Read, kinds?: readonly Effect['kind'][]): string | null {
  const s = r.theirs[0];
  if (!s) return null;
  const back = r.played.capture !== null && s.move.to === r.played.move.to;
  const list = effects(s, r.v, r.c.phase, r.theirs[1], back).filter((x) => (kinds ?? ['mat', 'prise', 'echec', 'menace', 'attaque', 'plan']).includes(x.kind));
  const [first, second] = list;
  if (!first) return null;
  const more = second && !['abri', 'defense'].includes(second.kind) ? ` et ${second.text}` : '';
  return `${r.v.move(s)}, qui ${first.text}${more}`;
}

/** L'adversaire vient de prendre, tu pourrais reprendre, et le moteur préfère un autre coup. */
function canRetake({ theirs: [hit, next] }: Read): boolean {
  if (!hit?.capture || !next || next.move.to === hit.move.to) return false;
  return [...hit.after.allDests()].some(([, dests]) => dests.has(hit.move.to));
}

/** Ce que le coup joué a de discutable en soi, quand rien ne se perd tout de suite. */
function habitText(r: Read): string | null {
  const { played: s, v, me, c } = r;
  const { from, to } = s.move;
  const rights = c.pos.castles.castlingRights.intersect(HOME[me]);
  if (s.role === 'king' && !castles(s) && rights.nonEmpty() && !c.pos.isCheck()) return 'En bougeant ton roi, tu perds le droit de roquer.';
  if (c.phase !== 'ouverture' || s.capture) return null;
  const king = c.pos.board.kingOf(me);
  if (s.role === 'pawn' && squareFile(from) === 5 && [8, 48].includes(from & 56) && king !== undefined && (king === 4 || king === 60)) {
    return `En avançant ton pion en ${makeSquare(to)}, tu ouvres une diagonale vers ton roi, qui n’a pas encore roqué.`;
  }
  const idle = asleep(c.pos, me).size();
  const chased = threat(c.pos, from, r.foe) > 0;
  if (idle >= 2 && !chased && s.role !== 'pawn' && s.role !== 'king' && !asleep(c.pos, me).has(from)) {
    const again = !HOME[me].has(from);
    return `Tu ${again ? 'rejoues' : 'sors'} ${v.piece(s.role, me)} alors que ${idle} de tes cavaliers et fous n’ont pas encore bougé.`;
  }
  if (idle >= 2 && s.role === 'pawn' && [0, 1, 6, 7].includes(squareFile(to)) && !realTargets(s.after, to).length) {
    return `Ce pion sur le côté ne t’aide pas à sortir tes pièces : ${idle} cavaliers et fous attendent encore.`;
  }
  if (idle >= 2 && !asleep(c.pos, me).has(from) && !castles(s) && (asleep(c.pos, me).has(r.best.move.from) || castles(r.best))) {
    return `${v.move(s)} ne fait pas avancer ta mise en place : ${idle} de tes cavaliers et fous attendent encore.`;
  }
  return null;
}

/** La pièce perdue plus loin dans la suite était-elle déjà attaquée avant le coup ? */
function forgotten(r: Read, total: Outcome | null): string | null {
  const { c, v, played, theirs, me, foe } = r;
  if (!total) return null;
  const main = [...total.lost].sort((a, b) => VALUE[b] - VALUE[a])[0];
  const i = theirs.findIndex((s, k) => k % 2 === 0 && s.capture === main);
  if (i <= 0) return null;
  const sq = takenOn(theirs[i]);
  const p = c.pos.board.get(sq);
  if (p?.role !== main || p.color !== me || played.move.from === sq || !threat(c.pos, sq, foe) || !threat(played.after, sq, foe)) return null;
  if (theirs.slice(0, i).some((s) => s.move.from === sq || s.move.to === sq)) return null;
  const by = bestCapture(c.pos, sq, foe)!.from;
  return `${cap(v.at(c.pos, sq))} était déjà attaqué${e(main)} par ${v.at(c.pos, by)}, et ${v.move(played)} n’y change rien.`;
}

function lossText(r: Read, gain: Gain): string[] {
  const { v, theirs, played } = r;
  const total = outcome(theirs, gain, -r.start, played);
  if (direct(theirs, gain, r.owed)) return [hangText(r), ...totalText('perds', theirs, gain, -r.start, played, v)];
  const m = motif(theirs, gain, r.owed);
  const story = motifText(m, theirs, v);
  const out: string[] = [];
  const intro = `Après ${v.move(played)}, `;
  if (story && 'at' in m && m.at === 0) out.push(story.startsWith(v.move(theirs[0])) ? `${intro}${story}` : story);
  else {
    const reply = replyText(r);
    out.push(reply ? `${intro}ton adversaire joue ${reply}.` : `${intro}ton adversaire répond ${v.move(theirs[0])}.`);
    if (story) out.push(story);
  }
  if (gain.at === 0 && canRetake(r)) out.push('Reprendre serait encore pire.');
  const old = forgotten(r, total);
  if (old) out.push(old);
  out.push(...totalText('perds', theirs, gain, -r.start, played, v));
  return out;
}

/** Le bon coup prenait la même pièce, mais autrement. */
const sameTarget = ({ played, best }: Read): boolean => played.capture !== null && best.capture !== null && played.move.to === best.move.to;

const MEANS: Partial<Record<Motif['theme'], string>> = {
  fourchette: 'par une fourchette',
  clouage: 'grâce à un clouage',
  enfilade: 'par une enfilade',
  decouverte: 'par une attaque à la découverte',
};

/** L'occasion laissée passer, sans dévoiler le coup. */
function missedText(r: Read, gain: Gain): string[] {
  const { v, best, mine, played, foe } = r;
  const mv = v.move(played);
  if (sameTarget(r)) {
    const reply = replyText(r, ['mat', 'prise', 'echec', 'menace', 'attaque']);
    return [`Tu prends bien ${v.at(best.before, takenOn(best))}, mais pas avec la bonne pièce.`, ...(reply ? [`Ton adversaire répond ${reply}.`] : [])];
  }
  if (direct(mine, gain, 0)) {
    const sq = takenOn(best);
    const role = best.capture!;
    const total = outcome(mine, gain, r.start, null);
    const reply = r.theirs[0];
    const gone =
      !reply || gain.points < 1
        ? null
        : reply.move.from === sq && total?.lost[0] === role
          ? `Ton adversaire répond ${v.move(reply)} et ${it(role)} met à l’abri.`
          : reply.move.from === sq || (reply.after.board.getColor(sq) === foe && !threat(reply.after, sq, r.me))
            ? `Ton adversaire répond ${v.move(reply)}, et l’occasion est passée.`
            : null;
    return [`Tu pouvais gagner ${haul(total, gain)} tout de suite, mais ${mv} n’en profite pas.`, ...(gone ? [gone] : [])];
  }
  const m = motif(mine, gain);
  const total = outcome(mine, gain, r.start, null);
  const how = MEANS[m.theme];
  const n = gain.at / 2 + 1;
  const out = [`Tu pouvais gagner ${haul(total, gain)}${how ? ` ${how}` : n > 1 ? ` en ${n} coups` : ''}, et ${mv} laisse passer l’occasion.`];
  const reply = replyText(r, ['mat', 'prise', 'echec', 'menace', 'attaque', 'abri', 'defense']);
  if (reply) out.push(`Ton adversaire répond ${reply}.`);
  return out;
}

/** Perdre une pièce se comprend mieux qu'un gain laissé passer : on en parle d'abord. */
const speaksOfLoss = ({ lost, missed, theirs, owed }: Read): boolean =>
  lost !== null && (!missed || lost.points >= missed.points || (lost.points >= 2 && direct(theirs, lost, owed)));

function badText(r: Read): string[] {
  const { c, v, played, theirs, lost, missed } = r;
  const mv = v.move(played);
  if (played.after.isStalemate()) {
    return [`${mv} met ton adversaire en pat : il n’est pas en échec, mais il n’a plus aucun coup légal. La partie finit sur une nulle.`];
  }
  const against = mateIn(c.after);
  if (against !== null && against < 0 && theirs.length) {
    const n = -against;
    if (n <= 1) {
      const locked = theirs[0].after.isCheckmate() && motif(theirs, null).theme === 'couloir';
      return [`${mv} laisse ${v.move(theirs[0])}, qui fait mat.`, ...(locked ? ['Ton roi est bloqué sur sa rangée par ses propres pions.'] : [])];
    }
    const reply = replyText(r, ['prise', 'echec', 'menace', 'attaque']);
    const first = `Après ${mv}, ton adversaire a un mat forcé en ${n} coups.`;
    return [first, reply ? `Il commence par ${reply}.` : `Il commence par ${v.move(theirs[0])}.`];
  }
  const mate = mateIn(c.before);
  const still = mateIn(c.after);
  if (mate !== null && mate > 0 && !(still !== null && still > 0)) {
    const out = [mate === 1 ? `Tu avais un mat en un coup, et ${mv} le laisse passer.` : `Tu avais un mat forcé en ${mate} coups, et ${mv} le laisse passer.`];
    if (lost && lost.points >= 2) out.push(...lossText(r, lost));
    else if (winPct(c.after) >= 85) out.push('Tu gagnes encore, mais tu laisses à ton adversaire le temps de se défendre.');
    else {
      const reply = replyText(r, ['prise', 'echec', 'menace', 'attaque', 'abri', 'defense']);
      if (reply) out.push(`Ton adversaire répond ${reply}.`);
    }
    return out;
  }
  if (lost && speaksOfLoss(r)) return lossText(r, lost);
  if (missed) {
    const also = lost && lost.points >= 2 ? [`En plus, tu perds ${haul(outcome(theirs, lost, -r.start, played), lost)}.`] : [];
    return [...missedText(r, missed), ...also];
  }
  if (isTrade(played, theirs[0])) {
    const [back] = theirs;
    const room = (pos: Chess, sq: Square): number => attacks({ role: back.role, color: r.foe }, sq, pos.board.occupied).size();
    const better = back.role !== 'king' && back.role !== 'pawn' && room(back.after, back.move.to) > room(back.before, back.move.from);
    return [
      `Tu échanges ${v.piece(played.role, r.me)} contre ${v.piece(played.capture!, r.foe)}, et ${v.move(back)} reprend.`,
      better ? `L’échange l’aide plus que toi : ${v.piece(back.role, r.foe)} contrôle plus de cases en ${makeSquare(back.move.to)}.` : 'Cet échange l’aide plus que toi.',
    ];
  }
  if (sameTarget(r)) return missedText(r, { at: 0, points: 1 });
  const out: string[] = [];
  const checks = theirs.filter((s, i) => i % 2 === 0 && i < 8 && s.after.isCheck()).length;
  const habit = habitText(r);
  if (habit) out.push(habit);
  const reply = replyText(r);
  const king = c.pos.board.kingOf(r.me);
  if (checks >= 2) {
    if (played.role === 'pawn' && king !== undefined && Math.abs(squareFile(king) - squareFile(played.move.from)) <= 1) {
      out.unshift('En avançant ce pion, tu ouvres la route vers ton roi.');
      out.splice(1);
    }
    out.push(`Ton roi se retrouve sous attaque : après ${v.move(theirs[0])}, ton adversaire te met ${plural(checks, 'fois', 'fois')} en échec dans la suite.`);
  } else if (reply) {
    out.push(`${habit ? 'Ton' : `Après ${mv}, ton`} adversaire joue ${reply}.`);
    if (canRetake(r) && threat(theirs[0].after, theirs[0].move.to, r.me)) out.push(winPct(c.after) < 45 ? 'Tu peux reprendre, mais il garde l’avantage.' : `Tu peux reprendre, mais Stockfish préfère ${v.move(theirs[1])}.`);
  }
  if (!out.length) {
    const [from, to] = [winPct(c.before), winPct(c.after)];
    const turn = from < 45 ? 'ta position devient encore plus difficile' : to >= 50 ? 'ton avantage fond' : 'ton adversaire prend l’avantage';
    out.push(`${mv} ne perd aucune pièce, mais Stockfish voit plus loin : ${theirs.length ? `après ${v.move(theirs[0])}, ` : ''}${turn}.`);
  }
  return out;
}

/* ---------- Pourquoi l'autre coup est mieux ---------- */

/** Remplacé par le coup la première fois, puis par « ce coup ». */
const MOVE = '{coup}';

/** Comment le meilleur coup évite ce que le coup joué permettait. */
function preventText(r: Read): string | null {
  const { v, me, foe, played, best, theirs, lost } = r;
  const hit = theirs[0];
  if (!hit) return null;
  const board = best.after.board;
  const { from } = played.move;
  const stays = best.move.from !== from && board.getColor(from) === me;
  const who = v.piece(played.role, me);
  if (lost && direct(theirs, lost, r.owed)) {
    const sq = takenOn(hit);
    const by = v.at(hit.before, hit.move.from);
    switch (hangCause(played, hit.move, Math.min(2, exchange(hit.before, hit.move) - r.owed))) {
      case 'posee':
      case 'echange':
        if (stays && !threat(best.after, from, foe)) return `${cap(who)} reste en ${makeSquare(from)}, où ${he(played.role)} ne risque rien.`;
        if (best.move.from === from && !castles(best) && !threat(best.after, best.move.to, foe)) {
          return `En ${makeSquare(best.move.to)}, ${who} ne risque rien.`;
        }
        break;
      case 'defenseurParti':
        if (stays && attacks(board.get(from)!, from, board.occupied).has(sq) && board.getColor(sq) === me && !threat(best.after, sq, foe)) {
          return `${cap(who)} reste en ${makeSquare(from)} et continue de défendre ${v.at(best.after, sq)}.`;
        }
        break;
      case 'ligneOuverte':
        if (stays && board.getColor(sq) === me && !threat(best.after, sq, foe)) {
          return `${cap(who)} reste en ${makeSquare(from)} et cache ${v.at(best.after, sq)} à ${by}.`;
        }
        break;
      case 'oubliee':
        break;
    }
    if (best.move.from === sq) {
      return threat(best.before, sq, foe) || threat(best.after, best.move.to, foe) ? null : `${cap(v.piece(hit.capture!, me))} quitte ${makeSquare(sq)}, la case visée par ${by}.`;
    }
    if (board.getColor(sq) === me && !rescue(best, v)) {
      if (!threat(best.after, sq, foe)) return `${cap(v.at(best.after, sq))} ne peut plus être pris${e(hit.capture!)} sans perte.`;
      if (attackersOf(best.after, sq, me).diff(attackersOf(best.before, sq, me)).nonEmpty()) return `${MOVE} donne un défenseur de plus à ${v.at(best.after, sq)}.`;
    }
  }
  // La réponse adverse change-t-elle de sens ? Reprendre une pièce qui n'a pas bougé n'a rien d'une menace évitée.
  if (hit.move.to === played.move.to || castles(hit)) return null;
  const same = board.get(hit.move.from);
  if (!same || same.color !== foe || same.role !== hit.role) return null;
  const again = legalMove(best.after, hit.uci);
  if (!again) {
    const { to } = best.move;
    if (castles(best) || (to !== hit.move.to && !between(hit.move.from, hit.move.to).has(to))) return null;
    return `${MOVE} empêche ${v.move(hit)} : ${v.piece(best.role, me)} ${to === hit.move.to ? 'occupe la case' : 'barre la route'}.`;
  }
  const [step] = walk(best.after, [hit.uci], 1);
  if (step.capture !== hit.capture) return null;
  const mv = numberedMove(best.after, hit.uci, v.notation);
  if (exchange(best.after, again) <= -2 && exchange(hit.before, hit.move) >= 0) return `Si ton adversaire joue quand même ${mv}, tu prends ${v.piece(hit.role, foe)}.`;
  const aimed = realTargets(hit.after, hit.move.to);
  const shown = uncovered(hit, foe);
  if (shown) aimed.push(shown.target);
  const gone = aimed.find((q) => q === best.move.from);
  if (gone !== undefined && !castles(best)) return `${cap(v.piece(best.role, me))} quitte ${makeSquare(gone)} avant d’y être attaqué${e(best.role)} par ${mv}.`;
  if (mateThreat(hit) && !step.after.isCheck() && !mateThreat(step)) return `${mv} ne menacerait plus de te mater.`;
  return null;
}

const ALL: readonly Effect['kind'][] = ['prise', 'echec', 'menace', 'attaque', 'abri', 'defense', 'plan'];

function goodText(r: Read): string[] {
  const { c, v, best, mine, missed, lost, me } = r;
  const wall = 'Son roi est bloqué sur sa rangée par ses propres pions.';
  if (best.after.isCheckmate()) {
    return [`${MOVE} fait mat : la partie est gagnée.`, ...(motif(mine.slice(0, 1), null).theme === 'couloir' ? [wall] : [])];
  }
  const list = effects(best, v, c.phase, mine[1]);
  const mate = mateIn(c.before);
  if (mate !== null && mate > 0) {
    const does = list.find((x) => x.kind !== 'plan' && x.kind !== 'abri' && x.kind !== 'defense');
    const locked = mine[mine.length - 1].after.isCheckmate() && motif(mine, null).theme === 'couloir';
    return [`${MOVE} ${does ? `${does.text} et ` : ''}force le mat en ${mate} coups, quoi que joue ton adversaire.`, ...(locked ? [wall] : [])];
  }

  const out: string[] = [];
  const said = new Set<Effect['kind']>();
  /** Ajoute au plus `n` effets encore tus parmi ces genres. */
  const say = (n: number, kinds: readonly Effect['kind'][] = ALL): void => {
    const some = list.filter((x) => kinds.includes(x.kind) && !said.has(x.kind)).slice(0, n);
    some.forEach((x) => said.add(x.kind));
    if (some.length) out.push(`${MOVE} ${and(some.map((x) => x.text))}.`);
  };

  const danger = mateIn(c.after);
  const saves = danger !== null && danger < 0 && (mate === null || mate > 0);
  if (saves) {
    const how = list.find((x) => ['defense', 'prise', 'echec', 'attaque'].includes(x.kind));
    if (how) said.add(how.kind);
    out.push(`${MOVE} évite le mat${how ? ` : ce coup ${how.text}` : ''}.`);
  }
  if (sameTarget(r)) {
    said.add('prise');
    out.push(`${MOVE} prend la même pièce, mais avec ${v.piece(best.role, me)}.`);
  }
  if (missed) {
    let later = 'Dans la suite, tu';
    if (direct(mine, missed, 0)) {
      if (!said.has('prise')) out.push(`${MOVE} prend ${v.at(best.before, takenOn(best))}. ${captureReason(best, v)}`);
      said.add('prise');
    } else {
      const m = motif(mine, missed);
      const story = motifText(m, mine, v);
      const at = mine[missed.at];
      if (story && 'at' in m && m.at === 0) (['prise', 'echec', 'attaque'] as const).forEach((k) => said.add(k));
      else say(2, ['prise', 'echec', 'menace', 'attaque']);
      if (!out.length && !(story && 'at' in m && m.at === 0)) say(1);
      if (story) out.push(story);
      else if (missed.at > 0 && at.capture && !best.capture) {
        out.push(`${missed.at > 2 ? 'Plus loin' : 'Ensuite'}, ${v.move(at)} prend ${v.at(at.before, takenOn(at))}.`);
        later = 'Au total, tu';
      }
    }
    out.push(...totalText('gagnes', mine, missed, r.start, null, v, later));
  }
  if (!missed || (lost && lost.points >= 2 && out.length < 4)) {
    // Avec échec, c'est l'échec qui explique tout le reste.
    if (best.after.isCheck() && !out.length) say(1, ['prise', 'echec']);
    if (lost) say(1, ['abri', 'defense']);
    if (!out.length) say(1);
    const prevent = saves ? null : preventText(r);
    if (prevent) out.push(prevent);
  }
  if (out.length < 2) say(2, ['prise', 'echec', 'menace', 'attaque']);
  if (out.length < 2) say(1, ['abri', 'defense']);
  if (out.length < 2) say(2, ['plan']);
  if (!out.length) return [quiet(r)];
  // Un échange égal n'explique rien à lui seul.
  if (out.length === 1 && best.capture && list[0].text.startsWith('échange') && out[0] === `${MOVE} ${list[0].text}.`) {
    return [`${MOVE} ${list[0].text} et ${holds(r)}.`];
  }
  if (r.ends <= -2 && winPct(c.before) < 50) {
    out.push(`Ta position était déjà difficile : tu perds quand même ${plural(-r.ends, 'point')} de matériel dans la suite, mais tu résistes mieux.`);
  } else if (lost && !missed && out.length < 2 && mine.length >= 4 && r.ends >= 0) out.push('Dans la suite prévue, tu ne perds rien.');
  return out;
}

const holds = ({ c }: Read): string => {
  const win = winPct(c.before);
  return win >= 60 ? 'garde ton avantage' : win > 40 ? 'garde l’équilibre' : 'résiste mieux';
};

/** Rien de concret à montrer : le dire vaut mieux qu'inventer une raison. */
function quiet(r: Read): string {
  const { c, v, mine, ends } = r;
  if (ends <= -2 && winPct(c.before) < 50) return `${MOVE} résiste mieux. Ta position était déjà difficile : tu perds quand même ${plural(-ends, 'point')} de matériel dans la suite.`;
  const next = mine[2] && effects(mine[2], v, c.phase, mine[3], mine[1].capture !== null && mine[1].move.to === mine[2].move.to).find((x) => ['prise', 'echec', 'menace', 'attaque'].includes(x.kind));
  const aim = next && next.text !== 'reprend' ? ` La suite prévue : ${v.move(mine[2])}, qui ${next.text}.` : '';
  const safe = r.lost && !r.missed && mine.length >= 4 && ends >= 0;
  return `${MOVE} ne ${safe ? 'perd rien et' : 'gagne rien tout de suite, mais'} ${holds(r)}.${aim}`;
}

/** Nomme le coup une fois, au début, puis dit « ce coup ». */
function named(sentences: readonly string[], mv: string): string {
  let known = false;
  const out = sentences.map((t, i) => {
    let text = t;
    if (text.startsWith(MOVE)) text = `${known ? 'Ce coup' : mv}${text.slice(MOVE.length)}`;
    else if (!i && !text.includes(mv)) {
      const rest = text.replace(/^(Ensuite|Plus loin|Dans la suite( prévue)?), /, '');
      text = `Après ${mv}, ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
    }
    known ||= text.includes(mv);
    return text;
  });
  return tidy(out.join(' '));
}

/** Une incise fermée juste avant un point ou un « et » n'a plus besoin de sa virgule. */
const tidy = (text: string): string => text.replace(/,\./g, '.').replace(/, (avec échec)/g, ' $1');

export function comment(c: Mistake, notation: Notation): Comment {
  const r = read(c, notation);
  const { v, played, best, theirs, mine, lost, missed } = r;
  const mates = [mateIn(c.before), mateIn(c.after)].some((m) => m !== null);
  const about = (steps: readonly Step[], gain: Gain, owed: number): Theme =>
    gain.points < 2 ? 'pion' : direct(steps, gain, owed) ? 'pieceEnPrise' : motif(steps, gain, owed).theme;
  return {
    bad: tidy(badText(r).join(' ')),
    good: named(goodText(r), v.move(best)),
    odds: `Chances de gain : ${pct(winPct(c.before))} avec ${v.move(best)}, ${pct(winPct(c.after))} avec ${v.move(played)}.`,
    theme: mates ? null : lost && speaksOfLoss(r) ? about(theirs, lost, r.owed) : missed ? about(mine, missed, 0) : r.loose ? (c.phase === 'milieu' ? 'positionnel' : c.phase) : null,
  };
}
