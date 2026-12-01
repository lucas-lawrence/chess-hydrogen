(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./engine.js'));
  } else {
    root.ChessAIModule = factory(root.ChessEngineModule);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (EngineMod) {
  'use strict';

  const { PIECE_VALUES, oppositeColor } = EngineMod;

  const INF = 1000000;
  const MATE_SCORE = 900000;

  // Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
  const PAWN_PST = [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 27, 27, 10,  5,  5,
     0,  0,  0, 24, 24,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-22,-22, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0
  ];

  const KNIGHT_PST = [
    -50,-40,-30,-30,-30,-30,-40,-50,
    -40,-20,  0,  0,  0,  0,-20,-40,
    -30,  0, 10, 15, 15, 10,  0,-30,
    -30,  5, 15, 20, 20, 15,  5,-30,
    -30,  0, 15, 20, 20, 15,  0,-30,
    -30,  5, 10, 15, 15, 10,  5,-30,
    -40,-20,  0,  5,  5,  0,-20,-40,
    -50,-40,-30,-30,-30,-30,-40,-50
  ];

  const BISHOP_PST = [
    -20,-10,-10,-10,-10,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  8, 12, 12,  8,  0,-10,
    -10,  6,  6, 12, 12,  6,  6,-10,
    -10,  0, 12, 12, 12, 12,  0,-10,
    -10, 10, 10, 10, 10, 10, 10,-10,
    -10,  6,  0,  0,  0,  0,  6,-10,
    -20,-10,-10,-10,-10,-10,-10,-20
  ];

  const ROOK_PST = [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 12, 12, 12, 12, 12, 12,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0
  ];

  const QUEEN_PST = [
    -20,-10,-10, -5, -5,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5,  5,  5,  5,  0,-10,
     -5,  0,  5,  5,  5,  5,  0, -5,
      0,  0,  5,  5,  5,  5,  0, -5,
    -10,  5,  5,  5,  5,  5,  0,-10,
    -10,  0,  5,  0,  0,  0,  0,-10,
    -20,-10,-10, -5, -5,-10,-10,-20
  ];

  const KING_MID_PST = [
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -20,-30,-30,-40,-40,-30,-30,-20,
    -10,-20,-20,-20,-20,-20,-20,-10,
     20, 20,  0,  0,  0,  0, 20, 20,
     20, 30, 10,  0,  0, 10, 30, 20
  ];

  const KING_END_PST = [
    -50,-40,-30,-20,-20,-30,-40,-50,
    -30,-20,-10,  0,  0,-10,-20,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-30,  0,  0,  0,  0,-30,-30,
    -50,-30,-30,-30,-30,-30,-30,-50
  ];

  const PST_MAP = {
    p: PAWN_PST,
    n: KNIGHT_PST,
    b: BISHOP_PST,
    r: ROOK_PST,
    q: QUEEN_PST
  };

  function mirrorSquare(sq) {
    const row = Math.floor(sq / 8);
    const col = sq % 8;
    return (7 - row) * 8 + col;
  }

  // Evaluate position from the perspective of `engine.turn` (negamax convention)
  function evaluatePosition(engine) {
    let whiteScore = 0;
    let blackScore = 0;
    let whiteNonPawnMaterial = 0;
    let blackNonPawnMaterial = 0;
    let whiteBishops = 0;
    let blackBishops = 0;

    const whitePawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
    const blackPawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];

    for (let sq = 0; sq < 64; sq++) {
      const piece = engine.board[sq];
      if (!piece) continue;
      const color = piece[0];
      const type = piece[1];
      const val = PIECE_VALUES[type];
      const pstSq = color === 'w' ? sq : mirrorSquare(sq);

      if (type !== 'k') {
        const pstBonus = PST_MAP[type][pstSq];
        if (color === 'w') {
          whiteScore += val + pstBonus;
          if (type === 'p') {
            whitePawnFiles[sq % 8]++;
          } else {
            whiteNonPawnMaterial += val;
            if (type === 'b') whiteBishops++;
          }
        } else {
          blackScore += val + pstBonus;
          if (type === 'p') {
            blackPawnFiles[sq % 8]++;
          } else {
            blackNonPawnMaterial += val;
            if (type === 'b') blackBishops++;
          }
        }
      }
    }

    // Tapered king PST based on remaining non-pawn material
    const isEndgame = whiteNonPawnMaterial <= 1300 && blackNonPawnMaterial <= 1300;
    const kingTable = isEndgame ? KING_END_PST : KING_MID_PST;

    if (engine.kingSquares.w !== -1) {
      whiteScore += kingTable[engine.kingSquares.w];
    }
    if (engine.kingSquares.b !== -1) {
      blackScore += kingTable[mirrorSquare(engine.kingSquares.b)];
    }

    // Bishop pair bonus
    if (whiteBishops >= 2) whiteScore += 35;
    if (blackBishops >= 2) blackScore += 35;

    // Doubled pawn penalty
    for (let f = 0; f < 8; f++) {
      if (whitePawnFiles[f] > 1) whiteScore -= 12 * (whitePawnFiles[f] - 1);
      if (blackPawnFiles[f] > 1) blackScore -= 12 * (blackPawnFiles[f] - 1);
    }

    const totalWhiteMinusBlack = whiteScore - blackScore;
    return engine.turn === 'w' ? totalWhiteMinusBlack : -totalWhiteMinusBlack;
  }

  const DIFFICULTIES = {
    easy: {
      name: 'Casual',
      maxDepth: 2,
      timeLimitMs: 350,
      useQuiescence: false,
      noiseCp: 45
    },
    medium: {
      name: 'Club',
      maxDepth: 3,
      timeLimitMs: 700,
      useQuiescence: true,
      noiseCp: 0
    },
    hard: {
      name: 'Master',
      maxDepth: 4,
      timeLimitMs: 1400,
      useQuiescence: true,
      noiseCp: 0
    }
  };

  function scoreMoveForOrdering(engine, move, pvMove, killers, ply) {
    if (
      pvMove &&
      move.from === pvMove.from &&
      move.to === pvMove.to &&
      move.promotion === pvMove.promotion
    ) {
      return 1000000;
    }

    let score = 0;
    const attacker = engine.board[move.from];
    const victim =
      move.flags === 'ep'
        ? oppositeColor(engine.turn) + 'p'
        : engine.board[move.to];

    if (victim) {
      // MVV-LVA
      score += 100000 + PIECE_VALUES[victim[1]] * 10 - PIECE_VALUES[attacker[1]];
    }

    if (move.promotion) {
      score += 80000 + PIECE_VALUES[move.promotion];
    }

    if (!victim && killers[ply]) {
      for (let k = 0; k < killers[ply].length; k++) {
        const km = killers[ply][k];
        if (km && km.from === move.from && km.to === move.to && km.promotion === move.promotion) {
          score += 50000 - k * 1000;
          break;
        }
      }
    }

    if (move.flags === 'k' || move.flags === 'q') {
      score += 400;
    }

    return score;
  }

  function orderMoves(engine, moves, pvMove, killers, ply) {
    const scored = moves.map((m) => ({
      move: m,
      score: scoreMoveForOrdering(engine, m, pvMove, killers, ply)
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.move);
  }

  function chooseBestMove(engine, difficultyKey = 'medium', options = {}) {
    const config = DIFFICULTIES[difficultyKey] || DIFFICULTIES.medium;
    const maxDepth = options.maxDepth || config.maxDepth;
    const timeLimitMs = options.timeLimitMs || config.timeLimitMs;
    const useQuiescence =
      options.useQuiescence !== undefined ? options.useQuiescence : config.useQuiescence;
    const noiseCp = options.noiseCp !== undefined ? options.noiseCp : config.noiseCp;

    const searchEngine = engine.clone();
    const legalRootMoves = searchEngine.generateLegalMoves();
    if (legalRootMoves.length === 0) return null;
    if (legalRootMoves.length === 1) {
      return { move: legalRootMoves[0], score: 0, depth: 1, nodes: 1 };
    }

    const startTime = Date.now();
    let aborted = false;
    let nodes = 0;
    const killers = Array.from({ length: 32 }, () => [null, null]);

    function checkTime() {
      if ((nodes & 1023) === 0 && Date.now() - startTime >= timeLimitMs) {
        aborted = true;
      }
      return aborted;
    }

    function quiescence(alpha, beta, qDepth = 0) {
      nodes++;
      if (checkTime()) return 0;

      const standPat = evaluatePosition(searchEngine);
      if (standPat >= beta) return beta;
      if (alpha < standPat) alpha = standPat;
      if (qDepth >= 4) return alpha;

      const captures = searchEngine.generateLegalMoves(true);
      const ordered = orderMoves(searchEngine, captures, null, killers, 0);

      for (let i = 0; i < ordered.length; i++) {
        const move = ordered[i];
        const undoInfo = searchEngine.makeMoveInternal(move);
        const score = -quiescence(-beta, -alpha, qDepth + 1);
        searchEngine.unmakeMoveInternal(undoInfo);

        if (aborted) return 0;
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
      }
      return alpha;
    }

    function alphabeta(depth, ply, alpha, beta, pvMove) {
      nodes++;
      if (checkTime()) return 0;

      // Fifty-move or insufficient material check at interior nodes
      if (searchEngine.halfmoveClock >= 100) return 0;

      if (depth <= 0) {
        return useQuiescence ? quiescence(alpha, beta) : evaluatePosition(searchEngine);
      }

      const moves = searchEngine.generateLegalMoves();
      if (moves.length === 0) {
        if (searchEngine.isKingInCheck(searchEngine.turn)) {
          return -MATE_SCORE + ply;
        }
        return 0; // Stalemate
      }

      const ordered = orderMoves(searchEngine, moves, pvMove, killers, ply);

      for (let i = 0; i < ordered.length; i++) {
        const move = ordered[i];
        const isQuiet = move.flags === 'n' || move.flags === 'b' || move.flags === 'k' || move.flags === 'q';
        const undoInfo = searchEngine.makeMoveInternal(move);
        const score = -alphabeta(depth - 1, ply + 1, -beta, -alpha, null);
        searchEngine.unmakeMoveInternal(undoInfo);

        if (aborted) return 0;

        if (score >= beta) {
          if (isQuiet && ply < 32) {
            killers[ply][1] = killers[ply][0];
            killers[ply][0] = move;
          }
          return beta;
        }
        if (score > alpha) {
          alpha = score;
        }
      }
      return alpha;
    }

    let bestMove = legalRootMoves[0];
    let bestScore = -INF;
    let completedDepth = 0;

    // Iterative deepening
    for (let depth = 1; depth <= maxDepth; depth++) {
      const orderedRoot = orderMoves(searchEngine, legalRootMoves, bestMove, killers, 0);
      let iterBestMove = orderedRoot[0];
      let iterBestScore = -INF;
      let alpha = -INF;
      const beta = INF;
      const rootEvaluations = [];

      for (let i = 0; i < orderedRoot.length; i++) {
        const move = orderedRoot[i];
        const undoInfo = searchEngine.makeMoveInternal(move);

        // Check repetition penalty at root so AI avoids accidentally repeating when winning
        const posKey = searchEngine.getPositionKey();
        const priorCount = engine.positionCounts.get(posKey) || 0;

        let score;
        if (priorCount >= 2) {
          score = 0; // Threefold repetition draw
        } else {
          // On the final depth when noise is enabled, use a full window at the root
          // so fail-low moves are not clamped to alpha and confused with near-best moves.
          const useFullWindow = depth === maxDepth && noiseCp > 0;
          const childAlpha = useFullWindow ? -INF : -beta;
          const childBeta = useFullWindow ? INF : -alpha;
          score = -alphabeta(depth - 1, 1, childAlpha, childBeta, null);
        }

        searchEngine.unmakeMoveInternal(undoInfo);

        if (aborted) break;

        rootEvaluations.push({ move, score });

        if (score > iterBestScore) {
          iterBestScore = score;
          iterBestMove = move;
        }
        if (score > alpha) {
          alpha = score;
        }
      }

      if (aborted) break;

      bestMove = iterBestMove;
      bestScore = iterBestScore;
      completedDepth = depth;

      // Apply controlled noise on final completed depth for lower difficulties
      if (depth === maxDepth && noiseCp > 0 && rootEvaluations.length > 1) {
        const nearBest = rootEvaluations.filter(
          (entry) => bestScore - entry.score <= noiseCp
        );
        if (nearBest.length > 1) {
          const picked = nearBest[Math.floor(Math.random() * nearBest.length)];
          bestMove = picked.move;
          bestScore = picked.score;
        }
      }

      // Stop early if forced mate is found
      if (bestScore >= MATE_SCORE - 50) break;
    }

    return {
      move: bestMove,
      score: bestScore,
      depth: completedDepth,
      nodes
    };
  }

  return {
    DIFFICULTIES,
    evaluatePosition,
    chooseBestMove
  };
});
