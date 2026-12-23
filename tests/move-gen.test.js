import { describe, it, assert, assertEqual } from './test-harness.js';
import {
  WHITE,
  BLACK,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  CASTLE_WK,
  CASTLE_WQ,
} from '../src/engine/constants.js';
import {
  createStateFromPieces,
  createPresetState,
  algebraicToSquare,
  squareToAlgebraic,
} from '../src/engine/board.js';
import {
  generateLegalMoves,
  makeMove,
  unmakeMove,
  applyMove,
  isSquareAttacked,
  findMatchingMove,
} from '../src/engine/rules.js';
import { computeZobristHash } from '../src/engine/zobrist.js';

describe('Move Generation & Flexible N x M Boards', () => {
  it('generates exact 20 opening legal moves on standard 8x8 board', () => {
    const state = createPresetState('8x8-standard');
    const moves = generateLegalMoves(state);
    assertEqual(moves.length, 20, 'Standard 8x8 start should have 20 legal moves');
  });

  it('supports variable N x M boards (5x5, 6x6, 10x10, and rectangular 5x8)', () => {
    const s5 = createPresetState('5x5-micro');
    const s6 = createPresetState('6x6-tactical');
    const s10 = createPresetState('10x10-grand');
    const rect = createStateFromPieces(5, 8, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'a1', color: WHITE, type: ROOK },
      { square: 'e5', color: BLACK, type: KING },
    ]);

    assert(generateLegalMoves(s5).length > 0, '5x5 should generate legal moves');
    assert(generateLegalMoves(s6).length > 0, '6x6 should generate legal moves');
    assert(generateLegalMoves(s10).length > 20, '10x10 should generate >20 opening moves');

    // Rook on a1 of 5x8 has 4 vertical squares + 3 horizontal squares (b1, c1, d1) = 7 moves
    const rookFrom = algebraicToSquare('a1', 5, 8);
    const rookMoves = generateLegalMoves(rect).filter((m) => m.from === rookFrom);
    assertEqual(rookMoves.length, 7, 'Rook on a1 of 5x8 with King on e1 should have 7 moves');
  });

  it('restricts pawn double-step to boards with >= 6 rows', () => {
    const board5 = createStateFromPieces(5, 5, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'c2', color: WHITE, type: PAWN },
      { square: 'e5', color: BLACK, type: KING },
    ]);
    const p5From = algebraicToSquare('c2', 5, 5);
    const p5Moves = generateLegalMoves(board5).filter((m) => m.from === p5From);
    assertEqual(p5Moves.length, 1, '5x5 pawn should only single-step');

    const board6 = createStateFromPieces(6, 6, [
      { square: 'f1', color: WHITE, type: KING },
      { square: 'c2', color: WHITE, type: PAWN },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    const p6From = algebraicToSquare('c2', 6, 6);
    const p6Moves = generateLegalMoves(board6).filter((m) => m.from === p6From);
    assertEqual(p6Moves.length, 2, '6x6 pawn on rank 2 should have single + double push');
  });

  it('handles pawn promotion to Q, R, B, N and en passant capture', () => {
    const promoBoard = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'd5', color: WHITE, type: PAWN },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    const d5 = algebraicToSquare('d5', 6, 6);
    const d6 = algebraicToSquare('d6', 6, 6);
    const promoMoves = generateLegalMoves(promoBoard).filter((m) => m.from === d5 && m.to === d6);
    assertEqual(promoMoves.length, 4, 'Pawn reaching last rank should generate 4 promotions');

    // En passant test on 8x8
    const epStart = createStateFromPieces(8, 8, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'e5', color: WHITE, type: PAWN },
      { square: 'e8', color: BLACK, type: KING },
      { square: 'd7', color: BLACK, type: PAWN },
    ], { turn: BLACK });

    const blackMoves = generateLegalMoves(epStart);
    const d7d5 = findMatchingMove(
      blackMoves,
      algebraicToSquare('d7', 8, 8),
      algebraicToSquare('d5', 8, 8)
    );
    assert(d7d5 && d7d5.isDoublePush, 'Black d7-d5 should be a double push');

    const afterD5 = applyMove(epStart, d7d5);
    const whiteMoves = generateLegalMoves(afterD5);
    const epCap = findMatchingMove(
      whiteMoves,
      algebraicToSquare('e5', 8, 8),
      algebraicToSquare('d6', 8, 8)
    );
    assert(epCap && epCap.isEnPassant, 'White should have legal en passant capture exd6');

    const afterEp = applyMove(afterD5, epCap);
    assertEqual(afterEp.squares[algebraicToSquare('d5', 8, 8)], 0, 'Captured pawn on d5 should be removed');
  });

  it('enforces absolute pins and check evasion when both kings exist', () => {
    const pinnedState = createStateFromPieces(8, 8, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'e2', color: WHITE, type: ROOK },
      { square: 'e8', color: BLACK, type: ROOK },
      { square: 'a8', color: BLACK, type: KING },
    ]);

    const rookSq = algebraicToSquare('e2', 8, 8);
    const rookMoves = generateLegalMoves(pinnedState).filter((m) => m.from === rookSq);
    for (const m of rookMoves) {
      assertEqual(m.to % 8, 4, 'Pinned rook on e-file may only move along e-file');
    }
    assertEqual(rookMoves.length, 6, 'Pinned rook should have 6 vertical moves (e3..e8)');
  });

  it('supports kingside & queenside castling and blocks castling through check', () => {
    const castleBoard = createStateFromPieces(8, 8, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'a1', color: WHITE, type: ROOK },
      { square: 'h1', color: WHITE, type: ROOK },
      { square: 'e8', color: BLACK, type: KING },
    ], { autoCastling: true });

    assertEqual(castleBoard.castling & (CASTLE_WK | CASTLE_WQ), CASTLE_WK | CASTLE_WQ);
    const legal = generateLegalMoves(castleBoard);
    assert(legal.some((m) => m.isCastle === 'K'), 'Kingside castling should be legal');
    assert(legal.some((m) => m.isCastle === 'Q'), 'Queenside castling should be legal');

    // Attack transit square f1 with a Black Rook on f7 -> blocks kingside castling only
    const blockedBoard = createStateFromPieces(8, 8, [
      { square: 'e1', color: WHITE, type: KING },
      { square: 'a1', color: WHITE, type: ROOK },
      { square: 'h1', color: WHITE, type: ROOK },
      { square: 'f7', color: BLACK, type: ROOK },
      { square: 'a8', color: BLACK, type: KING },
    ], { autoCastling: true });

    const blockedMoves = generateLegalMoves(blockedBoard);
    assert(!blockedMoves.some((m) => m.isCastle === 'K'), 'Cannot castle through attacked f1');
    assert(blockedMoves.some((m) => m.isCastle === 'Q'), 'Queenside castling remains legal');
  });

  it('preserves exact board state and Zobrist hash across makeMove / unmakeMove', () => {
    const state = createPresetState('8x8-standard');
    const origSquares = Array.from(state.squares);
    const origHi = state.hashHi;
    const origLo = state.hashLo;

    const moves = generateLegalMoves(state);
    for (const m of moves) {
      const undo = makeMove(state, m);
      const recomputed = computeZobristHash(state);
      assertEqual(state.hashHi, recomputed.hi, `Incremental hashHi mismatch for ${squareToAlgebraic(m.from, 8, 8)}-${squareToAlgebraic(m.to, 8, 8)}`);
      assertEqual(state.hashLo, recomputed.lo, 'Incremental hashLo mismatch');
      unmakeMove(state, m, undo);
      assertEqual(state.hashHi, origHi, 'Unmake must restore hashHi');
      assertEqual(state.hashLo, origLo, 'Unmake must restore hashLo');
    }

    assertEqual(
      JSON.stringify(Array.from(state.squares)),
      JSON.stringify(origSquares),
      'Squares must be identical after make/unmake'
    );
  });

  it('correctly computes attack detection on large 10x10 boards', () => {
    const state = createStateFromPieces(10, 10, [
      { square: 'a1', color: WHITE, type: BISHOP },
      { square: 'e1', color: WHITE, type: KING },
      { square: 'j10', color: BLACK, type: KING },
    ]);
    assert(
      isSquareAttacked(state, algebraicToSquare('j10', 10, 10), WHITE),
      'Bishop on a1 must attack j10 across the full 10x10 long diagonal'
    );
  });
});
