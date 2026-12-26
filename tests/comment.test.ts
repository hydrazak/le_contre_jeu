import { describe, expect, it } from 'vitest';
import { lineToSan, localSan, movesOf, numberedLine, numberedMove, posAt, posFromFen } from '../src/lib/chess/position';
import { MATED, mateScore } from '../src/lib/chess/score';
import type { RepeatedMistake } from '../src/lib/stats/profile';
import { comment, type Mistake } from '../src/lib/training/comment';
import { whyAttempt, whyError, whyOpening } from '../src/lib/training/why';
import type { ErrorRec, Game } from '../src/lib/types';
import { demo, demoAnalyses } from './helpers';

const plain = (s: string): string => s.replace(/[\u00a0\u202f]/g, ' ');

function say(fen: string, played: string, refute: string, line: string, more: Partial<Mistake> = {}) {
  const c = comment(
    { pos: posFromFen(fen), played, refute: refute.split(' ').filter(Boolean), line: line.split(' '), before: 0, after: -400, phase: 'milieu', ...more },
    'fr',
  );
  return { ...c, bad: plain(c.bad), good: plain(c.good), odds: plain(c.odds) };
}

const mine: { g: Game; e: ErrorRec }[] = demo.games.flatMap((g) =>
  (demoAnalyses.get(g.id)?.errs ?? []).filter((e) => e.side === g.side).map((e) => ({ g, e })),
);

describe('pourquoi c’est une erreur', () => {
  it('dit qui prend la pièce, et pourquoi elle est perdue', () => {
    const w = say('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f3d4', 'e5d4 f1c4 g8f6 d2d3', 'f1c4 f8c5 c2c3 g8f6', {
      before: 30,
      phase: 'ouverture',
    });
    expect(w.bad).toBe('Tu mets ton cavalier en d4, où son pion en e5 peut le prendre. Il n’est pas défendu. Tu perds un cavalier.');
    expect(w.good).toBe('3.Fc4 fait entrer ton fou dans la partie. Ton cavalier reste en f3, où il ne risque rien.');
    expect(w.theme).toBe('pieceEnPrise');
  });

  it('raconte une fourchette pièce par pièce', () => {
    const w = say('6k1/8/8/8/3n4/5Q2/2P5/R3K3 w - - 0 1', 'f3e3', 'd4c2 e1d2 c2e3 d2e3', 'f3d3 d4e6 a1a6', { before: 1200, after: 100 });
    expect(w.bad).toContain('1…Cxc2+ est une fourchette : son cavalier attaque en même temps ton roi, ta dame en e3 et ta tour en a1. Tu ne peux pas tout sauver.');
    expect(w.good).toContain('1.Dd3 met ta dame à l’abri de son cavalier en d4.');
  });

  it('va jusqu’à la dame quand elle tombe au coup suivant', () => {
    const w = say('3qk3/8/5n2/3N4/8/8/8/4K2R b - - 0 1', 'd8d7', 'd5f6 e8e7 f6d7 e7d7', 'f6d5 h1h8 e8d7 h8d8 d7d8', { before: 300, after: -500 });
    expect(w.bad).toBe(
      'En d8, ta dame défendait ton cavalier en f6. En partant, elle le laisse sans défense face à son cavalier en d5. Tu perds un cavalier. Ensuite, 3.Cxd7 prend ta dame en d7. Au total, tu perds une dame.',
    );
    expect(w.good).toContain('1…Cxd5 prend son cavalier en d5.');
  });

  it('parle du mat, du pat et de la dernière rangée', () => {
    const back = say('6k1/5ppp/8/8/8/8/3q1PPP/R5K1 w - - 0 1', 'a1b1', '', 'a1a8 d2d8 a8d8', { before: mateScore(2), after: 0 });
    expect(back.bad).toContain('Tu avais un mat forcé en 2 coups');
    expect(back.good).toContain('Son roi est bloqué sur sa rangée par ses propres pions.');
    const hit = say('3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a7', 'd8d1', 'g2g3', { before: 0, after: mateScore(-1) });
    expect(hit.bad).toBe('1.Ta7 laisse 1…Td1#, qui fait mat. Ton roi est bloqué sur sa rangée par ses propres pions.');
    const pat = say('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7', '', 'f1f8', { before: mateScore(1), after: 0 });
    expect(pat.bad).toContain('met ton adversaire en pat');
    expect(pat.good).toBe('1.Df8# fait mat : la partie est gagnée.');
  });

  it('supporte un roque ou une partie finie juste après le coup', () => {
    const castle = say('r3k2r/ppp2ppp/2n5/8/8/2N5/PPP2PPP/R3K2R w KQkq - 0 10', 'h2h3', 'e8c8 e1c1', 'e1c1 e8c8', { before: 40, after: -20 });
    expect(castle.bad).toContain('10…O-O-O');
    expect(castle.good).toContain('10.O-O-O met ton roi à l’abri');
    expect(() => say('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'd1d8', '', 'd1d8', { before: mateScore(1), after: -MATED })).not.toThrow();
  });
});

describe('sur toutes les erreurs d’exemple', () => {
  const all = mine.map(({ g, e }) => ({ g, e, pos: posAt(g.moves, e.ply), why: whyError(g, e, 'fr') }));

  it('écrit toujours deux commentaires propres', () => {
    expect(all.length).toBeGreaterThan(200);
    for (const { why } of all) {
      for (const r of [why.bad, why.good]) {
        expect(r.text).toMatch(/^[\p{Lu}\d].*\.$/u);
        expect(r.text).not.toMatch(/undefined|NaN|\{coup\}| {2}|,\.|\.\.| si il | à le | de le /);
        expect(r.text.length).toBeLessThan(430);
      }
    }
  });

  it('ne dévoile pas le bon coup dans le premier', () => {
    for (const { e, pos, why } of all) {
      expect(why.bad.text).not.toContain(numberedMove(pos, e.best, 'fr'));
      expect(why.good.head).toContain(numberedMove(pos, e.best, 'fr'));
    }
  });

  it('montre jusqu’au dernier coup cité', () => {
    for (const { pos, why } of all) {
      for (const r of [why.bad, why.good]) {
        expect(r.line).toBe(numberedLine(pos, r.moves, 'fr'));
        const shown = lineToSan(pos, r.moves).map((s) => localSan(s, 'fr'));
        // Un coup numéroté cité dans le premier commentaire est toujours dans la variante affichée.
        if (r === why.bad) for (const [, san] of r.text.matchAll(/\d+(?:\.|…)([^\s,.]+)/g)) expect(shown).toContain(san);
      }
    }
  });

  it('se contente rarement de dire que rien ne se voit', () => {
    const vague = all.filter(({ why }) => /ne gagne rien tout de suite/.test(why.good.text)).length;
    expect(vague / all.length).toBeLessThan(0.2);
  });

  it('juge aussi un autre coup essayé pendant l’exercice', () => {
    for (const { g, e, pos } of all.slice(0, 40)) {
      for (const [from, dests] of [...pos.allDests()].slice(0, 6)) {
        const to = dests.first();
        if (to === undefined) continue;
        const uci = `${'abcdefgh'[from & 7]}${(from >> 3) + 1}${'abcdefgh'[to & 7]}${(to >> 3) + 1}`;
        if (pos.board.getRole(from) === 'pawn' && (to < 8 || to > 55)) continue;
        const r = whyAttempt(g, e, uci, [], e.after, 12, 'fr');
        expect(r.head).toMatch(/^Pourquoi .* est une erreur$/);
        expect(r.moves[0]).toBe(uci);
      }
    }
  });
});

describe('erreurs répétées dans l’ouverture', () => {
  it('les explique à partir d’une partie analysée', () => {
    const list = mine
      .filter(({ e }) => e.ply < 20)
      .map(({ g, e }): RepeatedMistake => ({
        path: movesOf(g.moves).slice(0, e.ply),
        side: e.side,
        played: e.played,
        best: e.good?.at(-1) ?? e.best,
        good: e.good ?? [e.best],
        n: 2,
        drop: e.drop,
        family: 'Ouverture',
        gameIds: [g.id],
        score: 50,
      }));
    expect(list.length).toBeGreaterThan(10);
    for (const m of list) {
      const why = whyOpening(m, demoAnalyses, 'fr')!;
      const pos = posAt(m.path.join(' '), m.path.length);
      expect(why.bad.head).toContain(numberedMove(pos, m.played, 'fr'));
      expect(why.good.head).toBe(`Pourquoi ${numberedMove(pos, m.best, 'fr')} est mieux`);
      // Sans l'erreur enregistrée, l'évaluation de la partie suffit.
      const bare = new Map([...demoAnalyses].map(([id, a]) => [id, { ...a, errs: [] }]));
      expect(whyOpening(m, bare, 'fr')!.bad.text.length).toBeGreaterThan(20);
    }
    expect(whyOpening(list[0], new Map(), 'fr')).toBeNull();
  });
});
