const test = require('node:test');
const assert = require('node:assert/strict');
const { ChessEngine, STARTING_FEN } = require('../src/engine.js');

test('Perft starting position depths 1-4', () => {
  const engine = new ChessEngine(STARTING_FEN);
  assert.equal(engine.perft(1), 20);
  assert.equal(engine.perft(2), 400);
  assert.equal(engine.perft(3), 8902);
  assert.equal(engine.perft(4), 197281);
});

test('Perft Kiwipete position depths 1-3 (castling, pins, captures)', () => {
  const kiwipete = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const engine = new ChessEngine(kiwipete);
  assert.equal(engine.perft(1), 48);
  assert.equal(engine.perft(2), 2039);
  assert.equal(engine.perft(3), 97862);
});

test('Perft position 3 (en passant horizontal pin)', () => {
  const pos3 = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
  const engine = new ChessEngine(pos3);
  assert.equal(engine.perft(1), 14);
  assert.equal(engine.perft(2), 191);
  assert.equal(engine.perft(3), 2812);
});

test('Perft position 4 (promotions and castling flags)', () => {
  const pos4 = 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1';
  const engine = new ChessEngine(pos4);
  assert.equal(engine.perft(1), 6);
  assert.equal(engine.perft(2), 264);
  assert.equal(engine.perft(3), 9467);
});

test('Scholar\'s Mate produces checkmate and proper SAN', () => {
  const engine = new ChessEngine();
  assert.equal(engine.makeMove('e2e4').san, 'e4');
  assert.equal(engine.makeMove('e7e5').san, 'e5');
  assert.equal(engine.makeMove('d1h5').san, 'Qh5');
  assert.equal(engine.makeMove('b8c6').san, 'Nc6');
  assert.equal(engine.makeMove('f1c4').san, 'Bc4');
  assert.equal(engine.makeMove('g8f6').san, 'Nf6');
  const mateMove = engine.makeMove('h5f7');
  assert.equal(mateMove.san, 'Qxf7#');

  const status = engine.getGameStatus();
  assert.equal(status.isOver, true);
  assert.equal(status.status, 'checkmate');
  assert.equal(status.winner, 'w');
});

test('Stalemate detection', () => {
  const engine = new ChessEngine('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  const status = engine.getGameStatus();
  assert.equal(status.isOver, true);
  assert.equal(status.status, 'stalemate');
  assert.equal(status.winner, null);
});

test('En passant capture and undo restore exact FEN', () => {
  const engine = new ChessEngine('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
  const fenBefore = engine.toFEN();
  const ep = engine.makeMove('e5d6');
  assert.ok(ep);
  assert.equal(ep.san, 'exd6');
  assert.equal(engine.getPiece('d5'), null);
  assert.equal(engine.getPiece('d6').code, 'wp');

  engine.undo();
  assert.equal(engine.toFEN(), fenBefore);
});

test('Castling rights revoked when corner rook is captured', () => {
  const engine = new ChessEngine('r3k2r/8/8/8/8/8/1B6/4K3 w kq - 0 1');
  assert.equal(engine.castling.bK, true);
  engine.makeMove('b2h8');
  assert.equal(engine.castling.bK, false);
  assert.equal(engine.castling.bQ, true);
});

test('Insufficient material rules', () => {
  // K+B vs K+B same color (c1 dark, f8 dark -> c1=(7,2)->9 odd, f8=(0,5)->5 odd)
  const sameColor = new ChessEngine('5b1k/8/8/8/8/8/8/2B1K3 w - - 0 1');
  assert.equal(sameColor.getGameStatus().status, 'draw_insufficient');

  // K+B vs K+B opposite color (c1 dark, g8 light -> g8=(0,6)->6 even)
  const oppColor = new ChessEngine('6bk/8/8/8/8/8/8/2B1K3 w - - 0 1');
  assert.equal(oppColor.getGameStatus().status, 'playing');
});

test('Threefold repetition detection and undo', () => {
  const engine = new ChessEngine();
  const seq = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
  for (const m of seq) {
    assert.ok(engine.makeMove(m));
  }
  assert.equal(engine.getGameStatus().status, 'draw_repetition');

  engine.undo();
  assert.equal(engine.getGameStatus().status, 'playing');
});

test('SAN disambiguation for knights', () => {
  const engine = new ChessEngine('4k3/8/8/8/8/8/1N3N2/4K3 w - - 0 1');
  const move = engine.makeMove('b2d3');
  assert.equal(move.san, 'Nbd3');
});

test('Promotion generates all 4 options and sets promoted piece', () => {
  const engine = new ChessEngine('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const moves = engine.getLegalMovesFrom('a7');
  assert.equal(moves.length, 4);
  const promo = engine.makeMove({ from: 'a7', to: 'a8', promotion: 'n' });
  assert.equal(promo.san, 'a8=N');
  assert.equal(engine.getPiece('a8').code, 'wn');

  // Verify promotion with check adds '+'
  const checkEngine = new ChessEngine('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const queenPromo = checkEngine.makeMove({ from: 'a7', to: 'a8', promotion: 'q' });
  assert.equal(queenPromo.san, 'a8=Q+');
});
