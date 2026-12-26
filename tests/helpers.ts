import { readFileSync } from 'node:fs';
import type { ApiGame } from '../src/lib/chesscom/parse';
import type { Game, GameAnalysis } from '../src/lib/types';

export const demo = JSON.parse(readFileSync(new URL('../public/data/demo.json', import.meta.url), 'utf8')) as {
  user: string;
  games: Game[];
  analyses: GameAnalysis[];
};
export const demoAnalyses = new Map(demo.analyses.map((a) => [a.id, a]));
export const demoNow = demo.games.at(-1)!.t + 3600;

const PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.03"]
[Round "-"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]
[ECO "C50"]
[ECOUrl "https://www.chess.com/openings/Italian-Game-Giuoco-Pianissimo-Variation-4...Nf6"]
[UTCDate "2026.11.03"]
[UTCTime "18:20:11"]
[WhiteElo "1204"]
[BlackElo "1189"]
[TimeControl "600+5"]
[Termination "Alice won by checkmate"]
[EndDate "2026.11.03"]
[EndTime "18:24:55"]
[Link "https://www.chess.com/game/live/123456789"]

1. e4 {[%clk 0:10:04.1]} 1... e5 {[%clk 0:10:03]} 2. Bc4 {[%clk 0:10:07.5]} 2... Nc6 {[%clk 0:09:58]} 3. Qh5 {[%clk 0:10:08]} 3... Nf6 {[%clk 0:09:40.2]} 4. Qxf7# {[%clk 0:10:10]} 1-0`;

export const apiGame = (patch: Partial<ApiGame> = {}): ApiGame => ({
  url: 'https://www.chess.com/game/live/123456789',
  pgn: PGN,
  time_control: '600+5',
  end_time: 1793730295,
  rated: true,
  time_class: 'rapid',
  rules: 'chess',
  white: { rating: 1204, result: 'win', username: 'Alice' },
  black: { rating: 1189, result: 'checkmated', username: 'Bob' },
  eco: 'https://www.chess.com/openings/Italian-Game-Giuoco-Pianissimo-Variation-4...Nf6',
  accuracies: { white: 97.2, black: 41.3 },
  ...patch,
});
export const PGN_TEXT = PGN;
