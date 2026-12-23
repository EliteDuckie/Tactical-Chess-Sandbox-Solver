import { describe, it, assert, assertEqual, assertGreater, assertLess } from './test-harness.js';
import {
  WHITE,
  BLACK,
  PAWN,
  KNIGHT,
  ROOK,
  QUEEN,
  KING,
  getSafeDepthCap,
} from '../src/engine/constants.js';
import { createStateFromPieces, createPresetState, algebraicToSquare } from '../src/engine/board.js';
import { applyMove, getGameOutcome } from '../src/engine/rules.js';
import { SearchEngine } from '../src/engine/search.js';

describe('Alpha-Beta Minimax Search & Safety Caps', () => {
  it('finds immediate Mate-in-1 on 5x5 and 8x8 boards', () => {
    const engine = new SearchEngine();

    // 5x5 mate in 1: White Rook plays a5#
    const mate5 = createStateFromPieces(5, 5, [
      { square: 'e5', color: BLACK, type: KING },
      { square: 'd4', color: BLACK, type: PAWN },
      { square: 'e4', color: BLACK, type: PAWN },
      { square: 'a1', color: WHITE, type: ROOK },
      { square: 'c1', color: WHITE, type: KING },
    ]);

    const res = engine.search(mate5, { depth: 2, timeLimitMs: 1000 });
    assert(res.bestMove !== null, 'Engine must return a move');
    assertEqual(res.bestMove.to, algebraicToSquare('a5', 5, 5), 'Should deliver back-rank mate Ra5#');
    assertEqual(res.mateIn, 1, 'Should report Mate in 1');
    const after = applyMove(mate5, res.bestMove);
    assertEqual(getGameOutcome(after)?.reason, 'checkmate');
  });

  it('finds forced Mate-in-2 tactical sequence', () => {
    const engine = new SearchEngine();

    // Black King trapped on h8, White Queen on f6 and Rook on a1 -> Qg7#? Wait make it exact Mate-in-2:
    // White Rook on a7, White Rook on b1, Black King on h8, Black Rook on c8 (blocks back rank? Let's craft pure forced M2!)
    // White: Ka6, Qb7? No: White Kh6, Qf7, Black Kh8, Pawn g7 -> wait Qg7# is M1.
    // Exact M2: White Kh1, Rd1, Re7; Black Kh8, Pawn g7, Pawn h7 -> 1. Rd8# is M1.
    // Let's craft classic ladder M2: White Ka1, Ra6, Rb1; Black Kh8 (no pawns):
    // 1. Rb7 (cutting off) or 1. Ra7 Kg8 2. Rb8# (or 1. Rb8+ Kh7 2. Ra7+? no).
    // Even cleaner exact M2:
    // Black: Kh8, Pawns g7, h7, Rook d8; White: Kg1, Re8+, Rd1 (after 1. Rxd8#? no Black Rook is on a8 -> 1. Re8+ Rxe8 2. Rxe8#!)
    const mate2 = createStateFromPieces(8, 8, [
      { square: 'h8', color: BLACK, type: KING },
      { square: 'g7', color: BLACK, type: PAWN },
      { square: 'h7', color: BLACK, type: PAWN },
      { square: 'a8', color: BLACK, type: ROOK },
      { square: 'e1', color: WHITE, type: ROOK },
      { square: 'e2', color: WHITE, type: ROOK },
      { square: 'g1', color: WHITE, type: KING },
    ]);

    const res = engine.search(mate2, { depth: 4, timeLimitMs: 1500 });
    assert(res.bestMove !== null);
    assertEqual(
      res.bestMove.to,
      algebraicToSquare('e8', 8, 8),
      'Engine must sacrifice on e8 (Re8+ Rxe8 Rxe8#) for forced Mate in 2'
    );
    assertEqual(res.mateIn, 2, 'Should evaluate exact Mate in 2');
  });

  it('captures hanging high-value piece and quiescence avoids losing Queen to defended pawn', () => {
    const engine = new SearchEngine();

    // Hanging Black Queen on d4 can be captured by White Knight on c2
    const hanging = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'c2', color: WHITE, type: KNIGHT },
      { square: 'd4', color: BLACK, type: QUEEN },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    const res1 = engine.search(hanging, { depth: 2, timeLimitMs: 800 });
    assertEqual(res1.bestMove.to, algebraicToSquare('d4', 6, 6), 'Knight must capture hanging Queen');

    // Defended Black Pawn on d4 (defended by c5 pawn) should NOT be taken by White Queen on d2
    const trap = createStateFromPieces(6, 6, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'd2', color: WHITE, type: QUEEN },
      { square: 'd4', color: BLACK, type: PAWN },
      { square: 'c5', color: BLACK, type: PAWN },
      { square: 'f6', color: BLACK, type: KING },
    ]);
    const res2 = engine.search(trap, { depth: 1, useQuiescence: true, timeLimitMs: 800 });
    assert(
      res2.bestMove.to !== algebraicToSquare('d4', 6, 6),
      'Quiescence search must stop depth-1 Queen from blundering onto defended pawn'
    );
  });

  it('Alpha-Beta returns identical score to unpruned Minimax while pruning significantly more nodes', () => {
    const state = createStateFromPieces(5, 5, [
      { square: 'a1', color: WHITE, type: KING },
      { square: 'b2', color: WHITE, type: ROOK },
      { square: 'd2', color: WHITE, type: KNIGHT },
      { square: 'e5', color: BLACK, type: KING },
      { square: 'd4', color: BLACK, type: ROOK },
      { square: 'b4', color: BLACK, type: PAWN },
    ]);

    const engineMinimax = new SearchEngine();
    const pureMinimax = engineMinimax.search(state, {
      depth: 3,
      usePruning: false,
      useQuiescence: false,
      useTT: false,
      iterativeDeepening: false,
      timeLimitMs: 5000,
      nodeLimit: 0,
    });

    const engineAB = new SearchEngine();
    const alphaBeta = engineAB.search(state, {
      depth: 3,
      usePruning: true,
      useQuiescence: false,
      useTT: false,
      iterativeDeepening: false,
      timeLimitMs: 5000,
      nodeLimit: 0,
    });

    assertEqual(
      alphaBeta.score,
      pureMinimax.score,
      'Alpha-Beta score must match unpruned Minimax identically'
    );
    assertLess(
      alphaBeta.nodes,
      pureMinimax.nodes,
      'Alpha-Beta must visit strictly fewer nodes than pure Minimax'
    );
    assertGreater(alphaBeta.cutoffs, 0, 'Alpha-Beta must record beta cutoffs');
  });

  it('immediately captures enemy King in custom-army King-capture fallback mode', () => {
    const engine = new SearchEngine();
    const state = createStateFromPieces(6, 6, [
      { square: 'c1', color: WHITE, type: KING },
      { square: 'c5', color: BLACK, type: ROOK },
      { square: 'a5', color: BLACK, type: KNIGHT },
    ], { turn: BLACK });

    const res = engine.search(state, { depth: 2, timeLimitMs: 800 });
    assertEqual(res.bestMove.to, algebraicToSquare('c1', 6, 6), 'Black Rook must capture White King');
  });

  it('enforces dynamic safe depth caps by board size and honors node limits', () => {
    const cap5 = getSafeDepthCap(5, 5, 12);
    const cap8 = getSafeDepthCap(8, 8, 32);
    const cap10 = getSafeDepthCap(10, 10, 40);

    assertGreater(cap5.maxDepth, cap10.maxDepth, '5x5 safe depth cap should exceed 10x10 cap');
    assert(cap8.maxDepth <= 4, '8x8 full-board cap should stay safe');
    assert(cap10.maxDepth <= 3, '10x10 safe depth cap must stay <= 3');

    // Node limit check on 10x10 grand arena
    const grand = createPresetState('10x10-grand');
    const engine = new SearchEngine();
    const capped = engine.search(grand, { depth: 4, nodeLimit: 2500, timeLimitMs: 2000 });
    assert(capped.bestMove !== null, 'Must still return a valid move when node-capped');
    assert(capped.nodes < 8000, 'Node cap must stop deeper iterations cleanly');
  });
});
