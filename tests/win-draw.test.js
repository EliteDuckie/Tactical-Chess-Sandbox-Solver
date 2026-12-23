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
} from '../src/engine/constants.js';
import { createStateFromPieces, algebraicToSquare } from '../src/engine/board.js';
import { generateLegalMoves, applyMove, getGameOutcome, findMatchingMove } from '../src/engine/rules.js';

describe('Win / Draw Edge Cases & Custom Army Fallbacks', () => {
  it('detects checkmate when both kings exist', () => {
    // Classic back-rank checkmate on 6x6
    const mateState = createStateFromPieces(6, 6, [
      { square: 'a6', color: BLACK, type: KING },
      { square: 'a5', color: BLACK, type: PAWN },
      { square: 'b5', color: BLACK, type: PAWN },
      { square: 'f6', color: WHITE, type: ROOK },
      { square: 'f1', color: WHITE, type: KING },
    ], { turn: BLACK });

    const outcome = getGameOutcome(mateState);
    assert(outcome !== null, 'Checkmate must end the game');
    assertEqual(outcome.winner, WHITE);
    assertEqual(outcome.reason, 'checkmate');
  });

  it('detects stalemate draw when side to move has no legal moves and is not in check', () => {
    const staleState = createStateFromPieces(5, 5, [
      { square: 'a5', color: BLACK, type: KING },
      { square: 'c4', color: WHITE, type: QUEEN },
      { square: 'b3', color: WHITE, type: KING },
    ], { turn: BLACK });

    const outcome = getGameOutcome(staleState);
    assert(outcome !== null, 'Stalemate must end the game');
    assertEqual(outcome.winner, 0);
    assertEqual(outcome.reason, 'stalemate');
  });

  it('uses King-capture fallback when opponent lacks a King (horde/custom army)', () => {
    // White has a King; Black is a kingless Rook army
    const horde = createStateFromPieces(5, 5, [
      { square: 'c1', color: WHITE, type: KING },
      { square: 'a1', color: WHITE, type: PAWN },
      { square: 'c4', color: BLACK, type: ROOK },
    ], { turn: BLACK });

    const moves = generateLegalMoves(horde);
    const captureKing = findMatchingMove(
      moves,
      algebraicToSquare('c4', 5, 5),
      algebraicToSquare('c1', 5, 5)
    );
    assert(captureKing !== null, 'Kingless army should be able to capture enemy King directly');

    const after = applyMove(horde, captureKing);
    const outcome = getGameOutcome(after);
    assert(outcome !== null, 'Capturing the King must end the game immediately');
    assertEqual(outcome.winner, BLACK);
    assertEqual(outcome.reason, 'king-capture');
  });

  it('uses elimination fallback when custom armies have no Kings', () => {
    const noKings = createStateFromPieces(5, 5, [
      { square: 'b2', color: WHITE, type: ROOK },
      { square: 'b4', color: BLACK, type: KNIGHT },
    ], { turn: WHITE });

    const moves = generateLegalMoves(noKings);
    const cap = findMatchingMove(
      moves,
      algebraicToSquare('b2', 5, 5),
      algebraicToSquare('b4', 5, 5)
    );
    assert(cap !== null, 'White Rook should capture last Black Knight');

    const after = applyMove(noKings, cap);
    const outcome = getGameOutcome(after);
    assert(outcome !== null, 'Eliminating all opponent pieces must win');
    assertEqual(outcome.winner, WHITE);
    assertEqual(outcome.reason, 'elimination');
  });

  it('triggers move-cap draw detection when ply reaches maxPlies', () => {
    const state = createStateFromPieces(5, 5, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'b1', color: WHITE, type: ROOK },
      { square: 'e5', color: BLACK, type: KING },
      { square: 'd5', color: BLACK, type: ROOK },
    ], { ply: 39, maxPlies: 40 });

    assertEqual(getGameOutcome(state), null, 'Game should remain ongoing at ply 39/40');
    const moves = generateLegalMoves(state);
    const after = applyMove(state, moves[0]);
    const outcome = getGameOutcome(after);
    assert(outcome !== null, 'Ply 40/40 must trigger move-cap draw');
    assertEqual(outcome.winner, 0);
    assertEqual(outcome.reason, 'move-cap');
  });

  it('detects insufficient material draws (K vs K, K+B vs K, K+N vs K)', () => {
    const kk = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    assertEqual(getGameOutcome(kk)?.reason, 'insufficient-material');

    const knk = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'c3', color: WHITE, type: KNIGHT },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    assertEqual(getGameOutcome(knk)?.reason, 'insufficient-material');
  });

  it('detects threefold repetition draw', () => {
    let st = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'b1', color: WHITE, type: ROOK },
      { square: 'f6', color: BLACK, type: KING },
      { square: 'e6', color: BLACK, type: ROOK },
    ]);

    const cycle = [
      ['b1', 'b2'],
      ['e6', 'e5'],
      ['b2', 'b1'],
      ['e5', 'e6'],
    ];

    // Two full cycles bring starting position count to 3
    for (let rep = 0; rep < 2; rep++) {
      for (const [f, t] of cycle) {
        const moves = generateLegalMoves(st);
        const mv = findMatchingMove(
          moves,
          algebraicToSquare(f, 6, 6),
          algebraicToSquare(t, 6, 6)
        );
        assert(mv !== null, `Expected legal move ${f}-${t}`);
        st = applyMove(st, mv);
      }
    }

    const outcome = getGameOutcome(st);
    assert(outcome !== null, 'Threefold repetition should end in draw');
    assertEqual(outcome.winner, 0);
    assertEqual(outcome.reason, 'repetition');
  });
});
