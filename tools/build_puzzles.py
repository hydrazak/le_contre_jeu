"""Construit public/data/puzzles.json à partir des puzzles Lichess (CC0).

Usage :
  python tools/build_puzzles.py <puzzles.csv> <dossier du tagger Lichess> <sortie.json> [tags.json]

- puzzles.csv : https://storage.googleapis.com/searchless_chess/data/puzzles.csv
  (10 000 puzzles issus de la base Lichess, domaine public CC0)
- dossier du tagger : le dossier `tagger/` de https://github.com/ornicar/lichess-puzzler
  (AGPL ; utilisé ici comme outil hors ligne, son code n'est pas embarqué dans l'app)
"""
import csv
import io
import json
import sys
from multiprocessing import Pool

import chess
import chess.pgn

csv_path, tagger_dir, out_path = sys.argv[1:4]
tags_path = sys.argv[4] if len(sys.argv) > 4 else None
sys.path.insert(0, tagger_dir)

import cook  # noqa: E402
from model import Puzzle  # noqa: E402

# Étiquettes Lichess -> thèmes de l'app (une lettre par thème pour alléger le fichier).
THEMES = {
    "hangingPiece": "h",
    "fork": "f",
    "pin": "p",
    "skewer": "s",
    "discoveredAttack": "d",
    "doubleCheck": "d",
    "deflection": "r",
    "capturingDefender": "r",
    "interference": "r",
    "overloading": "r",
    "attraction": "a",
    "backRankMate": "b",
    "mate": "m",
    "trappedPiece": "t",
    "promotion": "q",
    "advancedPawn": "q",
    "defensiveMove": "x",
    "pawnEndgame": "P",
    "rookEndgame": "R",
    "bishopEndgame": "B",
    "knightEndgame": "N",
    "queenEndgame": "Q",
    "queenRookEndgame": "Q",
    "kingsideAttack": "k",
    "exposedKing": "k",
    "quietMove": "c",
}


def tag(row):
    fen, moves, rating, pid = row["FEN"], row["Moves"].split(), int(row["Rating"]), row["PuzzleId"]
    board = chess.Board(fen)
    if not board.is_valid():
        return None
    game = chess.pgn.Game.from_board(board)
    node = game
    for uci in moves:
        move = chess.Move.from_uci(uci)
        if move not in node.board().legal_moves:
            return None
        node = node.add_main_variation(move)
    puzzle = Puzzle(pid, game, 300)
    tags = cook.cook(puzzle)
    codes = "".join(sorted({THEMES[t] for t in tags if t in THEMES}))
    return {"id": pid, "fen": fen, "moves": moves, "rating": rating, "codes": codes, "tags": tags}


if __name__ == "__main__":
    rows = list(csv.DictReader(io.open(csv_path, encoding="utf-8")))
    with Pool() as pool:
        tagged = [t for t in pool.map(tag, rows, chunksize=100) if t]
    kept = [t for t in tagged if t["codes"] and len(t["moves"]) <= 12]
    kept.sort(key=lambda t: (t["rating"], t["id"]))
    data = [[t["id"], t["fen"], " ".join(t["moves"]), t["rating"], t["codes"]] for t in kept]
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("[\n" + ",\n".join(json.dumps(d, separators=(",", ":")) for d in data) + "\n]\n")
    if tags_path:
        with open(tags_path, "w", encoding="utf-8") as f:
            json.dump([[t["id"], t["fen"], " ".join(t["moves"]), t["tags"]] for t in tagged], f)
    from collections import Counter

    print("lus", len(rows), "valides", len(tagged), "gardés", len(kept))
    print(Counter(c for t in kept for c in t["codes"]).most_common())
