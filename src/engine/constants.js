/**
 * Core chess constants, piece encodings, point costs, and dynamic depth safety caps.
 */

export const WHITE = 1;
export const BLACK = -1;

export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const PIECE_TYPES = [PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING];

export const PIECE_NAMES = {
  [PAWN]: 'Pawn',
  [KNIGHT]: 'Knight',
  [BISHOP]: 'Bishop',
  [ROOK]: 'Rook',
  [QUEEN]: 'Queen',
  [KING]: 'King',
};

export const PIECE_LETTERS = {
  [PAWN]: 'P',
  [KNIGHT]: 'N',
  [BISHOP]: 'B',
  [ROOK]: 'R',
  [QUEEN]: 'Q',
  [KING]: 'K',
};

export const PIECE_KEYS = {
  [PAWN]: 'p',
  [KNIGHT]: 'n',
  [BISHOP]: 'b',
  [ROOK]: 'r',
  [QUEEN]: 'q',
  [KING]: 'k',
};

export const KEY_TO_TYPE = {
  p: PAWN,
  n: KNIGHT,
  b: BISHOP,
  r: ROOK,
  q: QUEEN,
  k: KING,
};

/** Official point-buy costs for campaign and minimum-points solver. */
export const POINT_COSTS = {
  [KING]: 0,
  [PAWN]: 1,
  [KNIGHT]: 3,
  [BISHOP]: 3,
  [ROOK]: 5,
  [QUEEN]: 9,
};

/** Centipawn material values used by the evaluation function. */
export const MATERIAL_VALUES = {
  [EMPTY]: 0,
  [PAWN]: 100,
  [KNIGHT]: 320,
  [BISHOP]: 330,
  [ROOK]: 500,
  [QUEEN]: 900,
  [KING]: 20000,
};

export const MATE_SCORE = 100000;
export const MATE_THRESHOLD = 90000;

export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

export const MIN_BOARD_DIM = 4;
export const MAX_BOARD_DIM = 12;
export const DEFAULT_MAX_PLIES = 120;

export function pieceType(code) {
  return code < 0 ? -code : code;
}

export function pieceColor(code) {
  return code > 0 ? WHITE : code < 0 ? BLACK : 0;
}

export function makePiece(color, type) {
  return color * type;
}

export function colorName(color) {
  return color === WHITE ? 'White' : color === BLACK ? 'Black' : 'Draw';
}

/**
 * Computes dynamic safe search depth limits based on board area and piece density
 * so large boards (e.g. 10x10 or 12x12) remain responsive without freezing the UI.
 *
 * @param {number} rows
 * @param {number} cols
 * @param {number} [pieceCount=16]
 * @returns {{ maxDepth: number, defaultDepth: number, defaultTimeMs: number, defaultNodeLimit: number, reason: string }}
 */
export function getSafeDepthCap(rows, cols, pieceCount = 16) {
  const area = rows * cols;
  let maxDepth = 5;
  let defaultDepth = 3;
  let defaultTimeMs = 1200;
  let defaultNodeLimit = 140000;
  let reason = 'Compact board allows deeper lookahead';

  if (area <= 25) {
    maxDepth = 5;
    defaultDepth = 3;
    defaultTimeMs = 1000;
    defaultNodeLimit = 140000;
    reason = `Small ${rows}×${cols} board (${area} sq): safe up to depth 5`;
  } else if (area <= 49) {
    maxDepth = 4;
    defaultDepth = 3;
    defaultTimeMs = 1200;
    defaultNodeLimit = 140000;
    reason = `Medium ${rows}×${cols} board (${area} sq): capped at depth 4`;
  } else if (area <= 64) {
    maxDepth = pieceCount >= 26 ? 4 : 4;
    defaultDepth = 3;
    defaultTimeMs = 1400;
    defaultNodeLimit = 150000;
    reason = `Standard ${rows}×${cols} board (${area} sq): capped at depth 4`;
  } else if (area <= 81) {
    maxDepth = 3;
    defaultDepth = 2;
    defaultTimeMs = 1500;
    defaultNodeLimit = 120000;
    reason = `Large ${rows}×${cols} board (${area} sq): capped at depth 3 for speed`;
  } else {
    maxDepth = 3;
    defaultDepth = 2;
    defaultTimeMs = 1500;
    defaultNodeLimit = 100000;
    reason = `Grand ${rows}×${cols} board (${area} sq): high branching factor capped at depth 3`;
  }

  if (pieceCount >= 32 && maxDepth > 3) {
    maxDepth = 3;
    defaultDepth = Math.min(defaultDepth, 2);
    reason = `High piece count (${pieceCount}) on ${rows}×${cols}: capped at depth 3`;
  }

  return { maxDepth, defaultDepth, defaultTimeMs, defaultNodeLimit, reason };
}
