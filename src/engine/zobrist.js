/**
 * Deterministic 64-bit (split into two 32-bit integers) Zobrist hashing
 * supporting arbitrary boards up to 12x12 (144 squares).
 */

import { MAX_BOARD_DIM, WHITE } from './constants.js';

const MAX_SQUARES = MAX_BOARD_DIM * MAX_BOARD_DIM;
const PIECE_SLOTS = 13; // piece codes -6..+6 shifted by +6

// Deterministic splitmix32 PRNG so hashes are identical across sessions and workers.
function createRng(seed) {
  let a = seed >>> 0;
  return function nextUint32() {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 16), 0x21f0aaad) >>> 0;
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97) >>> 0;
    return (t ^ (t >>> 15)) >>> 0;
  };
}

const rng = createRng(0x54435353); // "TCSS"

export const ZOBRIST_PIECE_HI = new Int32Array(MAX_SQUARES * PIECE_SLOTS);
export const ZOBRIST_PIECE_LO = new Int32Array(MAX_SQUARES * PIECE_SLOTS);

for (let i = 0; i < MAX_SQUARES * PIECE_SLOTS; i++) {
  ZOBRIST_PIECE_HI[i] = rng() | 0;
  ZOBRIST_PIECE_LO[i] = rng() | 0;
}

export const ZOBRIST_CASTLE_HI = new Int32Array(16);
export const ZOBRIST_CASTLE_LO = new Int32Array(16);
for (let i = 0; i < 16; i++) {
  ZOBRIST_CASTLE_HI[i] = rng() | 0;
  ZOBRIST_CASTLE_LO[i] = rng() | 0;
}

// En passant column (0..11) + 1 slot for none
export const ZOBRIST_EP_HI = new Int32Array(MAX_BOARD_DIM + 1);
export const ZOBRIST_EP_LO = new Int32Array(MAX_BOARD_DIM + 1);
for (let i = 0; i <= MAX_BOARD_DIM; i++) {
  ZOBRIST_EP_HI[i] = rng() | 0;
  ZOBRIST_EP_LO[i] = rng() | 0;
}

export const ZOBRIST_SIDE_HI = rng() | 0;
export const ZOBRIST_SIDE_LO = rng() | 0;

export function pieceHashIndex(sq, pieceCode) {
  return sq * PIECE_SLOTS + (pieceCode + 6);
}

/**
 * Computes a full 64-bit Zobrist hash (hi, lo) for the given state.
 * @param {object} state
 * @returns {{ hi: number, lo: number }}
 */
export function computeZobristHash(state) {
  let hi = 0;
  let lo = 0;
  const { squares, cols, castling, enPassantSq, turn } = state;

  for (let sq = 0; sq < squares.length; sq++) {
    const p = squares[sq];
    if (p !== 0) {
      const idx = pieceHashIndex(sq, p);
      hi ^= ZOBRIST_PIECE_HI[idx];
      lo ^= ZOBRIST_PIECE_LO[idx];
    }
  }

  hi ^= ZOBRIST_CASTLE_HI[castling & 15];
  lo ^= ZOBRIST_CASTLE_LO[castling & 15];

  if (enPassantSq >= 0) {
    const epCol = enPassantSq % cols;
    hi ^= ZOBRIST_EP_HI[epCol];
    lo ^= ZOBRIST_EP_LO[epCol];
  }

  if (turn !== WHITE) {
    hi ^= ZOBRIST_SIDE_HI;
    lo ^= ZOBRIST_SIDE_LO;
  }

  return { hi, lo };
}

export function hashKey(hi, lo) {
  return `${hi}:${lo}`;
}
