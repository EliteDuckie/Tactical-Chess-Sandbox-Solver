import { describe, it, assert, assertEqual, assertGreater } from './test-harness.js';
import {
  WHITE,
  BLACK,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  POINT_COSTS,
} from '../src/engine/constants.js';
import { createStateFromPieces } from '../src/engine/board.js';
import { isKingInCheck } from '../src/engine/rules.js';
import {
  extractEnemyTemplate,
  generateCandidateFormations,
  runMinimumPointsSolver,
} from '../src/engine/solver.js';
import {
  CAMPAIGN_LEVELS,
  calculatePlacementCost,
  isSquareInDeploymentZone,
  buildLevelWalkthrough,
} from '../src/engine/levels.js';
import { algebraicToSquare } from '../src/engine/board.js';
import { encodeCustomLevel, decodeCustomLevel, buildShareUrl } from '../src/engine/customLevels.js';

describe('Point-Buy Costs, Campaign Levels & Minimum-Points Solver', () => {
  it('enforces exact point costs: K=0, P=1, N=3, B=3, R=5, Q=9', () => {
    assertEqual(POINT_COSTS[KING], 0);
    assertEqual(POINT_COSTS[PAWN], 1);
    assertEqual(POINT_COSTS[KNIGHT], 3);
    assertEqual(POINT_COSTS[BISHOP], 3);
    assertEqual(POINT_COSTS[ROOK], 5);
    assertEqual(POINT_COSTS[QUEEN], 9);
  });

  it('generates safe candidate formations within White deployment rows', () => {
    const enemy = createStateFromPieces(5, 5, [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'c4', color: BLACK, type: ROOK },
    ]);
    const tpl = extractEnemyTemplate(enemy);
    const cands = generateCandidateFormations(tpl, 5, { target: 'win', includeKing: true });

    assertGreater(cands.length, 0, 'Should generate at least one 5-point formation');
    for (const c of cands) {
      assert(!isKingInCheck(c.state, WHITE), 'White King must not start in check');
      assert(!isKingInCheck(c.state, BLACK), 'Black King must not start in check');
    }
  });

  it('solves minimum points to WIN upward from budget 1', () => {
    // Simple 5x5 enemy: Black King + 1 Pawn (1 pt). White should win with <= 5 pts (e.g., Rook or Knight/Pawns)
    const enemy = createStateFromPieces(5, 5, [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'b4', color: BLACK, type: PAWN },
    ]);

    const progressEvents = [];
    const result = runMinimumPointsSolver(enemy, {
      target: 'win',
      startBudget: 1,
      maxBudget: 9,
      maxSimulations: 35,
      whiteDepth: 2,
      blackDepth: 1,
      maxPlies: 50,
      timePerMoveMs: 80,
      nodeLimit: 8000,
      onProgress: (p) => progressEvents.push(p),
    });

    assert(result.found, 'Solver should find a winning formation');
    assertGreater(result.minPoints, 0);
    assert(result.minPoints <= 6, `Expected winning budget <= 6, got ${result.minPoints}`);
    assertEqual(result.outcome.winner, WHITE);
    assertGreater(result.moves.length, 0, 'Replay must contain moves');
    assertGreater(progressEvents.length, 0, 'Progress callback must fire');
  });

  it('solves minimum points to STALEMATE / DRAW upward from budget 1', () => {
    // Black King + 1 Pawn vs White (with move cap 16 plies or insufficient/stalemate/repetition)
    const enemy = createStateFromPieces(5, 5, [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'a4', color: BLACK, type: PAWN },
    ]);

    const result = runMinimumPointsSolver(enemy, {
      target: 'draw',
      startBudget: 1,
      maxBudget: 6,
      maxSimulations: 25,
      whiteDepth: 2,
      blackDepth: 2,
      maxPlies: 24,
      timePerMoveMs: 80,
      nodeLimit: 8000,
    });

    assert(result.found, 'Solver should find a drawing/stalemate formation');
    assertEqual(result.outcome.winner, 0, 'Draw target outcome winner must be 0');
    assertGreater(result.minPoints, 0);
  });

  it('verifies all 5 progressive campaign levels and their winning walkthroughs', () => {
    assertEqual(CAMPAIGN_LEVELS.length, 5, 'Should provide 5 progressive levels');
    const sizes = CAMPAIGN_LEVELS.map((l) => `${l.rows}x${l.cols}`);
    assertEqual(sizes.join(','), '5x5,6x6,7x7,8x8,10x10', 'Progressive board sizes');

    for (const level of CAMPAIGN_LEVELS) {
      const cost = calculatePlacementCost(level.recommendedPlacement);
      assert(
        level.recommendedPoints <= level.budget,
        `Level ${level.number} recommendedPoints (${level.recommendedPoints}) must be <= max budget (${level.budget})`
      );
      assertEqual(
        cost,
        level.recommendedPoints,
        `Level ${level.number} solution cost should match recommendedPoints`
      );

      let kingCount = 0;
      for (const piece of level.recommendedPlacement) {
        const sq = algebraicToSquare(piece.square, level.rows, level.cols);
        assert(sq >= 0, `Level ${level.number} invalid square ${piece.square}`);
        assert(
          isSquareInDeploymentZone(level, sq),
          `Level ${level.number} piece at ${piece.square} must lie inside deployment zone`
        );
        if (piece.type === KING) kingCount++;
      }
      assertEqual(kingCount, 1, `Level ${level.number} solution must include exactly 1 King`);

      const wt = buildLevelWalkthrough(level);
      assertGreater(wt.steps.length, 2, `Level ${level.number} walkthrough must have moves`);
      assertEqual(
        wt.outcome.winner,
        WHITE,
        `Level ${level.number} (${level.title}) walkthrough must result in White victory, got: ${wt.outcome.label}`
      );
    }
  });

  it('respects solver allowedPieces and allowedStyles filters (e.g. No Queens challenge)', () => {
    const enemy = createStateFromPieces(5, 5, [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'b4', color: BLACK, type: PAWN },
    ]);
    const tpl = extractEnemyTemplate(enemy);
    const cands = generateCandidateFormations(tpl, 9, {
      target: 'win',
      includeKing: true,
      allowedPieces: [ROOK, KNIGHT, PAWN],
      allowedStyles: ['spearhead'],
    });
    assertGreater(cands.length, 0, 'Should generate restricted formations');
    for (const c of cands) {
      assert(!c.comp[QUEEN], 'No-Queen filter must forbid Queen compositions');
      assert(!c.comp[BISHOP], 'Restricted piece pool must forbid Bishop');
      assertEqual(c.style, 'spearhead', 'Style filter must restrict to spearhead');
    }
  });

  it('encodes and decodes shareable custom level URLs safely', () => {
    const sample = {
      title: 'Shared Castle Siege',
      tacticalBrief: 'Break the twin rook wall!',
      rows: 7,
      cols: 6,
      budget: 22,
      recommendedPoints: 14,
      botDepth: 2,
      maxPlies: 80,
      enemyPieces: [
        { square: 'c7', color: BLACK, type: KING },
        { square: 'a7', color: BLACK, type: ROOK },
        { square: 'f7', color: BLACK, type: ROOK },
      ],
    };

    const url = buildShareUrl(sample, 'https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/');
    assert(url.includes('#level='), 'Share URL must include #level= hash');

    const decoded = decodeCustomLevel(url);
    assert(decoded !== null, 'Valid share URL must decode cleanly');
    assertEqual(decoded.title, 'Shared Castle Siege');
    assertEqual(decoded.rows, 7);
    assertEqual(decoded.cols, 6);
    assertEqual(decoded.budget, 22);
    assertEqual(decoded.recommendedPoints, 14);
    assertEqual(decoded.enemyPieces.length, 3);

    // Malformed / garbage codes return null safely without throwing
    assertEqual(decodeCustomLevel('not-valid-base64!!!'), null);
    assertEqual(encodeCustomLevel(sample).length > 10, true);
  });

  it('preserves user-placed White units at exact squares when keepPinnedWhite is enabled', () => {
    const customPlacement = createStateFromPieces(5, 5, [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'a4', color: BLACK, type: PAWN },
      { square: 'e1', color: WHITE, type: KING },
      { square: 'd2', color: WHITE, type: ROOK },
    ]);

    const res = runMinimumPointsSolver(customPlacement, {
      target: 'win',
      keepPinnedWhite: true,
      startBudget: 5,
      maxBudget: 9,
      maxSimulations: 12,
      whiteDepth: 2,
      blackDepth: 1,
      maxPlies: 50,
      timePerMoveMs: 80,
      nodeLimit: 8000,
    });

    assert(res.found, 'Pinned King@e1 + Rook@d2 should win vs King + Pawn');
    assertEqual(res.minPoints, 5, 'Should solve right at the pinned 5-point placement');
    assertEqual(
      res.startState.squares[algebraicToSquare('e1', 5, 5)],
      KING,
      'Pinned White King must remain at e1'
    );
    assertEqual(
      res.startState.squares[algebraicToSquare('d2', 5, 5)],
      ROOK,
      'Pinned White Rook must remain at d2'
    );
  });
});
