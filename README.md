# Chess Studio

A complete, browser-based chess game featuring a FIDE-compliant rules engine, alpha-beta AI opponent, and interactive board UI.

## Features

- **Complete Chess Rules**: Castling, en passant, pawn promotion, check/checkmate, stalemate, threefold repetition, fifty-move rule, and insufficient material detection.
- **AI Opponent**: Negamax with alpha-beta pruning, quiescence search, move ordering, and three strength presets (`Casual`, `Club`, `Master`).
- **Interactive Board**: Click-to-move and drag-and-drop, legal move indicators, board themes, evaluation bar, move history review, chess clocks with increment, FEN import/export, PGN copy, and Web Audio sound effects.

## Running Locally

Open `index.html` directly in a browser, or run the local server:

```bash
npm start
```

Then open `http://127.0.0.1:4173`.

## Running Tests

```bash
npm test
```
