/**
 * Board state representation, coordinate helpers, serialization, and built-in army presets.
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
  CASTLE_WK,
  CASTLE_WQ,
  CASTLE_BK,
  CASTLE_BQ,
  MIN_BOARD_DIM,
  MAX_BOARD_DIM,
  DEFAULT_MAX_PLIES,
  pieceType,
  pieceColor,
  makePiece,
  KEY_TO_TYPE,
} from './constants.js';
import { computeZobristHash, hashKey } from './zobrist.js';

export function clampBoardDim(value) {
  return Math.max(MIN_BOARD_DIM, Math.min(MAX_BOARD_DIM, Math.round(value)));
}

export function sqIndex(row, col, cols) {
  return row * cols + col;
}

export function sqRow(sq, cols) {
  return Math.floor(sq / cols);
}

export function sqCol(sq, cols) {
  return sq % cols;
}

export function inBounds(row, col, rows, cols) {
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

export function fileLetter(col) {
  return String.fromCharCode(97 + col);
}

export function rankNumber(row, rows) {
  return rows - row;
}

export function squareToAlgebraic(sq, rows, cols) {
  const r = Math.floor(sq / cols);
  const c = sq % cols;
  return `${fileLetter(c)}${rankNumber(r, rows)}`;
}

export function algebraicToSquare(alg, rows, cols) {
  if (!alg || alg.length < 2) return -1;
  const col = alg.toLowerCase().charCodeAt(0) - 97;
  const rank = parseInt(alg.slice(1), 10);
  if (Number.isNaN(rank)) return -1;
  const row = rows - rank;
  if (!inBounds(row, col, rows, cols)) return -1;
  return sqIndex(row, col, cols);
}

/**
 * Auto-detects valid starting castling rights for standard back-rank King + corner Rooks
 * when board width >= 6.
 */
export function detectInitialCastling(squares, rows, cols) {
  if (cols < 6) return 0;
  let rights = 0;
  const kingCol = Math.floor(cols / 2);

  // White back rank
  const wBack = rows - 1;
  if (squares[sqIndex(wBack, kingCol, cols)] === makePiece(WHITE, KING)) {
    if (squares[sqIndex(wBack, cols - 1, cols)] === makePiece(WHITE, ROOK)) {
      rights |= CASTLE_WK;
    }
    if (squares[sqIndex(wBack, 0, cols)] === makePiece(WHITE, ROOK)) {
      rights |= CASTLE_WQ;
    }
  }

  // Black back rank
  const bBack = 0;
  if (squares[sqIndex(bBack, kingCol, cols)] === makePiece(BLACK, KING)) {
    if (squares[sqIndex(bBack, cols - 1, cols)] === makePiece(BLACK, ROOK)) {
      rights |= CASTLE_BK;
    }
    if (squares[sqIndex(bBack, 0, cols)] === makePiece(BLACK, ROOK)) {
      rights |= CASTLE_BQ;
    }
  }

  return rights;
}

/**
 * Counts material, kings, and point-buy totals for both sides.
 */
export function countPieces(state) {
  let wTotal = 0;
  let bTotal = 0;
  let wKings = 0;
  let bKings = 0;
  let wPoints = 0;
  let bPoints = 0;
  const wCounts = { [PAWN]: 0, [KNIGHT]: 0, [BISHOP]: 0, [ROOK]: 0, [QUEEN]: 0, [KING]: 0 };
  const bCounts = { [PAWN]: 0, [KNIGHT]: 0, [BISHOP]: 0, [ROOK]: 0, [QUEEN]: 0, [KING]: 0 };

  const { squares } = state;
  for (let i = 0; i < squares.length; i++) {
    const p = squares[i];
    if (p === EMPTY) continue;
    const t = pieceType(p);
    if (p > 0) {
      wTotal++;
      wCounts[t]++;
      wPoints += POINT_COSTS[t];
      if (t === KING) wKings++;
    } else {
      bTotal++;
      bCounts[t]++;
      bPoints += POINT_COSTS[t];
      if (t === KING) bKings++;
    }
  }

  return { wTotal, bTotal, wKings, bKings, wPoints, bPoints, wCounts, bCounts };
}

/**
 * Creates an empty board state of arbitrary rows x cols dimensions.
 */
export function createEmptyState(rows = 8, cols = 8, options = {}) {
  const r = clampBoardDim(rows);
  const c = clampBoardDim(cols);
  const state = {
    rows: r,
    cols: c,
    squares: new Int8Array(r * c),
    turn: options.turn ?? WHITE,
    ply: options.ply ?? 0,
    halfMoveClock: options.halfMoveClock ?? 0,
    maxPlies: options.maxPlies ?? DEFAULT_MAX_PLIES,
    enPassantSq: options.enPassantSq ?? -1,
    castling: options.castling ?? 0,
    initialKings: options.initialKings
      ? { w: options.initialKings.w, b: options.initialKings.b }
      : { w: 0, b: 0 },
    hashHi: 0,
    hashLo: 0,
    positionCounts: new Map(),
  };

  refreshStateMetadata(state, { resetInitialKings: !options.initialKings, resetCounts: true });
  return state;
}

/**
 * Recomputes hashes and optionally initial king counts / castling / repetition counts
 * after manually editing squares on a board.
 */
export function refreshStateMetadata(state, opts = {}) {
  if (opts.autoCastling) {
    state.castling = detectInitialCastling(state.squares, state.rows, state.cols);
  }
  if (opts.resetInitialKings) {
    const counts = countPieces(state);
    state.initialKings = { w: counts.wKings, b: counts.bKings };
  }
  const { hi, lo } = computeZobristHash(state);
  state.hashHi = hi;
  state.hashLo = lo;
  if (opts.resetCounts) {
    state.positionCounts = new Map();
    state.positionCounts.set(hashKey(hi, lo), 1);
  }
  return state;
}

/**
 * Builds a GameState from a declarative piece list.
 * Each item supports `{ row, col, color, type }` or `{ square: 'e4', color, type }`.
 */
export function createStateFromPieces(rows, cols, pieces, options = {}) {
  const state = createEmptyState(rows, cols, options);
  for (const item of pieces) {
    const type = typeof item.type === 'string' ? KEY_TO_TYPE[item.type.toLowerCase()] : item.type;
    const color = item.color === 'w' ? WHITE : item.color === 'b' ? BLACK : item.color;
    let sq = -1;
    if (typeof item.square === 'string') {
      sq = algebraicToSquare(item.square, state.rows, state.cols);
    } else if (typeof item.sq === 'number') {
      sq = item.sq;
    } else if (typeof item.row === 'number' && typeof item.col === 'number') {
      if (inBounds(item.row, item.col, state.rows, state.cols)) {
        sq = sqIndex(item.row, item.col, state.cols);
      }
    }
    if (sq >= 0 && type && color) {
      state.squares[sq] = makePiece(color, type);
    }
  }

  refreshStateMetadata(state, {
    autoCastling: options.autoCastling ?? false,
    resetInitialKings: !options.initialKings,
    resetCounts: true,
  });

  if (typeof options.castling === 'number') {
    state.castling = options.castling;
    const { hi, lo } = computeZobristHash(state);
    state.hashHi = hi;
    state.hashLo = lo;
    state.positionCounts = new Map([[hashKey(hi, lo), 1]]);
  }

  return state;
}

/**
 * Deeply clones a GameState (safe for history snapshots and Web Worker messages).
 */
export function cloneState(state) {
  return {
    rows: state.rows,
    cols: state.cols,
    squares: new Int8Array(state.squares),
    turn: state.turn,
    ply: state.ply,
    halfMoveClock: state.halfMoveClock,
    maxPlies: state.maxPlies,
    enPassantSq: state.enPassantSq,
    castling: state.castling,
    initialKings: { w: state.initialKings.w, b: state.initialKings.b },
    hashHi: state.hashHi,
    hashLo: state.hashLo,
    positionCounts: new Map(state.positionCounts),
  };
}

/**
 * Serializes a GameState to a plain JSON/structured-clone-safe payload for Web Workers.
 */
export function serializeState(state) {
  return {
    rows: state.rows,
    cols: state.cols,
    squares: Array.from(state.squares),
    turn: state.turn,
    ply: state.ply,
    halfMoveClock: state.halfMoveClock,
    maxPlies: state.maxPlies,
    enPassantSq: state.enPassantSq,
    castling: state.castling,
    initialKings: { w: state.initialKings.w, b: state.initialKings.b },
    hashHi: state.hashHi,
    hashLo: state.hashLo,
    positionCounts: Array.from(state.positionCounts.entries()),
  };
}

/**
 * Hydrates a serialized state back into a full GameState.
 */
export function deserializeState(data) {
  return {
    rows: data.rows,
    cols: data.cols,
    squares: Int8Array.from(data.squares),
    turn: data.turn,
    ply: data.ply,
    halfMoveClock: data.halfMoveClock,
    maxPlies: data.maxPlies,
    enPassantSq: data.enPassantSq,
    castling: data.castling,
    initialKings: { w: data.initialKings.w, b: data.initialKings.b },
    hashHi: data.hashHi,
    hashLo: data.hashLo,
    positionCounts: new Map(data.positionCounts || []),
  };
}

/**
 * Finds the first square index of a piece matching color & type, or -1 if absent.
 */
export function findPieceSquare(state, color, type) {
  const target = makePiece(color, type);
  const { squares } = state;
  for (let i = 0; i < squares.length; i++) {
    if (squares[i] === target) return i;
  }
  return -1;
}

/**
 * Helper to place symmetrical back-rank armies + pawns on any board size.
 */
function buildSymmetricPreset(rows, cols, backRankTypes, options = {}) {
  const pieces = [];
  for (let c = 0; c < cols; c++) {
    const type = backRankTypes[c];
    if (type) {
      pieces.push({ row: 0, col: c, color: BLACK, type });
      pieces.push({ row: rows - 1, col: c, color: WHITE, type });
    }
    if (!options.noPawns) {
      pieces.push({ row: 1, col: c, color: BLACK, type: PAWN });
      pieces.push({ row: rows - 2, col: c, color: WHITE, type: PAWN });
    }
  }
  return createStateFromPieces(rows, cols, pieces, {
    autoCastling: options.autoCastling ?? true,
    maxPlies: options.maxPlies ?? DEFAULT_MAX_PLIES,
  });
}

export const BOARD_PRESETS = {
  '5x5-micro': {
    id: '5x5-micro',
    name: '5×5 Gardner Minichess',
    description: 'Compact 5×5 tactical duel with full piece set.',
    rows: 5,
    cols: 5,
    build: () => buildSymmetricPreset(5, 5, [ROOK, KNIGHT, BISHOP, QUEEN, KING], { autoCastling: false, maxPlies: 100 }),
  },
  '6x6-tactical': {
    id: '6x6-tactical',
    name: '6×6 Tactical Chess',
    description: 'Fast 6×6 battlefield with Rooks, Knights, Queen, and King.',
    rows: 6,
    cols: 6,
    build: () => buildSymmetricPreset(6, 6, [ROOK, KNIGHT, QUEEN, KING, BISHOP, ROOK], { autoCastling: false, maxPlies: 120 }),
  },
  '8x8-standard': {
    id: '8x8-standard',
    name: '8×8 Standard Chess',
    description: 'Classic 8×8 chess with castling, en passant, and promotion.',
    rows: 8,
    cols: 8,
    build: () =>
      buildSymmetricPreset(8, 8, [ROOK, KNIGHT, BISHOP, QUEEN, KING, BISHOP, KNIGHT, ROOK], {
        autoCastling: true,
        maxPlies: 160,
      }),
  },
  '10x10-grand': {
    id: '10x10-grand',
    name: '10×10 Grand Arena',
    description: 'Expansive 10×10 battlefield testing dynamic depth safety caps.',
    rows: 10,
    cols: 10,
    build: () =>
      buildSymmetricPreset(10, 10, [ROOK, KNIGHT, BISHOP, KNIGHT, QUEEN, KING, BISHOP, KNIGHT, BISHOP, ROOK], {
        autoCastling: true,
        maxPlies: 180,
      }),
  },
  '6x8-horde': {
    id: '6x8-horde',
    name: '6×8 Horde Fallback',
    description: 'Custom army: White royal force vs. Black kingless horde (King-capture / Elimination).',
    rows: 6,
    cols: 8,
    build: () => {
      const pieces = [
        // White royal army
        { row: 5, col: 4, color: WHITE, type: KING },
        { row: 5, col: 3, color: WHITE, type: QUEEN },
        { row: 5, col: 0, color: WHITE, type: ROOK },
        { row: 5, col: 7, color: WHITE, type: ROOK },
        { row: 5, col: 2, color: WHITE, type: BISHOP },
        { row: 5, col: 5, color: WHITE, type: KNIGHT },
        { row: 4, col: 3, color: WHITE, type: PAWN },
        { row: 4, col: 4, color: WHITE, type: PAWN },
        // Black kingless horde (Knights + Bishops + Pawns)
        { row: 0, col: 1, color: BLACK, type: KNIGHT },
        { row: 0, col: 3, color: BLACK, type: BISHOP },
        { row: 0, col: 4, color: BLACK, type: BISHOP },
        { row: 0, col: 6, color: BLACK, type: KNIGHT },
        { row: 1, col: 0, color: BLACK, type: PAWN },
        { row: 1, col: 1, color: BLACK, type: PAWN },
        { row: 1, col: 2, color: BLACK, type: PAWN },
        { row: 1, col: 3, color: BLACK, type: PAWN },
        { row: 1, col: 4, color: BLACK, type: PAWN },
        { row: 1, col: 5, color: BLACK, type: PAWN },
        { row: 1, col: 6, color: BLACK, type: PAWN },
        { row: 1, col: 7, color: BLACK, type: PAWN },
      ];
      return createStateFromPieces(6, 8, pieces, { maxPlies: 120 });
    },
  },
  '6x6-elimination': {
    id: '6x6-elimination',
    name: '6×6 No-King Skirmish',
    description: 'Pure elimination battle with zero kings on either side.',
    rows: 6,
    cols: 6,
    build: () => {
      const pieces = [
        { row: 0, col: 0, color: BLACK, type: ROOK },
        { row: 0, col: 2, color: BLACK, type: KNIGHT },
        { row: 0, col: 3, color: BLACK, type: BISHOP },
        { row: 0, col: 5, color: BLACK, type: ROOK },
        { row: 1, col: 1, color: BLACK, type: PAWN },
        { row: 1, col: 4, color: BLACK, type: PAWN },
        { row: 5, col: 1, color: WHITE, type: KNIGHT },
        { row: 5, col: 2, color: WHITE, type: QUEEN },
        { row: 5, col: 4, color: WHITE, type: BISHOP },
        { row: 4, col: 2, color: WHITE, type: PAWN },
        { row: 4, col: 3, color: WHITE, type: PAWN },
      ];
      return createStateFromPieces(6, 6, pieces, { maxPlies: 100 });
    },
  },
};

export function createPresetState(presetId) {
  const preset = BOARD_PRESETS[presetId] || BOARD_PRESETS['8x8-standard'];
  return preset.build();
}

export function buildCustomSizedState(rows, cols) {
  const r = clampBoardDim(rows);
  const c = clampBoardDim(cols);
  const backRank = new Array(c).fill(EMPTY);
  const kingCol = Math.floor(c / 2);
  backRank[kingCol] = KING;
  if (kingCol - 1 >= 0) backRank[kingCol - 1] = QUEEN;
  if (c >= 4) {
    backRank[0] = ROOK;
    if (c - 1 !== kingCol) backRank[c - 1] = ROOK;
  }
  const fillCycle = [KNIGHT, BISHOP, KNIGHT, BISHOP, ROOK];
  let idx = 0;
  for (let col = 0; col < c; col++) {
    if (backRank[col] === EMPTY) {
      backRank[col] = fillCycle[idx % fillCycle.length];
      idx++;
    }
  }
  return buildSymmetricPreset(r, c, backRank, {
    autoCastling: c >= 6,
    maxPlies: Math.min(200, Math.max(80, r * c * 2)),
  });
}

export function listArmyPieces(state, color) {
  const list = [];
  for (let sq = 0; sq < state.squares.length; sq++) {
    const p = state.squares[sq];
    if (pieceColor(p) === color) {
      list.push({
        sq,
        row: Math.floor(sq / state.cols),
        col: sq % state.cols,
        square: squareToAlgebraic(sq, state.rows, state.cols),
        color,
        type: pieceType(p),
      });
    }
  }
  return list;
}
