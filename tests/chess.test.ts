import { describe, expect, it } from 'vitest';
import { explain } from '../src/lib/analysis/analyse';
import { fenOf, finaleKind, lineToSan, localSan, numberedLine, phaseOf, posAt, posFromFen, uciOf, legalMove } from '../src/lib/chess/position';
import { MATED, accuracyOf, formatScore, isMate, mateIn, mateScore, moveQualities, winPct } from '../src/lib/chess/score';
import { readMove } from '../src/lib/coach/chat';

describe('notation', () => {
  it('écrit les coups à la française', () => {
    expect(localSan('Nbxd2+', 'fr')).toBe('Cbxd2+');
    expect(localSan('e8=Q#', 'fr')).toBe('e8=D#');
    expect(localSan('O-O', 'fr')).toBe('O-O');
    expect(localSan('Rfe1', 'fig')).toBe('♖fe1');
  });

  it('numérote selon le camp au trait', () => {
    expect(numberedLine(posAt('', 0), ['e2e4', 'e7e5', 'g1f3'], 'fr')).toBe('1.e4 e5 2.Cf3');
    expect(numberedLine(posAt('e2e4', 1), ['e7e5', 'g1f3', 'b8c6'], 'fr')).toBe('1…e5 2.Cf3 Cc6');
  });

  it('gère le roque dans les deux écritures', () => {
    const pos = posFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const move = legalMove(pos, 'e1g1')!;
    expect(uciOf(pos, move)).toBe('e1g1');
    expect(lineToSan(pos, ['e1g1', 'e8c8'])).toEqual(['O-O', 'O-O-O']);
  });

  it('relit un coup écrit par Claude', () => {
    const pos = posAt('e2e4 e7e5 g1f3', 3);
    expect(readMove(pos, 'Cc6')).toBe('b8c6');
    expect(readMove(pos, '2…Nc6')).toBe('b8c6');
    expect(readMove(pos, 'b8c6')).toBe('b8c6');
    expect(readMove(pos, 'Dh4')).toBe('d8h4');
    expect(readMove(pos, 'Txa1')).toBeNull();
    expect(readMove(posFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), '0-0')).toBe('e1g1');
  });
});

describe('évaluations', () => {
  it('encode les mats dans la même échelle', () => {
    expect(mateIn(mateScore(3))).toBe(3);
    expect(mateIn(mateScore(-2))).toBe(-2);
    expect(mateIn(MATED)).toBe(-0);
    expect(isMate(900)).toBe(false);
    expect([mateScore(3), mateScore(-4), 137, -40, 2].map(formatScore)).toEqual(['M3', '−M4', '+1,4', '−0,4', '0,0']);
  });

  it('suit les formules publiques de Lichess', () => {
    expect(winPct(0)).toBe(50);
    expect(winPct(100)).toBeCloseTo(59.1, 1);
    expect(winPct(-300)).toBeCloseTo(24.9, 1);
    expect(winPct(mateScore(2))).toBeCloseTo(97.5, 1);
    // Partie sans aucune perte : précision 100.
    expect(accuracyOf(moveQualities([50, 50, 50, 50, 50, 50]))).toBeCloseTo(100, 5);
    const bad = accuracyOf(moveQualities([50, 20, 50, 20, 50, 20]))!;
    expect(bad).toBeLessThan(70);
  });
});

describe('phases', () => {
  it('distingue ouverture, milieu et finale', () => {
    expect(phaseOf(posAt('', 0), 0)).toBe('ouverture');
    expect(phaseOf(posAt('', 0), 30)).toBe('milieu');
    const rooks = posFromFen('4k3/r4ppp/8/8/8/8/R4PPP/4K3 w - - 0 40');
    expect(phaseOf(rooks, 78)).toBe('finale');
    expect(finaleKind(rooks.board)).toBe('tours');
  });
});

describe('explication des erreurs', () => {
  const verdict = (fen: string, played: string, best: string[], refute: string[], before: number, after: number) =>
    explain(posFromFen(fen), played, best, refute, before, after, 'milieu');

  it('pièce posée sur une case attaquée', () => {
    const fen = 'rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
    expect(verdict(fen, 'f3g5', ['e4d5', 'd8d5'], ['d8g5', 'd2d4'], 40, -320)).toEqual({ theme: 'pieceEnPrise', way: 'subi', cause: 'posee', depth: 1 });
  });

  it('mat manqué et mat permis', () => {
    const mate = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    expect(verdict(mate, 'd2d3', ['h5f7'], ['f6h5'], mateScore(1), -600)).toMatchObject({ theme: 'mat', way: 'rate', depth: 1 });
    const fool = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2';
    expect(verdict(fool, 'g2g4', ['e2e4'], ['d8h4'], -30, mateScore(-1))).toMatchObject({ theme: 'mat', way: 'subi' });
  });

  it('fourchette royale', () => {
    const fen = 'r3k3/ppp2ppp/8/3N4/8/8/PPP2PPP/4K3 w q - 0 1';
    expect(verdict(fen, 'e1d1', ['d5c7', 'e8d7', 'c7a8'], ['a8d8'], 500, -40)).toMatchObject({ theme: 'fourchette', way: 'rate' });
  });

  it('erreur sans tactique', () => {
    expect(verdict(fenOf(posAt('', 0)), 'a2a4', ['e2e4', 'e7e5'], ['e7e5', 'g1f3'], 30, -90)).toEqual({ theme: 'positionnel', way: null, cause: null, depth: null });
  });
});
