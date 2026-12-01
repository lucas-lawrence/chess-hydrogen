const test = require('node:test');
const assert = require('node:assert/strict');
const { ChessEngine, squareToAlgebraic } = require('../src/engine.js');
const { chooseBestMove } = require('../src/ai.js');

test('AI finds forced mate in 1', () => {
  // White has Queen on h5 and Bishop on c4 against Scholar's Mate target f7
  const engine = new ChessEngine('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  const result = chooseBestMove(engine, 'medium');
  assert.ok(result && result.move);
  const uci = squareToAlgebraic(result.move.from) + squareToAlgebraic(result.move.to);
  assert.equal(uci, 'h5f7');
});

test('AI captures undefended queen', () => {
  const engine = new ChessEngine('4k3/8/8/3q4/8/3R4/8/4K3 w - - 0 1');
  for (const level of ['easy', 'medium', 'hard']) {
    const result = chooseBestMove(engine, level);
    assert.ok(result && result.move);
    const uci = squareToAlgebraic(result.move.from) + squareToAlgebraic(result.move.to);
    assert.equal(uci, 'd3d5', `Expected ${level} AI to capture queen`);
  }
});

test('AI avoids stalemate when far ahead', () => {
  // White has K+Q vs K, several moves available; AI must find mate or keep opponent with moves, not stalemate
  const engine = new ChessEngine('7k/8/5K2/8/8/8/6Q1/8 w - - 0 1');
  const result = chooseBestMove(engine, 'hard');
  assert.ok(result && result.move);
  const copy = engine.clone();
  copy.makeMove(result.move);
  const status = copy.getGameStatus();
  assert.notEqual(status.status, 'stalemate');
});
