(function () {
  'use strict';

  const {
    ChessEngine,
    STARTING_FEN,
    squareToAlgebraic,
    oppositeColor
  } = window.ChessEngineModule;
  const { chooseBestMove, evaluatePosition, DIFFICULTIES } = window.ChessAIModule;
  const { getPieceSVG, getPieceLabel } = window.ChessPiecesModule;
  const { SoundEngine } = window.ChessSoundModule;

  const sound = new SoundEngine();

  const state = {
    engine: new ChessEngine(STARTING_FEN),
    mode: 'ai',          // 'ai' | 'local'
    humanColor: 'w',     // 'w' | 'b' (used in 'ai' mode)
    difficulty: 'medium',
    flipped: false,
    selectedSq: null,
    legalTargets: [],
    hintMove: null,
    pendingPromotion: null, // { from, to }
    viewPly: null,          // null = live, number = 0..history.length
    gameOverDismissed: false,
    aiTimer: null,
    timeControl: { baseMs: 600000, incMs: 0 }, // 10+0 default
    clocks: { w: 600000, b: 600000 },
    clockInterval: null,
    lastTickAt: null,
    drag: null
  };

  // DOM References
  const el = {
    modeSubtitle: document.getElementById('modeSubtitle'),
    themeSelect: document.getElementById('themeSelect'),
    btnSound: document.getElementById('btnSound'),
    soundIcon: document.getElementById('soundIcon'),
    btnFlip: document.getElementById('btnFlip'),
    btnFenModal: document.getElementById('btnFenModal'),
    btnNewGame: document.getElementById('btnNewGame'),

    evalFillBlack: document.getElementById('evalFillBlack'),
    evalScore: document.getElementById('evalScore'),

    topPlayerBar: document.getElementById('topPlayerBar'),
    topAvatar: document.getElementById('topAvatar'),
    topPlayerName: document.getElementById('topPlayerName'),
    topCaptured: document.getElementById('topCaptured'),
    topClock: document.getElementById('topClock'),

    bottomPlayerBar: document.getElementById('bottomPlayerBar'),
    bottomAvatar: document.getElementById('bottomAvatar'),
    bottomPlayerName: document.getElementById('bottomPlayerName'),
    bottomCaptured: document.getElementById('bottomCaptured'),
    bottomClock: document.getElementById('bottomClock'),

    chessboard: document.getElementById('chessboard'),
    promotionOverlay: document.getElementById('promotionOverlay'),
    promotionChoices: document.getElementById('promotionChoices'),
    gameOverOverlay: document.getElementById('gameOverOverlay'),
    gameOverBadge: document.getElementById('gameOverBadge'),
    gameOverTitle: document.getElementById('gameOverTitle'),
    gameOverReason: document.getElementById('gameOverReason'),
    btnRematch: document.getElementById('btnRematch'),
    btnReviewBoard: document.getElementById('btnReviewBoard'),

    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
    thinkingBadge: document.getElementById('thinkingBadge'),

    btnNavStart: document.getElementById('btnNavStart'),
    btnNavPrev: document.getElementById('btnNavPrev'),
    btnNavNext: document.getElementById('btnNavNext'),
    btnNavLive: document.getElementById('btnNavLive'),
    movesScroll: document.getElementById('movesScroll'),
    movesEmpty: document.getElementById('movesEmpty'),
    movesTable: document.getElementById('movesTable'),
    movesBody: document.getElementById('movesBody'),

    btnUndo: document.getElementById('btnUndo'),
    btnHint: document.getElementById('btnHint'),
    btnCopyPgn: document.getElementById('btnCopyPgn'),
    btnResign: document.getElementById('btnResign'),

    fenDisplay: document.getElementById('fenDisplay'),
    btnCopyFen: document.getElementById('btnCopyFen'),

    newGameModal: document.getElementById('newGameModal'),
    newGameForm: document.getElementById('newGameForm'),
    btnCloseNewGame: document.getElementById('btnCloseNewGame'),
    btnCancelNewGame: document.getElementById('btnCancelNewGame'),
    modeSegment: document.getElementById('modeSegment'),
    sideSegment: document.getElementById('sideSegment'),
    difficultySegment: document.getElementById('difficultySegment'),
    aiOptionsGroup: document.getElementById('aiOptionsGroup'),
    timeControlSelect: document.getElementById('timeControlSelect'),

    fenModal: document.getElementById('fenModal'),
    fenForm: document.getElementById('fenForm'),
    fenInput: document.getElementById('fenInput'),
    fenError: document.getElementById('fenError'),
    btnCloseFenModal: document.getElementById('btnCloseFenModal'),
    btnCancelFen: document.getElementById('btnCancelFen'),

    dragGhost: document.getElementById('dragGhost'),
    toast: document.getElementById('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 2100);
  }

  function parseTimeControl(val) {
    if (!val || val === 'untimed') return { baseMs: 0, incMs: 0 };
    const [sec, inc] = val.split('+').map(Number);
    return { baseMs: sec * 1000, incMs: (inc || 0) * 1000 };
  }

  function formatClock(ms) {
    const clamped = Math.max(0, ms);
    const totalTenths = Math.floor(clamped / 100);
    const totalSecs = Math.floor(clamped / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    if (clamped < 20000 && clamped > 0) {
      const tenths = totalTenths % 10;
      return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function stopClock() {
    if (state.clockInterval) {
      clearInterval(state.clockInterval);
      state.clockInterval = null;
    }
    state.lastTickAt = null;
  }

  function startClockIfNeeded() {
    if (state.timeControl.baseMs <= 0) return;
    if (state.engine.history.length === 0) return;
    const status = state.engine.getGameStatus();
    if (status.isOver) {
      stopClock();
      return;
    }
    if (state.clockInterval) return;

    state.lastTickAt = Date.now();
    state.clockInterval = setInterval(() => {
      const now = Date.now();
      const delta = now - state.lastTickAt;
      state.lastTickAt = now;

      const active = state.engine.turn;
      state.clocks[active] = Math.max(0, state.clocks[active] - delta);
      renderClocks();

      if (state.clocks[active] <= 0) {
        stopClock();
        cancelAITurn();
        const winner = oppositeColor(active);
        state.engine.setManualOutcome(
          'timeout',
          winner,
          `${winner === 'w' ? 'White' : 'Black'} wins on time`
        );
        sound.playGameEnd(true);
        state.gameOverDismissed = false;
        renderAll();
      }
    }, 100);
  }

  function cancelAITurn() {
    if (state.aiTimer) {
      clearTimeout(state.aiTimer);
      state.aiTimer = null;
    }
    el.thinkingBadge.hidden = true;
  }

  function isViewingLive() {
    return state.viewPly === null || state.viewPly === state.engine.history.length;
  }

  function getDisplayedEngine() {
    if (isViewingLive()) return state.engine;
    if (state.viewPly === 0) {
      return new ChessEngine(state.engine.initialFen);
    }
    const record = state.engine.history[state.viewPly - 1];
    return new ChessEngine(record.fenAfter);
  }

  function getDisplayedLastMove() {
    if (state.engine.history.length === 0) return null;
    const idx = isViewingLive() ? state.engine.history.length - 1 : state.viewPly - 1;
    if (idx < 0) return null;
    return state.engine.history[idx].move;
  }

  function isHumanTurn() {
    if (!isViewingLive()) return false;
    if (state.engine.getGameStatus().isOver) return false;
    if (state.mode === 'local') return true;
    return state.engine.turn === state.humanColor;
  }

  function selectSquare(sq) {
    state.selectedSq = sq;
    state.legalTargets = sq !== null ? state.engine.getLegalMovesFrom(sq) : [];
  }

  function clearSelection() {
    state.selectedSq = null;
    state.legalTargets = [];
  }

  function commitMove(moveInput) {
    const record = state.engine.makeMove(moveInput);
    if (!record) return false;

    clearSelection();
    state.hintMove = null;
    state.viewPly = null;
    state.gameOverDismissed = false;

    // Add clock increment to the side that just moved
    if (state.timeControl.baseMs > 0 && state.engine.history.length > 1) {
      const movedColor = record.piece[0];
      state.clocks[movedColor] += state.timeControl.incMs;
    }

    const status = state.engine.getGameStatus();

    // Play appropriate sound
    if (status.isOver) {
      stopClock();
      sound.playGameEnd(status.winner !== null);
    } else if (status.inCheck) {
      sound.playCheck();
    } else if (record.move.flags === 'k' || record.move.flags === 'q') {
      sound.playCastle();
    } else if (record.captured) {
      sound.playCapture();
    } else {
      sound.playMove();
    }

    if (!status.isOver) {
      startClockIfNeeded();
    }

    renderAll();
    maybeTriggerAI();
    return true;
  }

  function tryAttemptMove(fromSq, toSq) {
    const matching = state.legalTargets.filter((m) => m.from === fromSq && m.to === toSq);
    if (matching.length === 0) return false;

    // Promotion choice if multiple promotion moves exist for this from->to
    if (matching.some((m) => m.promotion)) {
      state.pendingPromotion = { from: fromSq, to: toSq };
      renderPromotionModal();
      return true;
    }

    return commitMove({ from: fromSq, to: toSq });
  }

  function maybeTriggerAI() {
    cancelAITurn();
    if (state.mode !== 'ai') return;
    const status = state.engine.getGameStatus();
    if (status.isOver) return;
    if (state.engine.turn === state.humanColor) return;

    el.thinkingBadge.hidden = false;
    state.aiTimer = setTimeout(() => {
      state.aiTimer = null;
      const result = chooseBestMove(state.engine, state.difficulty);
      el.thinkingBadge.hidden = true;
      if (result && result.move) {
        commitMove(result.move);
      }
    }, 180);
  }

  function startNewGame({ mode, side, difficulty, timeControlStr, fen = STARTING_FEN }) {
    cancelAITurn();
    stopClock();

    let resolvedSide = side;
    if (side === 'random') {
      resolvedSide = Math.random() < 0.5 ? 'w' : 'b';
    }

    state.engine.loadFEN(fen);
    state.mode = mode;
    state.humanColor = resolvedSide;
    state.difficulty = difficulty;
    state.flipped = mode === 'ai' ? resolvedSide === 'b' : false;
    state.timeControl = parseTimeControl(timeControlStr);
    state.clocks = {
      w: state.timeControl.baseMs,
      b: state.timeControl.baseMs
    };
    state.viewPly = null;
    state.hintMove = null;
    state.pendingPromotion = null;
    state.gameOverDismissed = false;
    clearSelection();

    el.promotionOverlay.hidden = true;
    renderAll();
    maybeTriggerAI();
  }

  // Rendering
  function renderAll() {
    renderHeader();
    renderBoard();
    renderPlayerBars();
    renderClocks();
    renderStatus();
    renderMoves();
    renderEvalBar();
    renderGameOverOverlay();
    renderControls();
    el.fenDisplay.textContent = getDisplayedEngine().toFEN();
  }

  function renderHeader() {
    if (state.mode === 'ai') {
      const diffName = (DIFFICULTIES[state.difficulty] || DIFFICULTIES.medium).name;
      el.modeSubtitle.textContent = `vs AI · ${diffName}`;
    } else {
      el.modeSubtitle.textContent = 'Pass & Play · 2 Players';
    }
  }

  function renderBoard() {
    const displayEngine = getDisplayedEngine();
    const status = displayEngine.getGameStatus();
    const lastMove = getDisplayedLastMove();
    const live = isViewingLive();

    // Map legal target squares for quick lookup
    const targetMap = new Map();
    if (live && state.selectedSq !== null) {
      for (const m of state.legalTargets) {
        targetMap.set(m.to, m);
      }
    }

    const fragment = document.createDocumentFragment();
    const checkedKingSq = status.inCheck ? displayEngine.kingSquares[displayEngine.turn] : -1;

    for (let displayRow = 0; displayRow < 8; displayRow++) {
      for (let displayCol = 0; displayCol < 8; displayCol++) {
        const row = state.flipped ? 7 - displayRow : displayRow;
        const col = state.flipped ? 7 - displayCol : displayCol;
        const sq = row * 8 + col;
        const isLight = (row + col) % 2 === 0;

        const sqEl = document.createElement('div');
        sqEl.className = `square ${isLight ? 'light' : 'dark'}`;
        sqEl.dataset.sq = String(sq);
        sqEl.setAttribute('role', 'gridcell');

        if (lastMove && (lastMove.from === sq || lastMove.to === sq)) {
          sqEl.classList.add('last-move');
        }
        if (live && state.selectedSq === sq) {
          sqEl.classList.add('selected');
        }
        if (live && state.hintMove && (state.hintMove.from === sq || state.hintMove.to === sq)) {
          sqEl.classList.add('hint-square');
        }
        if (sq === checkedKingSq) {
          sqEl.classList.add('in-check');
        }

        // Edge coordinates
        if (displayCol === 0) {
          const rankEl = document.createElement('span');
          rankEl.className = 'coord-rank';
          rankEl.textContent = String(8 - row);
          sqEl.appendChild(rankEl);
        }
        if (displayRow === 7) {
          const fileEl = document.createElement('span');
          fileEl.className = 'coord-file';
          fileEl.textContent = 'abcdefgh'[col];
          sqEl.appendChild(fileEl);
        }

        const pieceCode = displayEngine.board[sq];
        if (pieceCode) {
          const pieceEl = document.createElement('div');
          pieceEl.className = 'piece';
          pieceEl.innerHTML = getPieceSVG(pieceCode);
          sqEl.setAttribute('aria-label', `${squareToAlgebraic(sq)} ${getPieceLabel(pieceCode)}`);
          sqEl.appendChild(pieceEl);
        } else {
          sqEl.setAttribute('aria-label', squareToAlgebraic(sq));
        }

        // Legal move dot or capture ring
        const legalMove = targetMap.get(sq);
        if (legalMove) {
          const indicator = document.createElement('span');
          const isCapture =
            pieceCode !== null ||
            legalMove.flags === 'ep';
          indicator.className = isCapture ? 'capture-ring' : 'move-dot';
          sqEl.appendChild(indicator);
        }

        fragment.appendChild(sqEl);
      }
    }

    el.chessboard.innerHTML = '';
    el.chessboard.appendChild(fragment);
  }

  function renderCapturedList(container, pieceCodes, advantageForSide) {
    container.innerHTML = '';
    for (const code of pieceCodes) {
      const span = document.createElement('span');
      span.className = 'captured-piece';
      span.innerHTML = getPieceSVG(code);
      container.appendChild(span);
    }
    if (advantageForSide > 0) {
      const adv = document.createElement('span');
      adv.className = 'material-adv';
      adv.textContent = `+${advantageForSide}`;
      container.appendChild(adv);
    }
  }

  function renderPlayerBars() {
    const displayEngine = getDisplayedEngine();
    const topColor = state.flipped ? 'w' : 'b';
    const bottomColor = state.flipped ? 'b' : 'w';
    const status = displayEngine.getGameStatus();

    const getName = (color) => {
      if (state.mode === 'ai') {
        if (color === state.humanColor) {
          return `You (${color === 'w' ? 'White' : 'Black'})`;
        }
        const diffName = (DIFFICULTIES[state.difficulty] || DIFFICULTIES.medium).name;
        return `AI · ${diffName} (${color === 'w' ? 'White' : 'Black'})`;
      }
      return color === 'w' ? 'White' : 'Black';
    };

    el.topAvatar.textContent = topColor === 'w' ? '♔' : '♚';
    el.bottomAvatar.textContent = bottomColor === 'w' ? '♔' : '♚';
    el.topPlayerName.textContent = getName(topColor);
    el.bottomPlayerName.textContent = getName(bottomColor);

    el.topPlayerBar.classList.toggle('active', !status.isOver && displayEngine.turn === topColor);
    el.bottomPlayerBar.classList.toggle('active', !status.isOver && displayEngine.turn === bottomColor);

    const material = displayEngine.getCapturedMaterial();
    const topCapturedPieces = topColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
    const bottomCapturedPieces = bottomColor === 'w' ? material.capturedByWhite : material.capturedByBlack;
    const topAdv = topColor === 'w' ? material.advantage : -material.advantage;
    const bottomAdv = bottomColor === 'w' ? material.advantage : -material.advantage;

    renderCapturedList(el.topCaptured, topCapturedPieces, topAdv);
    renderCapturedList(el.bottomCaptured, bottomCapturedPieces, bottomAdv);
  }

  function renderClocks() {
    const timed = state.timeControl.baseMs > 0;
    el.topClock.hidden = !timed;
    el.bottomClock.hidden = !timed;
    if (!timed) return;

    const topColor = state.flipped ? 'w' : 'b';
    const bottomColor = state.flipped ? 'b' : 'w';

    el.topClock.textContent = formatClock(state.clocks[topColor]);
    el.bottomClock.textContent = formatClock(state.clocks[bottomColor]);
    el.topClock.classList.toggle('low-time', state.clocks[topColor] > 0 && state.clocks[topColor] < 20000);
    el.bottomClock.classList.toggle('low-time', state.clocks[bottomColor] > 0 && state.clocks[bottomColor] < 20000);
  }

  function renderStatus() {
    if (!isViewingLive()) {
      el.statusIndicator.className = 'status-indicator';
      el.statusText.textContent = `Reviewing move ${state.viewPly} of ${state.engine.history.length}`;
      return;
    }

    const status = state.engine.getGameStatus();
    el.statusIndicator.className = 'status-indicator';

    if (status.isOver) {
      el.statusText.textContent = status.reason;
      if (status.winner === 'b') el.statusIndicator.classList.add('black');
      return;
    }

    if (state.engine.turn === 'b') {
      el.statusIndicator.classList.add('black');
    }
    if (status.inCheck) {
      el.statusIndicator.classList.add('check');
      el.statusText.textContent = `${state.engine.turn === 'w' ? 'White' : 'Black'} is in check!`;
    } else {
      el.statusText.textContent = `${state.engine.turn === 'w' ? 'White' : 'Black'} to move`;
    }
  }

  function renderMoves() {
    const history = state.engine.history;
    if (history.length === 0) {
      el.movesEmpty.hidden = false;
      el.movesTable.hidden = true;
      el.movesBody.innerHTML = '';
    } else {
      el.movesEmpty.hidden = true;
      el.movesTable.hidden = false;

      const activePly = isViewingLive() ? history.length : state.viewPly;
      const rowsFrag = document.createDocumentFragment();

      for (let i = 0; i < history.length; i += 2) {
        const moveNum = Math.floor(i / 2) + 1;
        const tr = document.createElement('tr');

        const tdNum = document.createElement('td');
        tdNum.className = 'move-num';
        tdNum.textContent = `${moveNum}.`;
        tr.appendChild(tdNum);

        // White move
        const tdW = document.createElement('td');
        const btnW = document.createElement('button');
        btnW.type = 'button';
        btnW.className = `move-cell-btn${activePly === i + 1 ? ' active' : ''}`;
        btnW.textContent = history[i].san;
        btnW.dataset.ply = String(i + 1);
        tdW.appendChild(btnW);
        tr.appendChild(tdW);

        // Black move
        const tdB = document.createElement('td');
        if (history[i + 1]) {
          const btnB = document.createElement('button');
          btnB.type = 'button';
          btnB.className = `move-cell-btn${activePly === i + 2 ? ' active' : ''}`;
          btnB.textContent = history[i + 1].san;
          btnB.dataset.ply = String(i + 2);
          tdB.appendChild(btnB);
        }
        tr.appendChild(tdB);

        rowsFrag.appendChild(tr);
      }

      el.movesBody.innerHTML = '';
      el.movesBody.appendChild(rowsFrag);

      // Scroll active move into view
      const activeBtn = el.movesBody.querySelector('.move-cell-btn.active');
      if (activeBtn) {
        activeBtn.scrollIntoView({ block: 'nearest' });
      }
    }

    const currentPly = isViewingLive() ? history.length : state.viewPly;
    el.btnNavStart.disabled = currentPly === 0;
    el.btnNavPrev.disabled = currentPly === 0;
    el.btnNavNext.disabled = currentPly === history.length;
    el.btnNavLive.disabled = currentPly === history.length;
  }

  function renderEvalBar() {
    const displayEngine = getDisplayedEngine();
    const status = displayEngine.getGameStatus();

    let whitePct = 50;
    let label = '0.0';
    let blackAdv = false;

    if (status.status === 'checkmate') {
      if (status.winner === 'w') {
        whitePct = 100;
        label = 'M';
      } else {
        whitePct = 0;
        label = 'M';
        blackAdv = true;
      }
    } else if (status.isOver) {
      whitePct = 50;
      label = '0.0';
    } else {
      const raw = evaluatePosition(displayEngine);
      const whiteCp = displayEngine.turn === 'w' ? raw : -raw;
      // Smooth sigmoid mapping from centipawns to bar %
      const norm = 2 / (1 + Math.exp(-0.004 * whiteCp)) - 1;
      whitePct = Math.max(5, Math.min(95, 50 + norm * 45));
      const pawns = Math.abs(whiteCp) / 100;
      label = pawns >= 10 ? pawns.toFixed(0) : pawns.toFixed(1);
      blackAdv = whiteCp < -20;
    }

    el.evalFillBlack.style.height = `${100 - whitePct}%`;
    el.evalScore.textContent = label;
    el.evalScore.classList.toggle('black-advantage', blackAdv);
  }

  function renderPromotionModal() {
    if (!state.pendingPromotion) {
      el.promotionOverlay.hidden = true;
      return;
    }
    const color = state.engine.turn;
    const types = ['q', 'r', 'b', 'n'];
    el.promotionChoices.innerHTML = '';

    for (const t of types) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = getPieceSVG(color + t);
      btn.title = t.toUpperCase();
      btn.addEventListener('click', () => {
        const { from, to } = state.pendingPromotion;
        state.pendingPromotion = null;
        el.promotionOverlay.hidden = true;
        commitMove({ from, to, promotion: t });
      });
      el.promotionChoices.appendChild(btn);
    }

    el.promotionOverlay.hidden = false;
  }

  function renderGameOverOverlay() {
    const status = state.engine.getGameStatus();
    if (!status.isOver || state.gameOverDismissed || !isViewingLive()) {
      el.gameOverOverlay.hidden = true;
      return;
    }

    const badgeMap = {
      checkmate: 'Checkmate',
      stalemate: 'Stalemate',
      draw_repetition: 'Threefold Repetition',
      draw_fifty_move: '50-Move Rule',
      draw_insufficient: 'Insufficient Material',
      resigned: 'Resignation',
      timeout: 'Flag Fall'
    };

    el.gameOverBadge.textContent = badgeMap[status.status] || 'Game Over';
    if (status.winner === 'w') {
      el.gameOverTitle.textContent = 'White Wins';
    } else if (status.winner === 'b') {
      el.gameOverTitle.textContent = 'Black Wins';
    } else {
      el.gameOverTitle.textContent = 'Draw';
    }
    el.gameOverReason.textContent = status.reason;
    el.gameOverOverlay.hidden = false;
  }

  function renderControls() {
    const status = state.engine.getGameStatus();
    const hasHistory = state.engine.history.length > 0;
    el.btnUndo.disabled = !hasHistory || state.pendingPromotion !== null;
    el.btnHint.disabled = status.isOver || !isHumanTurn();
    el.btnResign.disabled = status.isOver;
  }

  // Board Pointer Interaction (Click + Drag & Drop)
  function getSquareElementFromPoint(clientX, clientY) {
    const target = document.elementFromPoint(clientX, clientY);
    return target ? target.closest('.square') : null;
  }

  function clearDragVisuals() {
    el.dragGhost.hidden = true;
    el.dragGhost.innerHTML = '';
    const src = el.chessboard.querySelector('.square.dragging-source');
    if (src) src.classList.remove('dragging-source');
    const over = el.chessboard.querySelector('.square.drag-over');
    if (over) over.classList.remove('drag-over');
  }

  el.chessboard.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!isHumanTurn() || state.pendingPromotion) return;

    const sqEl = e.target.closest('.square');
    if (!sqEl) return;
    const sq = Number(sqEl.dataset.sq);
    const pieceCode = state.engine.board[sq];

    // If a piece is already selected and user clicks a legal destination square, move immediately
    if (state.selectedSq !== null && state.selectedSq !== sq) {
      const canMoveThere = state.legalTargets.some((m) => m.to === sq);
      if (canMoveThere) {
        tryAttemptMove(state.selectedSq, sq);
        return;
      }
    }

    // Otherwise, if clicking own piece, select it and begin potential drag
    if (pieceCode && pieceCode[0] === state.engine.turn) {
      const wasSameSelected = state.selectedSq === sq;
      selectSquare(sq);
      renderBoard();

      const freshSqEl = el.chessboard.querySelector(`.square[data-sq="${sq}"]`);
      const rect = freshSqEl ? freshSqEl.getBoundingClientRect() : sqEl.getBoundingClientRect();

      state.drag = {
        fromSq: sq,
        pieceCode,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        wasSameSelected,
        size: rect.width
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp, { once: true });
      window.addEventListener('pointercancel', onPointerUp, { once: true });
    } else {
      clearSelection();
      renderBoard();
    }
  });

  function onPointerMove(e) {
    if (!state.drag) return;
    const dx = e.clientX - state.drag.startX;
    const dy = e.clientY - state.drag.startY;

    if (!state.drag.active && Math.hypot(dx, dy) > 5) {
      state.drag.active = true;
      const srcEl = el.chessboard.querySelector(`.square[data-sq="${state.drag.fromSq}"]`);
      if (srcEl) srcEl.classList.add('dragging-source');

      el.dragGhost.style.width = `${state.drag.size * 0.9}px`;
      el.dragGhost.style.height = `${state.drag.size * 0.9}px`;
      el.dragGhost.innerHTML = getPieceSVG(state.drag.pieceCode);
      el.dragGhost.hidden = false;
    }

    if (state.drag.active) {
      el.dragGhost.style.left = `${e.clientX}px`;
      el.dragGhost.style.top = `${e.clientY}px`;

      const prevOver = el.chessboard.querySelector('.square.drag-over');
      if (prevOver) prevOver.classList.remove('drag-over');

      const overEl = getSquareElementFromPoint(e.clientX, e.clientY);
      if (overEl) {
        const targetSq = Number(overEl.dataset.sq);
        if (state.legalTargets.some((m) => m.to === targetSq)) {
          overEl.classList.add('drag-over');
        }
      }
    }
  }

  function onPointerUp(e) {
    window.removeEventListener('pointermove', onPointerMove);
    if (!state.drag) return;

    const drag = state.drag;
    state.drag = null;
    clearDragVisuals();

    if (drag.active) {
      const dropEl = getSquareElementFromPoint(e.clientX, e.clientY);
      if (dropEl) {
        const toSq = Number(dropEl.dataset.sq);
        if (toSq !== drag.fromSq && tryAttemptMove(drag.fromSq, toSq)) {
          return;
        }
      }
      renderBoard();
    } else if (drag.wasSameSelected) {
      // Clicked already-selected piece without dragging: toggle off
      clearSelection();
      renderBoard();
    }
  }

  // History Navigation
  function goToPly(ply) {
    const maxPly = state.engine.history.length;
    const clamped = Math.max(0, Math.min(maxPly, ply));
    state.viewPly = clamped === maxPly ? null : clamped;
    clearSelection();
    renderAll();
  }

  el.movesBody.addEventListener('click', (e) => {
    const btn = e.target.closest('.move-cell-btn');
    if (!btn) return;
    goToPly(Number(btn.dataset.ply));
  });

  el.btnNavStart.addEventListener('click', () => goToPly(0));
  el.btnNavPrev.addEventListener('click', () => {
    const cur = isViewingLive() ? state.engine.history.length : state.viewPly;
    goToPly(cur - 1);
  });
  el.btnNavNext.addEventListener('click', () => {
    const cur = isViewingLive() ? state.engine.history.length : state.viewPly;
    goToPly(cur + 1);
  });
  el.btnNavLive.addEventListener('click', () => goToPly(state.engine.history.length));

  // Action Controls
  el.btnUndo.addEventListener('click', () => {
    if (state.engine.history.length === 0) return;
    cancelAITurn();
    stopClock();
    state.pendingPromotion = null;
    el.promotionOverlay.hidden = true;
    state.viewPly = null;
    state.hintMove = null;
    state.gameOverDismissed = false;
    clearSelection();

    if (state.mode === 'ai') {
      // Undo back to human's previous turn when possible
      if (state.engine.turn === state.humanColor && state.engine.history.length >= 2) {
        state.engine.undo();
        state.engine.undo();
      } else {
        state.engine.undo();
      }
    } else {
      state.engine.undo();
    }

    renderAll();
    if (!state.engine.getGameStatus().isOver) {
      startClockIfNeeded();
      maybeTriggerAI();
    }
  });

  el.btnHint.addEventListener('click', () => {
    if (!isHumanTurn()) return;
    const res = chooseBestMove(state.engine, 'hard', { timeLimitMs: 450 });
    if (res && res.move) {
      state.hintMove = res.move;
      selectSquare(res.move.from);
      renderBoard();
      showToast(`Suggested: ${squareToAlgebraic(res.move.from)} → ${squareToAlgebraic(res.move.to)}`);
    }
  });

  el.btnResign.addEventListener('click', () => {
    const status = state.engine.getGameStatus();
    if (status.isOver) return;
    cancelAITurn();
    stopClock();
    const loser = state.mode === 'ai' ? state.humanColor : state.engine.turn;
    const winner = oppositeColor(loser);
    state.engine.setManualOutcome(
      'resigned',
      winner,
      `${loser === 'w' ? 'White' : 'Black'} resigned`
    );
    state.gameOverDismissed = false;
    sound.playGameEnd(false);
    renderAll();
  });

  el.btnCopyFen.addEventListener('click', () => {
    const fen = getDisplayedEngine().toFEN();
    navigator.clipboard?.writeText(fen).then(
      () => showToast('FEN copied to clipboard'),
      () => showToast('Copy failed')
    );
  });

  el.btnCopyPgn.addEventListener('click', () => {
    const history = state.engine.history;
    if (history.length === 0) {
      showToast('No moves to copy yet');
      return;
    }
    const tokens = [];
    for (let i = 0; i < history.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const wSan = history[i].san;
      const bSan = history[i + 1] ? ` ${history[i + 1].san}` : '';
      tokens.push(`${moveNum}. ${wSan}${bSan}`);
    }
    const pgn = tokens.join(' ');
    navigator.clipboard?.writeText(pgn).then(
      () => showToast('PGN copied to clipboard'),
      () => showToast('Copy failed')
    );
  });

  // Topbar & Overlays
  el.themeSelect.addEventListener('change', (e) => {
    document.body.dataset.theme = e.target.value;
  });

  el.btnSound.addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    el.soundIcon.textContent = sound.enabled ? '🔊' : '🔇';
    showToast(sound.enabled ? 'Sound enabled' : 'Sound muted');
  });

  el.btnFlip.addEventListener('click', () => {
    state.flipped = !state.flipped;
    renderBoard();
    renderPlayerBars();
    renderClocks();
  });

  el.btnRematch.addEventListener('click', () => {
    const tc =
      state.timeControl.baseMs > 0
        ? `${state.timeControl.baseMs / 1000}+${state.timeControl.incMs / 1000}`
        : 'untimed';
    startNewGame({
      mode: state.mode,
      side: state.mode === 'ai' ? oppositeColor(state.humanColor) : 'w',
      difficulty: state.difficulty,
      timeControlStr: tc
    });
  });

  el.btnReviewBoard.addEventListener('click', () => {
    state.gameOverDismissed = true;
    renderGameOverOverlay();
  });

  // New Game Modal
  function setupSegmented(container, onChange) {
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      container.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (onChange) onChange(btn.dataset.value);
    });
  }

  function getSegmentValue(container) {
    const active = container.querySelector('.seg-btn.active');
    return active ? active.dataset.value : null;
  }

  setupSegmented(el.modeSegment, (val) => {
    el.aiOptionsGroup.style.display = val === 'ai' ? '' : 'none';
  });
  setupSegmented(el.sideSegment);
  setupSegmented(el.difficultySegment);

  el.btnNewGame.addEventListener('click', () => {
    el.newGameModal.hidden = false;
  });
  el.btnCloseNewGame.addEventListener('click', () => {
    el.newGameModal.hidden = true;
  });
  el.btnCancelNewGame.addEventListener('click', () => {
    el.newGameModal.hidden = true;
  });

  el.newGameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    el.newGameModal.hidden = true;
    startNewGame({
      mode: getSegmentValue(el.modeSegment) || 'ai',
      side: getSegmentValue(el.sideSegment) || 'w',
      difficulty: getSegmentValue(el.difficultySegment) || 'medium',
      timeControlStr: el.timeControlSelect.value
    });
  });

  // FEN Modal
  el.btnFenModal.addEventListener('click', () => {
    el.fenInput.value = state.engine.toFEN();
    el.fenError.hidden = true;
    el.fenModal.hidden = false;
  });
  el.btnCloseFenModal.addEventListener('click', () => {
    el.fenModal.hidden = true;
  });
  el.btnCancelFen.addEventListener('click', () => {
    el.fenModal.hidden = true;
  });
  el.fenModal.addEventListener('click', (e) => {
    const chip = e.target.closest('.btn-chip');
    if (chip && chip.dataset.fen) {
      el.fenInput.value = chip.dataset.fen;
      el.fenError.hidden = true;
    }
  });
  el.fenForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const candidateFen = el.fenInput.value.trim();
    try {
      const testEngine = new ChessEngine(candidateFen);
      const activeTurn = testEngine.turn;
      el.fenModal.hidden = true;
      startNewGame({
        mode: state.mode,
        side: state.mode === 'ai' ? activeTurn : 'w',
        difficulty: state.difficulty,
        timeControlStr:
          state.timeControl.baseMs > 0
            ? `${state.timeControl.baseMs / 1000}+${state.timeControl.incMs / 1000}`
            : 'untimed',
        fen: candidateFen
      });
      showToast('Position loaded');
    } catch (err) {
      el.fenError.textContent = err.message || 'Invalid FEN string';
      el.fenError.hidden = false;
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
      return;
    }
    if (e.key === 'ArrowLeft') {
      el.btnNavPrev.click();
    } else if (e.key === 'ArrowRight') {
      el.btnNavNext.click();
    } else if (e.key === 'f' || e.key === 'F') {
      el.btnFlip.click();
    } else if (e.key === 'u' || e.key === 'U') {
      el.btnUndo.click();
    } else if (e.key === 'Escape') {
      el.newGameModal.hidden = true;
      el.fenModal.hidden = true;
      clearSelection();
      renderBoard();
    }
  });

  // Initial render
  renderAll();
})();
