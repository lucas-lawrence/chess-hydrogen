(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ChessEngineModule = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const FILES = 'abcdefgh';
  const RANKS = '87654321';

  const PIECE_VALUES = {
    p: 100,
    n: 320,
    b: 330,
    r: 500,
    q: 900,
    k: 20000
  };

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ];

  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

  const KING_OFFSETS = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1]
  ];

  const PROMOTION_TYPES = ['q', 'r', 'b', 'n'];

  function squareToAlgebraic(sq) {
    if (sq === null || sq === undefined || sq < 0 || sq > 63) return '-';
    const row = Math.floor(sq / 8);
    const col = sq % 8;
    return FILES[col] + RANKS[row];
  }

  function algebraicToSquare(alg) {
    if (!alg || alg === '-' || alg.length !== 2) return null;
    const col = FILES.indexOf(alg[0]);
    const row = RANKS.indexOf(alg[1]);
    if (col === -1 || row === -1) return null;
    return row * 8 + col;
  }

  function pieceColor(piece) {
    return piece ? piece[0] : null;
  }

  function pieceType(piece) {
    return piece ? piece[1] : null;
  }

  function oppositeColor(color) {
    return color === 'w' ? 'b' : 'w';
  }

  function fenCharToPiece(ch) {
    const lower = ch.toLowerCase();
    if (!'pnbrqk'.includes(lower)) return null;
    const color = ch === ch.toUpperCase() ? 'w' : 'b';
    return color + lower;
  }

  function pieceToFenChar(piece) {
    if (!piece) return '';
    const t = piece[1];
    return piece[0] === 'w' ? t.toUpperCase() : t;
  }

  class ChessEngine {
    constructor(fen = STARTING_FEN) {
      this.board = new Array(64).fill(null);
      this.turn = 'w';
      this.castling = { wK: false, wQ: false, bK: false, bQ: false };
      this.epSquare = null;
      this.halfmoveClock = 0;
      this.fullmoveNumber = 1;
      this.kingSquares = { w: -1, b: -1 };
      this.history = [];
      this.positionCounts = new Map();
      this.initialFen = STARTING_FEN;
      this.manualOutcome = null; // { status, winner, reason }
      this.loadFEN(fen);
    }

    reset() {
      this.loadFEN(STARTING_FEN);
    }

    loadFEN(fen) {
      if (typeof fen !== 'string') {
        throw new Error('FEN must be a string');
      }
      const parts = fen.trim().split(/\s+/);
      if (parts.length < 4) {
        throw new Error('Invalid FEN: expected at least 4 fields');
      }

      const [placement, activeColor, castlingStr, epStr, halfStr, fullStr] = parts;
      const rows = placement.split('/');
      if (rows.length !== 8) {
        throw new Error('Invalid FEN: expected 8 ranks');
      }

      const newBoard = new Array(64).fill(null);
      const newKingSquares = { w: -1, b: -1 };

      for (let r = 0; r < 8; r++) {
        let c = 0;
        for (const ch of rows[r]) {
          if (ch >= '1' && ch <= '8') {
            c += Number(ch);
          } else {
            const piece = fenCharToPiece(ch);
            if (!piece || c >= 8) {
              throw new Error(`Invalid FEN piece or rank length at rank ${8 - r}`);
            }
            const sq = r * 8 + c;
            newBoard[sq] = piece;
            if (piece === 'wk') newKingSquares.w = sq;
            if (piece === 'bk') newKingSquares.b = sq;
            c++;
          }
        }
        if (c !== 8) {
          throw new Error(`Invalid FEN rank width at rank ${8 - r}`);
        }
      }

      if (newKingSquares.w === -1 || newKingSquares.b === -1) {
        throw new Error('Invalid FEN: both kings must be present');
      }
      if (activeColor !== 'w' && activeColor !== 'b') {
        throw new Error('Invalid FEN: active color must be w or b');
      }

      const newCastling = {
        wK: castlingStr.includes('K') && newBoard[60] === 'wk' && newBoard[63] === 'wr',
        wQ: castlingStr.includes('Q') && newBoard[60] === 'wk' && newBoard[56] === 'wr',
        bK: castlingStr.includes('k') && newBoard[4] === 'bk' && newBoard[7] === 'br',
        bQ: castlingStr.includes('q') && newBoard[4] === 'bk' && newBoard[0] === 'br'
      };

      const epSquare = epStr === '-' ? null : algebraicToSquare(epStr);
      if (epStr !== '-' && epSquare === null) {
        throw new Error('Invalid FEN: bad en passant square');
      }

      const halfmoveClock = halfStr !== undefined ? Math.max(0, parseInt(halfStr, 10) || 0) : 0;
      const fullmoveNumber = fullStr !== undefined ? Math.max(1, parseInt(fullStr, 10) || 1) : 1;

      this.board = newBoard;
      this.turn = activeColor;
      this.castling = newCastling;
      this.epSquare = epSquare;
      this.halfmoveClock = halfmoveClock;
      this.fullmoveNumber = fullmoveNumber;
      this.kingSquares = newKingSquares;
      this.history = [];
      this.manualOutcome = null;
      this.positionCounts = new Map();

      const key = this.getPositionKey();
      this.positionCounts.set(key, 1);
      this.initialFen = this.toFEN();
    }

    toFEN() {
      const ranks = [];
      for (let r = 0; r < 8; r++) {
        let empty = 0;
        let line = '';
        for (let c = 0; c < 8; c++) {
          const piece = this.board[r * 8 + c];
          if (!piece) {
            empty++;
          } else {
            if (empty > 0) {
              line += String(empty);
              empty = 0;
            }
            line += pieceToFenChar(piece);
          }
        }
        if (empty > 0) line += String(empty);
        ranks.push(line);
      }

      let castling = '';
      if (this.castling.wK) castling += 'K';
      if (this.castling.wQ) castling += 'Q';
      if (this.castling.bK) castling += 'k';
      if (this.castling.bQ) castling += 'q';
      if (!castling) castling = '-';

      const ep = this.epSquare !== null ? squareToAlgebraic(this.epSquare) : '-';
      return `${ranks.join('/')} ${this.turn} ${castling} ${ep} ${this.halfmoveClock} ${this.fullmoveNumber}`;
    }

    getPositionKey() {
      // Board + turn + castling + effective epSquare (only if a legal ep capture exists)
      let boardKey = '';
      for (let i = 0; i < 64; i++) {
        boardKey += this.board[i] || '.';
      }
      const c =
        (this.castling.wK ? 'K' : '') +
        (this.castling.wQ ? 'Q' : '') +
        (this.castling.bK ? 'k' : '') +
        (this.castling.bQ ? 'q' : '');

      let epKey = '-';
      if (this.epSquare !== null && this._hasLegalEnPassantCapture()) {
        epKey = String(this.epSquare);
      }
      return `${boardKey}|${this.turn}|${c || '-'}|${epKey}`;
    }

    _hasLegalEnPassantCapture() {
      if (this.epSquare === null) return false;
      const epRow = Math.floor(this.epSquare / 8);
      const epCol = this.epSquare % 8;
      const pawnRow = this.turn === 'w' ? epRow + 1 : epRow - 1;
      const myPawn = this.turn + 'p';
      for (const dc of [-1, 1]) {
        const col = epCol + dc;
        if (col >= 0 && col < 8 && pawnRow >= 0 && pawnRow < 8) {
          const from = pawnRow * 8 + col;
          if (this.board[from] === myPawn) {
            const candidate = { from, to: this.epSquare, flags: 'ep' };
            const undoInfo = this.makeMoveInternal(candidate);
            const legal = !this.isKingInCheck(oppositeColor(this.turn));
            this.unmakeMoveInternal(undoInfo);
            if (legal) return true;
          }
        }
      }
      return false;
    }

    clone() {
      const copy = new ChessEngine(this.toFEN());
      copy.initialFen = this.initialFen;
      copy.positionCounts = new Map(this.positionCounts);
      copy.history = this.history.map((item) => ({
        ...item,
        move: { ...item.move },
        prevCastling: { ...item.prevCastling }
      }));
      copy.manualOutcome = this.manualOutcome ? { ...this.manualOutcome } : null;
      return copy;
    }

    getPiece(sq) {
      const idx = typeof sq === 'string' ? algebraicToSquare(sq) : sq;
      if (idx === null || idx < 0 || idx > 63) return null;
      const p = this.board[idx];
      return p ? { color: p[0], type: p[1], code: p } : null;
    }

    isSquareAttacked(sq, byColor) {
      const row = Math.floor(sq / 8);
      const col = sq % 8;

      // Pawn attacks (from perspective of target sq, look where attacking pawn would sit)
      const pawnSourceRow = byColor === 'w' ? row + 1 : row - 1;
      if (pawnSourceRow >= 0 && pawnSourceRow < 8) {
        const pawn = byColor + 'p';
        if (col - 1 >= 0 && this.board[pawnSourceRow * 8 + (col - 1)] === pawn) return true;
        if (col + 1 < 8 && this.board[pawnSourceRow * 8 + (col + 1)] === pawn) return true;
      }

      // Knight attacks
      const knight = byColor + 'n';
      for (let i = 0; i < 8; i++) {
        const r = row + KNIGHT_OFFSETS[i][0];
        const c = col + KNIGHT_OFFSETS[i][1];
        if (r >= 0 && r < 8 && c >= 0 && c < 8) {
          if (this.board[r * 8 + c] === knight) return true;
        }
      }

      // King attacks
      const king = byColor + 'k';
      for (let i = 0; i < 8; i++) {
        const r = row + KING_OFFSETS[i][0];
        const c = col + KING_OFFSETS[i][1];
        if (r >= 0 && r < 8 && c >= 0 && c < 8) {
          if (this.board[r * 8 + c] === king) return true;
        }
      }

      // Diagonal sliders (Bishop / Queen)
      const bishop = byColor + 'b';
      const queen = byColor + 'q';
      for (let d = 0; d < 4; d++) {
        const dr = BISHOP_DIRS[d][0];
        const dc = BISHOP_DIRS[d][1];
        let r = row + dr;
        let c = col + dc;
        while (r >= 0 && r < 8 && c >= 0 && c < 8) {
          const p = this.board[r * 8 + c];
          if (p !== null) {
            if (p === bishop || p === queen) return true;
            break;
          }
          r += dr;
          c += dc;
        }
      }

      // Orthogonal sliders (Rook / Queen)
      const rook = byColor + 'r';
      for (let d = 0; d < 4; d++) {
        const dr = ROOK_DIRS[d][0];
        const dc = ROOK_DIRS[d][1];
        let r = row + dr;
        let c = col + dc;
        while (r >= 0 && r < 8 && c >= 0 && c < 8) {
          const p = this.board[r * 8 + c];
          if (p !== null) {
            if (p === rook || p === queen) return true;
            break;
          }
          r += dr;
          c += dc;
        }
      }

      return false;
    }

    isKingInCheck(color = this.turn) {
      const kSq = this.kingSquares[color];
      if (kSq === -1) return false;
      return this.isSquareAttacked(kSq, oppositeColor(color));
    }

    generatePseudoLegalMoves(capturesOnly = false) {
      const moves = [];
      const us = this.turn;
      const them = oppositeColor(us);

      for (let sq = 0; sq < 64; sq++) {
        const piece = this.board[sq];
        if (!piece || piece[0] !== us) continue;

        const type = piece[1];
        const row = Math.floor(sq / 8);
        const col = sq % 8;

        if (type === 'p') {
          const forward = us === 'w' ? -1 : 1;
          const startRow = us === 'w' ? 6 : 1;
          const promoRow = us === 'w' ? 0 : 7;

          // Forward moves (excluded when capturesOnly unless promoting, wait: for quiescence we include capture + queen promo)
          const oneRow = row + forward;
          if (oneRow >= 0 && oneRow < 8) {
            const oneSq = oneRow * 8 + col;
            if (this.board[oneSq] === null) {
              if (oneRow === promoRow) {
                for (const promo of PROMOTION_TYPES) {
                  if (!capturesOnly || promo === 'q') {
                    moves.push({ from: sq, to: oneSq, promotion: promo, flags: 'p' });
                  }
                }
              } else if (!capturesOnly) {
                moves.push({ from: sq, to: oneSq, flags: 'n' });
                if (row === startRow) {
                  const twoRow = row + forward * 2;
                  const twoSq = twoRow * 8 + col;
                  if (this.board[twoSq] === null) {
                    moves.push({ from: sq, to: twoSq, flags: 'b' }); // double pawn push
                  }
                }
              }
            }
          }

          // Pawn captures
          for (const dc of [-1, 1]) {
            const nc = col + dc;
            if (nc < 0 || nc >= 8 || oneRow < 0 || oneRow >= 8) continue;
            const targetSq = oneRow * 8 + nc;
            const targetPiece = this.board[targetSq];
            if (targetPiece && targetPiece[0] === them) {
              if (oneRow === promoRow) {
                for (const promo of PROMOTION_TYPES) {
                  moves.push({ from: sq, to: targetSq, promotion: promo, flags: 'cp' });
                }
              } else {
                moves.push({ from: sq, to: targetSq, flags: 'c' });
              }
            } else if (this.epSquare === targetSq) {
              moves.push({ from: sq, to: targetSq, flags: 'ep' });
            }
          }
        } else if (type === 'n') {
          for (let i = 0; i < 8; i++) {
            const r = row + KNIGHT_OFFSETS[i][0];
            const c = col + KNIGHT_OFFSETS[i][1];
            if (r < 0 || r >= 8 || c < 0 || c >= 8) continue;
            const to = r * 8 + c;
            const target = this.board[to];
            if (target === null) {
              if (!capturesOnly) moves.push({ from: sq, to, flags: 'n' });
            } else if (target[0] === them) {
              moves.push({ from: sq, to, flags: 'c' });
            }
          }
        } else if (type === 'b' || type === 'r' || type === 'q') {
          const dirs = type === 'b' ? BISHOP_DIRS : type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
          for (let d = 0; d < dirs.length; d++) {
            const dr = dirs[d][0];
            const dc = dirs[d][1];
            let r = row + dr;
            let c = col + dc;
            while (r >= 0 && r < 8 && c >= 0 && c < 8) {
              const to = r * 8 + c;
              const target = this.board[to];
              if (target === null) {
                if (!capturesOnly) moves.push({ from: sq, to, flags: 'n' });
              } else {
                if (target[0] === them) {
                  moves.push({ from: sq, to, flags: 'c' });
                }
                break;
              }
              r += dr;
              c += dc;
            }
          }
        } else if (type === 'k') {
          for (let i = 0; i < 8; i++) {
            const r = row + KING_OFFSETS[i][0];
            const c = col + KING_OFFSETS[i][1];
            if (r < 0 || r >= 8 || c < 0 || c >= 8) continue;
            const to = r * 8 + c;
            const target = this.board[to];
            if (target === null) {
              if (!capturesOnly) moves.push({ from: sq, to, flags: 'n' });
            } else if (target[0] === them) {
              moves.push({ from: sq, to, flags: 'c' });
            }
          }

          // Castling
          if (!capturesOnly) {
            if (us === 'w' && sq === 60) {
              if (
                this.castling.wK &&
                this.board[61] === null &&
                this.board[62] === null &&
                this.board[63] === 'wr' &&
                !this.isSquareAttacked(60, 'b') &&
                !this.isSquareAttacked(61, 'b') &&
                !this.isSquareAttacked(62, 'b')
              ) {
                moves.push({ from: 60, to: 62, flags: 'k' });
              }
              if (
                this.castling.wQ &&
                this.board[59] === null &&
                this.board[58] === null &&
                this.board[57] === null &&
                this.board[56] === 'wr' &&
                !this.isSquareAttacked(60, 'b') &&
                !this.isSquareAttacked(59, 'b') &&
                !this.isSquareAttacked(58, 'b')
              ) {
                moves.push({ from: 60, to: 58, flags: 'q' });
              }
            } else if (us === 'b' && sq === 4) {
              if (
                this.castling.bK &&
                this.board[5] === null &&
                this.board[6] === null &&
                this.board[7] === 'br' &&
                !this.isSquareAttacked(4, 'w') &&
                !this.isSquareAttacked(5, 'w') &&
                !this.isSquareAttacked(6, 'w')
              ) {
                moves.push({ from: 4, to: 6, flags: 'k' });
              }
              if (
                this.castling.bQ &&
                this.board[3] === null &&
                this.board[2] === null &&
                this.board[1] === null &&
                this.board[0] === 'br' &&
                !this.isSquareAttacked(4, 'w') &&
                !this.isSquareAttacked(3, 'w') &&
                !this.isSquareAttacked(2, 'w')
              ) {
                moves.push({ from: 4, to: 2, flags: 'q' });
              }
            }
          }
        }
      }

      return moves;
    }

    makeMoveInternal(move) {
      const us = this.turn;
      const them = oppositeColor(us);
      const movingPiece = this.board[move.from];
      const capturedPiece =
        move.flags === 'ep'
          ? them + 'p'
          : this.board[move.to];

      const undoInfo = {
        move,
        movingPiece,
        capturedPiece,
        prevCastling: { ...this.castling },
        prevEpSquare: this.epSquare,
        prevHalfmove: this.halfmoveClock,
        prevFullmove: this.fullmoveNumber,
        prevKingW: this.kingSquares.w,
        prevKingB: this.kingSquares.b
      };

      // Clear source
      this.board[move.from] = null;

      // Handle en passant capture
      if (move.flags === 'ep') {
        const epCaptureSq = us === 'w' ? move.to + 8 : move.to - 8;
        this.board[epCaptureSq] = null;
      }

      // Place piece (or promoted piece)
      if (move.promotion) {
        this.board[move.to] = us + move.promotion;
      } else {
        this.board[move.to] = movingPiece;
      }

      // Update king position
      if (movingPiece[1] === 'k') {
        this.kingSquares[us] = move.to;
      }

      // Handle castling rook move
      if (move.flags === 'k') {
        if (us === 'w') {
          this.board[63] = null;
          this.board[61] = 'wr';
        } else {
          this.board[7] = null;
          this.board[5] = 'br';
        }
      } else if (move.flags === 'q') {
        if (us === 'w') {
          this.board[56] = null;
          this.board[59] = 'wr';
        } else {
          this.board[0] = null;
          this.board[3] = 'br';
        }
      }

      // Update castling rights when king/rook moves or rook is captured
      if (movingPiece === 'wk') {
        this.castling.wK = false;
        this.castling.wQ = false;
      } else if (movingPiece === 'bk') {
        this.castling.bK = false;
        this.castling.bQ = false;
      }
      if (move.from === 63 || move.to === 63) this.castling.wK = false;
      if (move.from === 56 || move.to === 56) this.castling.wQ = false;
      if (move.from === 7 || move.to === 7) this.castling.bK = false;
      if (move.from === 0 || move.to === 0) this.castling.bQ = false;

      // Update en passant square
      if (move.flags === 'b') {
        this.epSquare = us === 'w' ? move.to + 8 : move.to - 8;
      } else {
        this.epSquare = null;
      }

      // Update clocks
      if (movingPiece[1] === 'p' || capturedPiece !== null) {
        this.halfmoveClock = 0;
      } else {
        this.halfmoveClock++;
      }

      if (us === 'b') {
        this.fullmoveNumber++;
      }

      this.turn = them;
      return undoInfo;
    }

    unmakeMoveInternal(undoInfo) {
      const { move, movingPiece, capturedPiece } = undoInfo;
      const us = oppositeColor(this.turn);

      this.turn = us;
      this.castling = undoInfo.prevCastling;
      this.epSquare = undoInfo.prevEpSquare;
      this.halfmoveClock = undoInfo.prevHalfmove;
      this.fullmoveNumber = undoInfo.prevFullmove;
      this.kingSquares.w = undoInfo.prevKingW;
      this.kingSquares.b = undoInfo.prevKingB;

      // Restore castling rook
      if (move.flags === 'k') {
        if (us === 'w') {
          this.board[61] = null;
          this.board[63] = 'wr';
        } else {
          this.board[5] = null;
          this.board[7] = 'br';
        }
      } else if (move.flags === 'q') {
        if (us === 'w') {
          this.board[59] = null;
          this.board[56] = 'wr';
        } else {
          this.board[3] = null;
          this.board[0] = 'br';
        }
      }

      // Restore moving piece and captured piece
      this.board[move.from] = movingPiece;
      if (move.flags === 'ep') {
        this.board[move.to] = null;
        const epCaptureSq = us === 'w' ? move.to + 8 : move.to - 8;
        this.board[epCaptureSq] = capturedPiece;
      } else {
        this.board[move.to] = capturedPiece;
      }
    }

    generateLegalMoves(capturesOnly = false) {
      const pseudo = this.generatePseudoLegalMoves(capturesOnly);
      const legal = [];
      const us = this.turn;
      for (let i = 0; i < pseudo.length; i++) {
        const move = pseudo[i];
        const undoInfo = this.makeMoveInternal(move);
        if (!this.isKingInCheck(us)) {
          legal.push(move);
        }
        this.unmakeMoveInternal(undoInfo);
      }
      return legal;
    }

    getLegalMovesFrom(sq) {
      const idx = typeof sq === 'string' ? algebraicToSquare(sq) : sq;
      if (idx === null) return [];
      return this.generateLegalMoves().filter((m) => m.from === idx);
    }

    _computeSAN(move, allLegalMoves) {
      const movingPiece = this.board[move.from];
      const type = movingPiece[1];
      const isCapture = move.flags === 'c' || move.flags === 'cp' || move.flags === 'ep';

      let san = '';
      if (move.flags === 'k') {
        san = 'O-O';
      } else if (move.flags === 'q') {
        san = 'O-O-O';
      } else if (type === 'p') {
        if (isCapture) {
          san += FILES[move.from % 8] + 'x';
        }
        san += squareToAlgebraic(move.to);
        if (move.promotion) {
          san += '=' + move.promotion.toUpperCase();
        }
      } else {
        san += type.toUpperCase();
        // Disambiguation
        const conflicts = allLegalMoves.filter(
          (m) =>
            m.to === move.to &&
            m.from !== move.from &&
            this.board[m.from] === movingPiece
        );
        if (conflicts.length > 0) {
          const fromCol = move.from % 8;
          const fromRow = Math.floor(move.from / 8);
          const sameFile = conflicts.some((m) => m.from % 8 === fromCol);
          const sameRank = conflicts.some((m) => Math.floor(m.from / 8) === fromRow);
          if (!sameFile) {
            san += FILES[fromCol];
          } else if (!sameRank) {
            san += RANKS[fromRow];
          } else {
            san += FILES[fromCol] + RANKS[fromRow];
          }
        }
        if (isCapture) san += 'x';
        san += squareToAlgebraic(move.to);
      }

      // Temporarily apply to check for check or checkmate
      const undoInfo = this.makeMoveInternal(move);
      const inCheck = this.isKingInCheck(this.turn);
      if (inCheck) {
        const replies = this.generateLegalMoves();
        san += replies.length === 0 ? '#' : '+';
      }
      this.unmakeMoveInternal(undoInfo);

      return san;
    }

    makeMove(input) {
      if (this.manualOutcome) return null;

      let fromSq;
      let toSq;
      let promotion;

      if (typeof input === 'string') {
        // UCI format like e2e4 or e7e8q
        const cleaned = input.trim().toLowerCase();
        if (cleaned.length >= 4) {
          fromSq = algebraicToSquare(cleaned.slice(0, 2));
          toSq = algebraicToSquare(cleaned.slice(2, 4));
          promotion = cleaned.length > 4 ? cleaned[4] : undefined;
        }
      } else if (input && typeof input === 'object') {
        fromSq = typeof input.from === 'string' ? algebraicToSquare(input.from) : input.from;
        toSq = typeof input.to === 'string' ? algebraicToSquare(input.to) : input.to;
        promotion = input.promotion ? input.promotion.toLowerCase() : undefined;
      }

      const legalMoves = this.generateLegalMoves();
      const matched = legalMoves.find(
        (m) =>
          m.from === fromSq &&
          m.to === toSq &&
          (m.promotion === promotion || (!m.promotion && !promotion) || (m.promotion === 'q' && promotion === undefined && input && input.autoPromote))
      );

      if (!matched) return null;

      const san = this._computeSAN(matched, legalMoves);
      const undoInfo = this.makeMoveInternal(matched);
      const posKey = this.getPositionKey();
      this.positionCounts.set(posKey, (this.positionCounts.get(posKey) || 0) + 1);

      const record = {
        move: { ...matched },
        san,
        piece: undoInfo.movingPiece,
        captured: undoInfo.capturedPiece,
        prevCastling: undoInfo.prevCastling,
        prevEpSquare: undoInfo.prevEpSquare,
        prevHalfmove: undoInfo.prevHalfmove,
        prevFullmove: undoInfo.prevFullmove,
        prevKingW: undoInfo.prevKingW,
        prevKingB: undoInfo.prevKingB,
        positionKey: posKey,
        fenAfter: this.toFEN(),
        uci: squareToAlgebraic(matched.from) + squareToAlgebraic(matched.to) + (matched.promotion || '')
      };

      this.history.push(record);
      return record;
    }

    undo() {
      if (this.history.length === 0) return null;
      this.manualOutcome = null;
      const record = this.history.pop();

      const count = this.positionCounts.get(record.positionKey) || 0;
      if (count <= 1) {
        this.positionCounts.delete(record.positionKey);
      } else {
        this.positionCounts.set(record.positionKey, count - 1);
      }

      this.unmakeMoveInternal({
        move: record.move,
        movingPiece: record.piece,
        capturedPiece: record.captured,
        prevCastling: record.prevCastling,
        prevEpSquare: record.prevEpSquare,
        prevHalfmove: record.prevHalfmove,
        prevFullmove: record.prevFullmove,
        prevKingW: record.prevKingW,
        prevKingB: record.prevKingB
      });

      return record;
    }

    isInsufficientMaterial() {
      const pieces = { w: [], b: [] };
      for (let sq = 0; sq < 64; sq++) {
        const p = this.board[sq];
        if (!p || p[1] === 'k') continue;
        pieces[p[0]].push({ type: p[1], sq });
      }

      const wCount = pieces.w.length;
      const bCount = pieces.b.length;

      // K vs K
      if (wCount === 0 && bCount === 0) return true;
      // K + minor vs K
      if (wCount === 1 && bCount === 0 && (pieces.w[0].type === 'n' || pieces.w[0].type === 'b')) return true;
      if (bCount === 1 && wCount === 0 && (pieces.b[0].type === 'n' || pieces.b[0].type === 'b')) return true;
      // K + B vs K + B on same square color
      if (
        wCount === 1 &&
        bCount === 1 &&
        pieces.w[0].type === 'b' &&
        pieces.b[0].type === 'b'
      ) {
        const wSqColor = (Math.floor(pieces.w[0].sq / 8) + (pieces.w[0].sq % 8)) % 2;
        const bSqColor = (Math.floor(pieces.b[0].sq / 8) + (pieces.b[0].sq % 8)) % 2;
        if (wSqColor === bSqColor) return true;
      }
      return false;
    }

    isThreefoldRepetition() {
      const key = this.getPositionKey();
      return (this.positionCounts.get(key) || 0) >= 3;
    }

    setManualOutcome(status, winner = null, reason = '') {
      this.manualOutcome = { status, winner, reason };
    }

    getGameStatus() {
      if (this.manualOutcome) {
        return {
          isOver: true,
          ...this.manualOutcome,
          inCheck: this.isKingInCheck(this.turn)
        };
      }

      const legalMoves = this.generateLegalMoves();
      const inCheck = this.isKingInCheck(this.turn);

      if (legalMoves.length === 0) {
        if (inCheck) {
          const winner = oppositeColor(this.turn);
          return {
            isOver: true,
            status: 'checkmate',
            winner,
            reason: `${winner === 'w' ? 'White' : 'Black'} wins by checkmate`,
            inCheck: true
          };
        }
        return {
          isOver: true,
          status: 'stalemate',
          winner: null,
          reason: 'Draw by stalemate',
          inCheck: false
        };
      }

      if (this.halfmoveClock >= 100) {
        return {
          isOver: true,
          status: 'draw_fifty_move',
          winner: null,
          reason: 'Draw by fifty-move rule',
          inCheck
        };
      }

      if (this.isThreefoldRepetition()) {
        return {
          isOver: true,
          status: 'draw_repetition',
          winner: null,
          reason: 'Draw by threefold repetition',
          inCheck
        };
      }

      if (this.isInsufficientMaterial()) {
        return {
          isOver: true,
          status: 'draw_insufficient',
          winner: null,
          reason: 'Draw by insufficient material',
          inCheck
        };
      }

      return {
        isOver: false,
        status: 'playing',
        winner: null,
        reason: '',
        inCheck
      };
    }

    getCapturedMaterial() {
      // Compare current board pieces against standard starting army (supports custom FEN cleanly too, or track captures in history)
      const startCounts = { p: 8, n: 2, b: 2, r: 2, q: 1 };
      const current = {
        w: { p: 0, n: 0, b: 0, r: 0, q: 0 },
        b: { p: 0, n: 0, b: 0, r: 0, q: 0 }
      };
      let wScore = 0;
      let bScore = 0;

      for (let i = 0; i < 64; i++) {
        const p = this.board[i];
        if (!p || p[1] === 'k') continue;
        const c = p[0];
        const t = p[1];
        current[c][t]++;
        const val = PIECE_VALUES[t];
        if (c === 'w') wScore += val;
        else bScore += val;
      }

      // Captured pieces shown by the side that captured them
      const capturedByWhite = [];
      const capturedByBlack = [];
      const order = ['q', 'r', 'b', 'n', 'p'];

      for (const t of order) {
        const missingBlack = Math.max(0, startCounts[t] - current.b[t]);
        for (let i = 0; i < missingBlack; i++) capturedByWhite.push('b' + t);

        const missingWhite = Math.max(0, startCounts[t] - current.w[t]);
        for (let i = 0; i < missingWhite; i++) capturedByBlack.push('w' + t);
      }

      const diff = Math.round((wScore - bScore) / 100);
      return {
        capturedByWhite,
        capturedByBlack,
        advantage: diff // > 0 means White is ahead in material
      };
    }

    perft(depth) {
      if (depth === 0) return 1;
      const moves = this.generateLegalMoves();
      if (depth === 1) return moves.length;
      let nodes = 0;
      for (let i = 0; i < moves.length; i++) {
        const undoInfo = this.makeMoveInternal(moves[i]);
        nodes += this.perft(depth - 1);
        this.unmakeMoveInternal(undoInfo);
      }
      return nodes;
    }
  }

  return {
    ChessEngine,
    STARTING_FEN,
    PIECE_VALUES,
    squareToAlgebraic,
    algebraicToSquare,
    pieceColor,
    pieceType,
    oppositeColor
  };
});
