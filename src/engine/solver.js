/**
 * Bot vs. Bot Minimum-Points Solver.
 * Iterates upward from budget = 1 generating sensible army compositions and tactical
 * formations within White's deployment zone, simulating Bot vs. Bot matches under a
 * capped simulation budget to find the minimum points to win or stalemate/draw.
 */

import {
  WHITE,
  BLACK,
  EMPTY,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  POINT_COSTS,
  PIECE_NAMES,
  makePiece,
  pieceColor,
  pieceType,
} from './constants.js';
import {
  cloneState,
  refreshStateMetadata,
  squareToAlgebraic,
  countPieces,
  listArmyPieces,
} from './board.js';
import {
  applyMove,
  getGameOutcome,
  isSquareAttacked,
  isStandardKingMode,
  isKingInCheck,
  formatMoveSAN,
} from './rules.js';
import { SearchEngine } from './search.js';

const BUYABLE_DESC = [
  { type: QUEEN, cost: POINT_COSTS[QUEEN] },
  { type: ROOK, cost: POINT_COSTS[ROOK] },
  { type: BISHOP, cost: POINT_COSTS[BISHOP] },
  { type: KNIGHT, cost: POINT_COSTS[KNIGHT] },
  { type: PAWN, cost: POINT_COSTS[PAWN] },
];

/**
 * Formats a composition object `{ [type]: count }` into a compact label e.g. "1Q + 1R + 2P".
 */
export function formatComposition(comp, includeKing = true) {
  const parts = [];
  if (includeKing || comp[KING] > 0) parts.push('K(0)');
  const order = [
    [QUEEN, 'Q'],
    [ROOK, 'R'],
    [BISHOP, 'B'],
    [KNIGHT, 'N'],
    [PAWN, 'P'],
  ];
  for (const [t, sym] of order) {
    if (comp[t] > 0) parts.push(`${comp[t]}${sym}`);
  }
  return parts.join(' + ') || 'King Only';
}

/**
 * Counts White pieces currently placed on `state` into a composition map + square list.
 */
export function extractPinnedWhitePieces(state) {
  const pieces = [];
  const comp = {};
  let cost = 0;
  let hasKing = false;
  for (let sq = 0; sq < state.squares.length; sq++) {
    const p = state.squares[sq];
    if (pieceColor(p) !== WHITE) continue;
    const t = pieceType(p);
    pieces.push({ sq, type: t });
    comp[t] = (comp[t] || 0) + 1;
    cost += POINT_COSTS[t] || 0;
    if (t === KING) hasKing = true;
  }
  return { pieces, comp, cost, hasKing };
}

/**
 * Returns the bottom 2 rows (White's deployment zone) square indices on any N x M board.
 */
export function getDeploymentRows(rows) {
  const startRow = Math.max(0, rows - 2);
  const res = [];
  for (let r = startRow; r < rows; r++) res.push(r);
  return res;
}

/**
 * Generates diverse, tactically sensible army compositions summing exactly to `budget`.
 * Supports restricting the buyable piece pool via `allowedPieces`.
 */
export function generateCompositionsForBudget(budget, maxPieces, target = 'win', allowedPieces = null) {
  const pool = allowedPieces && allowedPieces.length > 0
    ? BUYABLE_DESC.filter((item) => allowedPieces.includes(item.type))
    : BUYABLE_DESC;

  if (pool.length === 0) return [];
  const all = [];

  function recurse(idx, remaining, current, count) {
    if (remaining === 0) {
      all.push({ ...current });
      return;
    }
    if (idx >= pool.length || count >= maxPieces) return;

    const { type, cost } = pool[idx];
    const maxTake = Math.min(Math.floor(remaining / cost), maxPieces - count);

    // Cap pawn swarms for larger budgets unless needed, keeping search focused
    const sensibleCap =
      type === PAWN ? Math.min(maxTake, budget >= 9 ? 6 : 7) : Math.min(maxTake, 4);

    for (let take = sensibleCap; take >= 0; take--) {
      if (take > 0) current[type] = take;
      else delete current[type];
      recurse(idx + 1, remaining - take * cost, current, count + take);
    }
    delete current[type];
  }

  recurse(0, budget, {}, 0);

  // Score each composition by tactical diversity and objective fit
  const scored = all.map((comp) => {
    const q = comp[QUEEN] || 0;
    const r = comp[ROOK] || 0;
    const b = comp[BISHOP] || 0;
    const n = comp[KNIGHT] || 0;
    const p = comp[PAWN] || 0;
    const total = q + r + b + n + p;
    const heavy = q + r;
    const minors = b + n;

    let priority = 0;
    if (target === 'win') {
      // Attacking synergy: Queens/Rooks + Knight/Bishop + few pawns for shield/promotion
      priority += q * 24 + r * 14 + n * 10 + b * 9 + Math.min(p, 3) * 4;
      if (heavy >= 1 && (minors >= 1 || p >= 1)) priority += 12;
      if (q >= 1 && n >= 1) priority += 8;
      if (r >= 2) priority += 10;
      if (p === total && budget >= 4) priority -= 20; // Pure pawn wall rarely fastest to win
    } else {
      // Stalemate / Draw target: value fortress pawns, fast checking pieces (Q/N), and rooks
      priority += Math.min(p, 4) * 10 + n * 12 + r * 13 + q * 16 + b * 9;
      if (p >= 1 && (r >= 1 || n >= 1 || b >= 1)) priority += 10;
      if (total <= 3) priority += 8; // Lean stalemate traps & perpetual checks
    }

    return { comp, priority };
  });

  scored.sort((a, b) => b.priority - a.priority);

  // Keep top diverse candidates per budget (up to 6 compositions)
  const limit = budget <= 4 ? 6 : budget <= 10 ? 5 : 4;
  return scored.slice(0, limit).map((s) => s.comp);
}

/**
 * Strips all White pieces from `baseState`, preserving Black's enemy army & board geometry.
 */
export function extractEnemyTemplate(baseState) {
  const tpl = cloneState(baseState);
  for (let i = 0; i < tpl.squares.length; i++) {
    if (pieceColor(tpl.squares[i]) === WHITE) {
      tpl.squares[i] = EMPTY;
    }
  }
  tpl.turn = WHITE;
  tpl.ply = 0;
  tpl.halfMoveClock = 0;
  tpl.enPassantSq = -1;
  tpl.castling = 0;
  refreshStateMetadata(tpl, { resetInitialKings: true, resetCounts: true });
  return tpl;
}

/**
 * Places a composition into White's bottom 2 deployment rows using a named formation style.
 * Optionally preserves `pinnedWhitePieces` at their exact user-chosen squares.
 * Ensures the White King (if included) is never placed on a square attacked by Black.
 */
export function buildFormationState(
  enemyTemplate,
  comp,
  style,
  includeKing = true,
  pinnedWhitePieces = []
) {
  const state = cloneState(enemyTemplate);
  const { rows, cols, squares } = state;
  const backRow = rows - 1;
  const frontRow = Math.max(0, rows - 2);

  const used = new Set();
  const tryPlace = (r, c, type) => {
    const sq = r * cols + c;
    if (used.has(sq) || squares[sq] !== EMPTY) return false;
    squares[sq] = makePiece(WHITE, type);
    used.add(sq);
    return true;
  };

  // 0. Lock any user-pinned White pieces onto their exact squares first
  let kingPlacedSq = -1;
  for (const pin of pinnedWhitePieces) {
    if (pin.sq < 0 || pin.sq >= squares.length) continue;
    if (squares[pin.sq] !== EMPTY) continue;
    squares[pin.sq] = makePiece(WHITE, pin.type);
    used.add(pin.sq);
    if (pin.type === KING) kingPlacedSq = pin.sq;
  }

  // Available empty deployment squares (after pinning user pieces)
  const backCols = [];
  const frontCols = [];
  for (let c = 0; c < cols; c++) {
    if (squares[backRow * cols + c] === EMPTY) backCols.push(c);
    if (frontRow !== backRow && squares[frontRow * cols + c] === EMPTY) frontCols.push(c);
  }

  // Locate enemy King column (if any) to aim attacks or hide away from it
  let enemyKingCol = Math.floor(cols / 2);
  for (let sq = 0; sq < squares.length; sq++) {
    if (squares[sq] === makePiece(BLACK, KING)) {
      enemyKingCol = sq % cols;
      break;
    }
  }

  // 1. Place White King safely if enabled and not already pinned by user
  if (includeKing && kingPlacedSq === -1) {
    const candidateKingSquares = [];
    const center = (cols - 1) / 2;

    for (const c of backCols) {
      candidateKingSquares.push({ r: backRow, c, sq: backRow * cols + c });
    }
    for (const c of frontCols) {
      candidateKingSquares.push({ r: frontRow, c, sq: frontRow * cols + c });
    }

    // Rank king squares by safety (not attacked!) and formation style
    const safeKingSquares = candidateKingSquares.filter(
      (s) => !isSquareAttacked(state, s.sq, BLACK)
    );
    const pool = safeKingSquares.length > 0 ? safeKingSquares : candidateKingSquares;

    pool.sort((a, b) => {
      if (style === 'corner-fortress') {
        // Prefer deepest corner on back rank farthest from enemy King
        const backDiff = (b.r === backRow ? 1 : 0) - (a.r === backRow ? 1 : 0);
        if (backDiff !== 0) return backDiff;
        const cornerA = Math.min(a.c, cols - 1 - a.c);
        const cornerB = Math.min(b.c, cols - 1 - b.c);
        if (cornerA !== cornerB) return cornerA - cornerB;
        return Math.abs(b.c - enemyKingCol) - Math.abs(a.c - enemyKingCol);
      }
      if (style === 'spearhead') {
        // Tuck King on flank on back row so center is free for heavy pieces
        const backDiff = (b.r === backRow ? 1 : 0) - (a.r === backRow ? 1 : 0);
        if (backDiff !== 0) return backDiff;
        return Math.abs(b.c - center) - Math.abs(a.c - center);
      }
      // 'balanced': back row, slightly sheltered near center-flank
      const backDiff = (b.r === backRow ? 1 : 0) - (a.r === backRow ? 1 : 0);
      if (backDiff !== 0) return backDiff;
      const distA = Math.abs(a.c - center);
      const distB = Math.abs(b.c - center);
      return Math.abs(distA - 1) - Math.abs(distB - 1);
    });

    if (pool.length === 0) return null;
    const chosen = pool[0];
    tryPlace(chosen.r, chosen.c, KING);
    kingPlacedSq = chosen.sq;
  }

  // Build ordered list of pieces to place
  const nonPawns = [];
  for (const t of [QUEEN, ROOK, KNIGHT, BISHOP]) {
    const cnt = comp[t] || 0;
    for (let i = 0; i < cnt; i++) nonPawns.push(t);
  }
  const pawnCount = comp[PAWN] || 0;

  // Center-first column ordering helper
  const center = (cols - 1) / 2;
  const centerOrder = (arr) =>
    [...arr].sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  const enemyAlignedOrder = (arr) =>
    [...arr].sort((a, b) => Math.abs(a - enemyKingCol) - Math.abs(b - enemyKingCol));
  const kingShieldOrder = (arr) => {
    const kc = kingPlacedSq >= 0 ? kingPlacedSq % cols : Math.floor(center);
    return [...arr].sort((a, b) => Math.abs(a - kc) - Math.abs(b - kc));
  };

  // Place pawns & pieces according to style
  if (style === 'corner-fortress') {
    // Shield King first with Pawns on front row, then place heavy pieces beside/front
    const shieldCols = kingShieldOrder(frontCols);
    let pawnsLeft = pawnCount;
    for (const c of shieldCols) {
      if (pawnsLeft <= 0) break;
      if (tryPlace(frontRow, c, PAWN)) pawnsLeft--;
    }
    for (const c of kingShieldOrder(backCols)) {
      if (pawnsLeft <= 0) break;
      if (tryPlace(backRow, c, PAWN)) pawnsLeft--;
    }

    const pieceSlots = [
      ...centerOrder(backCols).map((c) => ({ r: backRow, c })),
      ...centerOrder(frontCols).map((c) => ({ r: frontRow, c })),
    ];
    for (const t of nonPawns) {
      const slot = pieceSlots.find((s) => !used.has(s.r * cols + s.c));
      if (!slot) return null;
      tryPlace(slot.r, slot.c, t);
    }
  } else if (style === 'spearhead') {
    // Heavy attackers on front row aligned with enemy King, pawns backing/flanking
    const pieceSlots = [
      ...enemyAlignedOrder(frontCols).map((c) => ({ r: frontRow, c })),
      ...enemyAlignedOrder(backCols).map((c) => ({ r: backRow, c })),
    ];
    for (const t of nonPawns) {
      const slot = pieceSlots.find((s) => !used.has(s.r * cols + s.c));
      if (!slot) return null;
      tryPlace(slot.r, slot.c, t);
    }

    const pawnSlots = [
      ...centerOrder(frontCols).map((c) => ({ r: frontRow, c })),
      ...centerOrder(backCols).map((c) => ({ r: backRow, c })),
    ];
    for (let i = 0; i < pawnCount; i++) {
      const slot = pawnSlots.find((s) => !used.has(s.r * cols + s.c));
      if (!slot) return null;
      tryPlace(slot.r, slot.c, PAWN);
    }
  } else {
    // 'balanced': Pawns on front row center-first, pieces on back row center-first (overflow to front)
    const pawnSlots = [
      ...centerOrder(frontCols).map((c) => ({ r: frontRow, c })),
      ...centerOrder(backCols).map((c) => ({ r: backRow, c })),
    ];
    for (let i = 0; i < pawnCount; i++) {
      const slot = pawnSlots.find((s) => !used.has(s.r * cols + s.c));
      if (!slot) return null;
      tryPlace(slot.r, slot.c, PAWN);
    }

    const pieceSlots = [
      ...centerOrder(backCols).map((c) => ({ r: backRow, c })),
      ...centerOrder(frontCols).map((c) => ({ r: frontRow, c })),
    ];
    for (const t of nonPawns) {
      const slot = pieceSlots.find((s) => !used.has(s.r * cols + s.c));
      if (!slot) return null;
      tryPlace(slot.r, slot.c, t);
    }
  }

  state.turn = WHITE;
  state.ply = 0;
  state.halfMoveClock = 0;
  state.enPassantSq = -1;
  state.castling = 0;
  refreshStateMetadata(state, { resetInitialKings: true, resetCounts: true });

  // Validate: in standard king mode, White cannot start with its King in check unless unavoidable,
  // and Black's King must not already be in check on White's turn (impossible legal chess position).
  if (isStandardKingMode(state)) {
    if (isKingInCheck(state, BLACK)) return null;
    if (isKingInCheck(state, WHITE)) {
      // Allow only if White has a legal escape, better to avoid starting in check
      return null;
    }
  }

  return state;
}

/**
 * Generates deduplicated candidate starting states for a given point budget.
 * When `pinnedWhite` is provided, keeps those exact White pieces pinned on their chosen
 * squares and only purchases `budget - pinnedWhite.cost` additional units.
 */
export function generateCandidateFormations(enemyTemplate, budget, options = {}) {
  const target = options.target || 'win';
  const includeKing = options.includeKing !== false;
  const maxPerBudget = options.maxPerBudget ?? 8;
  const allowedPieces = options.allowedPieces || null;
  const allowedStyles = options.allowedStyles || null;
  const pinnedWhite = options.pinnedWhite || { pieces: [], comp: {}, cost: 0, hasKing: false };

  const extraBudget = budget - pinnedWhite.cost;
  if (extraBudget < 0) return [];

  const pinnedSquares = new Set(pinnedWhite.pieces.map((p) => p.sq));
  const deployRows = getDeploymentRows(enemyTemplate.rows);
  let emptySlots = 0;
  for (const r of deployRows) {
    for (let c = 0; c < enemyTemplate.cols; c++) {
      const sq = r * enemyTemplate.cols + c;
      if (enemyTemplate.squares[sq] === EMPTY && !pinnedSquares.has(sq)) emptySlots++;
    }
  }

  const needsKing = includeKing && !pinnedWhite.hasKing;
  const maxExtraBuyable = Math.max(0, emptySlots - (needsKing ? 1 : 0));

  const compositions =
    extraBudget === 0
      ? [{}]
      : maxExtraBuyable > 0
      ? generateCompositionsForBudget(extraBudget, maxExtraBuyable, target, allowedPieces)
      : [];

  if (compositions.length === 0) return [];

  const defaultStyles =
    target === 'draw'
      ? ['corner-fortress', 'balanced', 'spearhead']
      : ['balanced', 'spearhead', 'corner-fortress'];
  const styles =
    allowedStyles && allowedStyles.length > 0
      ? defaultStyles.filter((s) => allowedStyles.includes(s))
      : defaultStyles;
  if (styles.length === 0) return [];

  const seenHashes = new Set();
  const candidates = [];

  for (const extraComp of compositions) {
    // Merge pinned + extra counts for display label
    const totalComp = { ...pinnedWhite.comp };
    for (const [k, v] of Object.entries(extraComp)) {
      totalComp[k] = (totalComp[k] || 0) + v;
    }

    const stylesToTry = extraBudget === 0 && !needsKing ? ['custom-pinned'] : styles;

    for (const style of stylesToTry) {
      if (candidates.length >= maxPerBudget) break;
      const st = buildFormationState(
        enemyTemplate,
        extraComp,
        style === 'custom-pinned' ? 'balanced' : style,
        includeKing,
        pinnedWhite.pieces
      );
      if (!st) continue;
      const sig = `${st.hashHi}:${st.hashLo}`;
      if (seenHashes.has(sig)) continue;
      seenHashes.add(sig);
      candidates.push({
        budget,
        comp: totalComp,
        style: pinnedWhite.pieces.length > 0 ? (extraBudget === 0 ? 'your-placement' : `pinned+${style}`) : style,
        label: formatComposition(totalComp, includeKing || pinnedWhite.hasKing),
        state: st,
      });
    }
    if (candidates.length >= maxPerBudget) break;
  }

  return candidates;
}

/**
 * Runs a single Bot vs. Bot game simulation and records moves & evaluations for replay.
 */
export function simulateBotMatch(startState, options = {}) {
  const whiteDepth = options.whiteDepth ?? 2;
  const blackDepth = options.blackDepth ?? 2;
  const maxPlies = options.maxPlies ?? 70;
  const timePerMoveMs = options.timePerMoveMs ?? 120;
  const nodeLimit = options.nodeLimit ?? 18000;
  const engine = options.engine || new SearchEngine();
  const target = options.target || 'win';

  let state = cloneState(startState);
  state.maxPlies = maxPlies;

  const moves = [];
  const evaluations = [];
  let outcome = getGameOutcome(state);

  while (!outcome && state.ply < maxPlies) {
    const isWhite = state.turn === WHITE;
    const depth = isWhite ? whiteDepth : blackDepth;
    // Slight draw-seeking bias for White when searching for stalemate/draw target
    const drawScore = isWhite && target === 'draw' ? 140 : 0;

    const result = engine.search(state, {
      depth,
      timeLimitMs: timePerMoveMs,
      nodeLimit,
      drawScore,
    });

    if (!result.bestMove) {
      outcome = getGameOutcome(state);
      break;
    }

    const nextState = applyMove(state, result.bestMove);
    const san = formatMoveSAN(state, result.bestMove, nextState);
    moves.push({
      ...result.bestMove,
      san,
      turn: state.turn,
      score: result.score,
      mateIn: result.mateIn,
    });
    evaluations.push(result.score);
    state = nextState;
    outcome = getGameOutcome(state);
  }

  if (!outcome) {
    outcome = { winner: 0, reason: 'move-cap', label: `Draw — Turn Limit (${maxPlies} turns)` };
  }

  return {
    outcome,
    moves,
    evaluations,
    finalState: state,
    plies: moves.length,
  };
}

/**
 * Checks whether a simulated outcome satisfies the requested solver target.
 */
export function outcomeMatchesTarget(outcome, target, allowWinForDraw = false) {
  if (!outcome) return false;
  if (target === 'win') {
    return outcome.winner === WHITE;
  }
  if (target === 'draw') {
    if (outcome.winner === 0) return true;
    if (allowWinForDraw && outcome.winner === WHITE) return true;
    return false;
  }
  return false;
}

/**
 * Creates a step-by-step solver session where each `step()` executes one simulation.
 * Enables cooperative yielding inside a Web Worker so Cancel messages are processed immediately.
 */
export function createSolverSession(baseState, options = {}) {
  const target = options.target || 'win'; // 'win' | 'draw'
  const allowWinForDraw = Boolean(options.allowWinForDraw);
  const startBudget = Math.max(1, options.startBudget ?? 1);
  const maxBudget = Math.max(startBudget, options.maxBudget ?? 24);
  const maxSimulations = Math.max(1, options.maxSimulations ?? 60);
  const whiteDepth = options.whiteDepth ?? 2;
  const blackDepth = options.blackDepth ?? 2;
  const maxPlies = options.maxPlies ?? 70;
  const timePerMoveMs = options.timePerMoveMs ?? 110;
  const nodeLimit = options.nodeLimit ?? 16000;
  const includeKing = options.includeKing !== false;
  const allowedPieces = options.allowedPieces || null;
  const allowedStyles = options.allowedStyles || null;
  const keepPinnedWhite = Boolean(options.keepPinnedWhite);

  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const pinnedWhite = keepPinnedWhite
    ? extractPinnedWhitePieces(baseState)
    : { pieces: [], comp: {}, cost: 0, hasKing: false };
  const enemyTemplate = extractEnemyTemplate(baseState);
  const engine = new SearchEngine();

  const effectiveStartBudget = keepPinnedWhite && pinnedWhite.pieces.length > 0
    ? Math.max(pinnedWhite.cost, options.startBudget ?? pinnedWhite.cost)
    : startBudget;
  const effectiveMaxBudget = Math.max(effectiveStartBudget, maxBudget);

  const budgetRange = effectiveMaxBudget - effectiveStartBudget + 1;
  const perBudgetCap = Math.max(
    2,
    Math.min(6, Math.ceil(maxSimulations / Math.max(4, budgetRange * 0.65)))
  );

  let currentBudget = effectiveStartBudget;
  let candidates = [];
  let candIdx = 0;
  let budgetSummary = null;
  let simulationsRun = 0;
  const testedBudgets = [];
  let bestCloseAttempt = null;
  let finished = false;
  let cancelled = false;
  let finalResult = null;

  function loadBudget(b) {
    currentBudget = b;
    candidates = generateCandidateFormations(enemyTemplate, b, {
      target,
      includeKing,
      maxPerBudget: perBudgetCap,
      allowedPieces,
      allowedStyles,
      pinnedWhite,
    });
    candIdx = 0;
    budgetSummary = { budget: b, tested: 0, wins: 0, draws: 0, losses: 0 };
  }

  loadBudget(effectiveStartBudget);

  function buildUnfinishedResult() {
    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
    );
    return {
      found: false,
      cancelled,
      target,
      minPoints: null,
      composition: bestCloseAttempt ? bestCloseAttempt.composition : null,
      style: bestCloseAttempt ? bestCloseAttempt.style : null,
      placement: bestCloseAttempt ? bestCloseAttempt.placement : [],
      startState: bestCloseAttempt ? bestCloseAttempt.startState : enemyTemplate,
      moves: bestCloseAttempt ? bestCloseAttempt.moves : [],
      evaluations: bestCloseAttempt ? bestCloseAttempt.evaluations : [],
      outcome: bestCloseAttempt ? bestCloseAttempt.outcome : null,
      simulationsRun,
      elapsedMs,
      testedBudgets,
      bestCloseAttempt,
    };
  }

  function cancel() {
    cancelled = true;
    finished = true;
    if (budgetSummary && budgetSummary.tested > 0) {
      testedBudgets.push(budgetSummary);
      budgetSummary = null;
    }
    finalResult = buildUnfinishedResult();
    return finalResult;
  }

  function step() {
    if (finished) {
      return { done: true, progress: null, result: finalResult };
    }

    // Advance across budgets that produced 0 valid formations
    while (candIdx >= candidates.length) {
      if (budgetSummary) {
        testedBudgets.push(budgetSummary);
        budgetSummary = null;
      }
      if (currentBudget >= effectiveMaxBudget) {
        finished = true;
        finalResult = buildUnfinishedResult();
        return { done: true, progress: null, result: finalResult };
      }
      loadBudget(currentBudget + 1);
    }

    if (simulationsRun >= maxSimulations) {
      if (budgetSummary && budgetSummary.tested > 0) {
        testedBudgets.push(budgetSummary);
        budgetSummary = null;
      }
      finished = true;
      finalResult = buildUnfinishedResult();
      return { done: true, progress: null, result: finalResult };
    }

    const cand = candidates[candIdx++];
    simulationsRun++;
    budgetSummary.tested++;

    const sim = simulateBotMatch(cand.state, {
      whiteDepth,
      blackDepth,
      maxPlies,
      timePerMoveMs,
      nodeLimit,
      engine,
      target,
    });

    if (sim.outcome.winner === WHITE) budgetSummary.wins++;
    else if (sim.outcome.winner === 0) budgetSummary.draws++;
    else budgetSummary.losses++;

    const finalEval =
      sim.evaluations.length > 0 ? sim.evaluations[sim.evaluations.length - 1] : 0;

    const closenessScore =
      (sim.outcome.winner === WHITE ? 100000 : sim.outcome.winner === 0 ? 50000 : 0) +
      sim.plies * 5 +
      finalEval * 0.1;

    const placement = listArmyPieces(cand.state, WHITE).map((p) => ({
      type: p.type,
      name: PIECE_NAMES[p.type],
      square: p.square,
      cost: POINT_COSTS[p.type],
    }));

    if (!bestCloseAttempt || closenessScore > bestCloseAttempt.closenessScore) {
      bestCloseAttempt = {
        closenessScore,
        budget: currentBudget,
        composition: cand.label,
        style: cand.style,
        startState: cand.state,
        moves: sim.moves,
        evaluations: sim.evaluations,
        outcome: sim.outcome,
        placement,
      };
    }

    const elapsedMs = Math.round(
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
    );

    const liveBudgets = [
      ...testedBudgets,
      ...(budgetSummary ? [{ ...budgetSummary }] : []),
    ];

    const progress = {
      currentBudget,
      maxBudget: effectiveMaxBudget,
      simulationsRun,
      maxSimulations,
      currentComposition: cand.label,
      style: cand.style,
      lastOutcome: sim.outcome.label,
      elapsedMs,
      testedBudgets: liveBudgets,
    };

    if (outcomeMatchesTarget(sim.outcome, target, allowWinForDraw)) {
      testedBudgets.push(budgetSummary);
      budgetSummary = null;
      finished = true;
      finalResult = {
        found: true,
        cancelled: false,
        target,
        minPoints: currentBudget,
        composition: cand.label,
        style: cand.style,
        placement,
        startState: cand.state,
        moves: sim.moves,
        evaluations: sim.evaluations,
        outcome: sim.outcome,
        simulationsRun,
        elapsedMs,
        testedBudgets,
      };
      return { done: true, progress, result: finalResult };
    }

    return { done: false, progress, result: null };
  }

  return { step, cancel, isFinished: () => finished };
}

/**
 * Runs the iterative Minimum-Points Solver synchronously upward from budget 1 up to `maxBudget`.
 */
export function runMinimumPointsSolver(baseState, options = {}) {
  const onProgress = options.onProgress || null;
  const shouldCancel = options.shouldCancel || (() => false);
  const session = createSolverSession(baseState, options);

  while (true) {
    if (shouldCancel()) {
      return session.cancel();
    }
    const tick = session.step();
    if (tick.progress && onProgress) {
      onProgress(tick.progress);
    }
    if (tick.done) {
      return tick.result;
    }
  }
}
