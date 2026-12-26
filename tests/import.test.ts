import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncGames, type SyncState } from '../src/lib/chesscom/api';
import { openingFamily, openingLine } from '../src/lib/chesscom/openings';
import { fromApi, fromPgn, newGames, parseTimeControl, timeClassOf, timeLeft, timeSpent } from '../src/lib/chesscom/parse';
import { apiGame, PGN_TEXT } from './helpers';

describe('parties de l’API chess.com', () => {
  it('lit une partie du côté du joueur, sans tenir compte des majuscules', () => {
    const g = fromApi(apiGame(), 'bob')!;
    expect(g).toMatchObject({ id: 'l123456789', side: 'b', me: 1189, opp: 1204, oppName: 'Alice', score: 0, end: 'mat', cls: 'rapid', base: 600, inc: 5 });
    expect(g.moves).toBe('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7');
    expect(g.acc).toEqual([41.3, 97.2]);
    expect(g.clk).toEqual([6041, 6030, 6075, 5980, 6080, 5802, 6100]);
  });

  it('calcule le temps passé par coup, incrément compris', () => {
    const g = fromApi(apiGame(), 'Alice')!;
    expect(timeSpent(g, 0)).toBeCloseTo(0.9, 5);
    expect(timeSpent(g, 5)).toBeCloseTo(22.8, 5);
    expect(timeLeft(g, 5)).toBeCloseTo(580.2, 5);
  });

  it('ne prend pas le temps passé par correspondance pour une pendule', () => {
    const g = fromApi(apiGame({ time_control: '1/259200', time_class: 'daily' }), 'Alice')!;
    expect(g).toMatchObject({ cls: 'daily', base: 0, clk: null });
    expect(fromPgn(PGN_TEXT.replace('600+5', '1/259200'), 'Alice').games[0]).toMatchObject({ cls: 'daily', clk: null });
  });

  it('ignore les variantes et les départs non standards', () => {
    expect(fromApi(apiGame({ rules: 'chess960' }), 'Alice')).toBeNull();
    expect(fromApi(apiGame({ pgn: undefined }), 'Alice')).toBeNull();
    expect(fromApi(apiGame({ pgn: PGN_TEXT.replace('[Round "-"]', '[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/K1k5 w - - 0 1"]') }), 'Alice')).toBeNull();
  });

  it('reconnaît chaque fin de partie', () => {
    const end = (white: string, black: string) =>
      fromApi(apiGame({ white: { ...apiGame().white, result: white }, black: { ...apiGame().black, result: black } }), 'Alice')!;
    expect(end('timeout', 'win')).toMatchObject({ score: 0, end: 'temps' });
    expect(end('win', 'resigned')).toMatchObject({ score: 1, end: 'abandon' });
    expect(end('win', 'abandoned')).toMatchObject({ score: 1, end: 'quitte' });
    expect(end('stalemate', 'stalemate')).toMatchObject({ score: 0.5, end: 'pat' });
    expect(end('timevsinsufficient', 'timevsinsufficient')).toMatchObject({ score: 0.5, end: 'materiel' });
    expect(end('50move', '50move')).toMatchObject({ score: 0.5, end: 'cinquante' });
  });

  it('classe les cadences comme chess.com', () => {
    expect(['60', '120+1', '180', '300+5', '600', '900+10', '1/86400'].map(timeClassOf)).toEqual([
      'bullet',
      'bullet',
      'blitz',
      'blitz',
      'rapid',
      'rapid',
      'daily',
    ]);
    expect(parseTimeControl('1/259200')).toEqual({ base: 0, inc: 0 });
  });
});

describe('import PGN', () => {
  it('retrouve le joueur commun à plusieurs parties', () => {
    const second = PGN_TEXT.replace('[White "Alice"]', '[White "Chloé"]').replace('[Black "Bob"]', '[Black "Alice"]').replace('123456789', '987');
    const res = fromPgn(`${PGN_TEXT}\n\n${second}`);
    expect(res.username).toBe('Alice');
    expect(res.games.map((g) => [g.side, g.score])).toEqual([
      ['w', 1],
      ['b', 0],
    ]);
    expect(res.games[0].id).toBe('l123456789');
  });

  it('donne la même partie que l’API', () => {
    const a = fromApi(apiGame(), 'Alice')!;
    const [b] = fromPgn(PGN_TEXT, 'alice').games;
    expect({ ...b, t: a.t, acc: a.acc }).toEqual(a);
    expect(Math.abs(b.t - a.t)).toBeLessThan(600);
  });

  it('ne compte pas deux fois une partie venue de deux sources', () => {
    const uuid = 'd51c1cc1-dc5b-11f1-b989-31c0c501000f';
    const link = (id: string) => PGN_TEXT.replace('live/123456789', `live/${id}`);
    const api = fromApi(apiGame({ uuid, pgn: link(uuid) }), 'Alice')!;
    const [monthly] = fromPgn(link(uuid), 'Alice').games;
    const [site] = fromPgn(PGN_TEXT, 'Alice').games;
    expect([api.id, monthly.id, site.id]).toEqual([uuid, uuid, 'l123456789']);
    expect(newGames([api], [monthly, site])).toEqual([]);
    expect(newGames([site], [api])).toEqual([]);
    // Deux parties jouées à l'identique le même jour restent deux parties.
    const again = { ...api, id: 'e51c1cc1-dc5b-11f1-b989-31c0c501000f', t: api.t + 300 };
    expect(newGames([api], [again])).toEqual([again]);
    // Et un export du site pris une semaine plus tôt en est une autre.
    expect(newGames([api], [{ ...site, t: api.t - 7 * 86400 }])).toHaveLength(1);
  });

  it('laisse de côté ce qui n’est pas une partie', () => {
    expect(fromPgn('bonjour', 'alice').games).toEqual([]);
    expect(fromPgn('', null)).toMatchObject({ games: [], username: null });
  });
});

describe('ouvertures', () => {
  it('traduit la famille et garde la variante', () => {
    expect(openingFamily('Italian-Game-Giuoco-Pianissimo-Variation-4...Nf6')).toBe('Partie italienne');
    expect(openingFamily('Sicilian-Defense-Najdorf-Variation')).toBe('Défense sicilienne');
    expect(openingFamily(null)).toBe('Ouverture non classée');
    expect(openingLine('Sicilian-Defense-Najdorf-Variation')).toBe('Najdorf');
  });

  it('comprend les identifiants réels de chess.com', () => {
    const both = (slug: string) => [openingFamily(slug), openingLine(slug)];
    expect(both('Pirc-Defense-Main-Line...5.g3-O-O-6.Bg2-c6')).toEqual(['Défense Pirc', 'ligne principale']);
    expect(both('Pirc-Defense-Classical-Quiet-System...6.O-O-c5-7.dxc5-dxc5')).toEqual(['Défense Pirc', 'Classical Quiet System']);
    expect(both('Alapin-Sicilian-Defense...3.d4')).toEqual(['Défense sicilienne', '']);
    expect(both('Indian-Game-East-Indian-London-System-3...Bg7-4.Nc3')[0]).toBe('Système de Londres');
    expect(both('Grob-Opening-Grob-Gambit-with-2-Bg2')).toEqual(['Ouverture Grob', 'Grob Gambit']);
    expect(both('Ruy-Lopez-Opening-Morphy-Defense-Exchange-Keres-Variation-5...f6')[0]).toBe('Partie espagnole');
    expect(both('Indian-Game-2.Nc3-g6-3.e4')).toEqual(['Défense indienne', '']);
  });
});

describe('synchronisation', () => {
  afterEach(() => vi.unstubAllGlobals());

  const serve = (answers: Record<string, unknown>, calls: string[]) =>
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url.replace('https://api.chess.com/pub/player/', ''));
      const body = answers[url.replace('https://api.chess.com/pub/player/', '')];
      return body === undefined ? new Response('{}', { status: 404 }) : Response.json(body);
    });
  const month = (id: number, t: number) => ({ games: [apiGame({ url: `https://www.chess.com/game/live/${id}`, end_time: t })] });

  it('commence par le mois le plus récent et saute les mois complets', async () => {
    const calls: string[] = [];
    serve(
      {
        'alice/games/archives': { archives: ['2026/09', '2026/10', '2026/11'].map((m) => `https://api.chess.com/pub/player/alice/games/${m}`) },
        'alice/games/2026/11': month(3, 3),
        'alice/games/2026/10': month(2, 2),
      },
      calls,
    );
    const state: SyncState = { months: { '2026/09': Date.UTC(2026, 9, 20) / 1000 } };
    const seen: string[] = [];
    const { state: end, missed } = await syncGames('Alice', state, (games) => void seen.push(...games.map((g) => g.id)));
    expect(calls).toEqual(['alice/games/archives', 'alice/games/2026/11', 'alice/games/2026/10']);
    expect(seen).toEqual(['l3', 'l2']);
    expect(Object.keys(end.months).sort()).toEqual(['2026/09', '2026/10', '2026/11']);
    expect(missed).toEqual([]);
  });

  it('saute un mois que chess.com ne donne pas, et le redemandera', async () => {
    const calls: string[] = [];
    serve(
      {
        'alice/games/archives': { archives: ['2026/09', '2026/10', '2026/11'].map((m) => `https://api.chess.com/pub/player/alice/games/${m}`) },
        'alice/games/2026/11': month(3, 3),
        'alice/games/2026/09': month(1, 1),
      },
      calls,
    );
    const seen: string[] = [];
    const steps: number[] = [];
    const { state: end, missed } = await syncGames('Alice', { months: {} }, (games, _s, p) => {
      seen.push(...games.map((g) => g.id));
      steps.push(p.done);
    });
    expect(seen).toEqual(['l3', 'l1']);
    expect(steps).toEqual([1, 2, 3]);
    expect(missed).toEqual(['2026/10']);
    expect(Object.keys(end.months).sort()).toEqual(['2026/09', '2026/11']);
  });

  it('s’arrête après deux pannes de suite, en gardant ce qui est lu', async () => {
    vi.useFakeTimers();
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const path = url.replace('https://api.chess.com/pub/player/', '');
      calls.push(path);
      if (path.endsWith('archives')) return Response.json({ archives: ['2026/08', '2026/09', '2026/10', '2026/11'].map((m) => `https://x/${m}`) });
      if (path.endsWith('2026/11')) return Response.json(month(3, 3));
      throw new TypeError('Failed to fetch');
    });
    const seen: string[] = [];
    const job = syncGames('Alice', { months: {} }, (games) => void seen.push(...games.map((g) => g.id)));
    const outcome = expect(job).rejects.toMatchObject({ kind: 'reseau' });
    await vi.runAllTimersAsync();
    await outcome;
    vi.useRealTimers();
    expect(seen).toEqual(['l3']);
    expect(calls.filter((c) => c.endsWith('2026/08'))).toEqual([]);
  });

  it('dit clairement qu’un pseudo n’existe pas', async () => {
    serve({}, []);
    await expect(syncGames('personne', { months: {} }, () => undefined)).rejects.toMatchObject({ kind: 'introuvable' });
  });
});
