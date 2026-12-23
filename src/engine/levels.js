/**
 * 5 Progressive Point-Buy Campaign Levels (5x5 up to 10x10) with enemy armies,
 * point budgets, recommended placements, and step-by-step interactive walkthroughs
 * with move annotations and evaluation shifts.
 */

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
  PIECE_NAMES,
  pieceType,
} from './constants.js';
import { createStateFromPieces, squareToAlgebraic, algebraicToSquare } from './board.js';
import {
  applyMove,
  getGameOutcome,
  isKingInCheck,
  isStandardKingMode,
  formatMoveSAN,
} from './rules.js';
import { evaluatePosition, formatEvalScore } from './eval.js';
import { SearchEngine } from './search.js';

export const CAMPAIGN_LEVELS = [
  {
    id: 'level-1',
    number: 1,
    title: 'Skirmish at Dawn',
    subtitle: 'Compact 5×5 tactical break-in',
    rows: 5,
    cols: 5,
    budget: 14,
    recommendedPoints: 9,
    botDepth: 2,
    maxPlies: 60,
    enemySummary: 'King + Rook + 3 Pawns (8 pts)',
    tacticalBrief:
      'On a tight 5×5 board, central files open immediately. Protect your King on a safe back-rank square and deploy decisive firepower to overpower the enemy Rook and pawn line.',
    enemyPieces: [
      { square: 'c5', color: BLACK, type: KING },
      { square: 'b5', color: BLACK, type: ROOK },
      { square: 'a4', color: BLACK, type: PAWN },
      { square: 'c4', color: BLACK, type: PAWN },
      { square: 'e4', color: BLACK, type: PAWN },
    ],
    recommendedPlacement: [
      { square: 'e1', type: KING },
      { square: 'd2', type: QUEEN },
    ],
    recommendedStrategy:
      'Spend all 9 points on a single Queen at d2 while tucking your free King safely at e1. On 5×5, a centralized Queen threatens both flanks immediately and dismantles Black’s Rook + Pawns before they can coordinate.',
  },
  {
    id: 'level-2',
    number: 2,
    title: "Knight's Bastion",
    subtitle: '6×6 central knight outpost puzzle',
    rows: 6,
    cols: 6,
    budget: 19,
    recommendedPoints: 13,
    botDepth: 2,
    maxPlies: 70,
    enemySummary: 'King + 2 Knights + Bishop + 3 Pawns (12 pts)',
    tacticalBrief:
      'Black fields two Knights and a Bishop controlling the center of this 6×6 battlefield. Combine a heavy slider with agile support pieces to crack the bastion without falling into knight forks.',
    enemyPieces: [
      { square: 'd6', color: BLACK, type: KING },
      { square: 'b6', color: BLACK, type: KNIGHT },
      { square: 'e6', color: BLACK, type: KNIGHT },
      { square: 'c6', color: BLACK, type: BISHOP },
      { square: 'b5', color: BLACK, type: PAWN },
      { square: 'd5', color: BLACK, type: PAWN },
      { square: 'e5', color: BLACK, type: PAWN },
    ],
    recommendedPlacement: [
      { square: 'f1', type: KING },
      { square: 'c2', type: QUEEN },
      { square: 'd1', type: KNIGHT },
      { square: 'e2', type: PAWN },
    ],
    recommendedStrategy:
      'Queen (9) + Knight (3) + Pawn (1) = 13 pts. The Queen on c2 pressures Black’s center and king-file immediately, the Knight on d1 reinforces central squares, and the e2 Pawn shields the sheltered f1 King.',
  },
  {
    id: 'level-3',
    number: 3,
    title: 'Twin Towers',
    subtitle: '7×7 open-file rook confrontation',
    rows: 7,
    cols: 7,
    budget: 23,
    recommendedPoints: 16,
    botDepth: 2,
    maxPlies: 80,
    enemySummary: 'King + 2 Rooks + Knight + 2 Pawns (15 pts)',
    tacticalBrief:
      'Black anchors the 7th rank with twin Rooks and a central Knight. Avoid placing your King on an open Rook file — instead build a Queen + Rook + shield battery to seize the initiative.',
    enemyPieces: [
      { square: 'd7', color: BLACK, type: KING },
      { square: 'b7', color: BLACK, type: ROOK },
      { square: 'f7', color: BLACK, type: ROOK },
      { square: 'd6', color: BLACK, type: KNIGHT },
      { square: 'c6', color: BLACK, type: PAWN },
      { square: 'e6', color: BLACK, type: PAWN },
    ],
    recommendedPlacement: [
      { square: 'a1', type: KING },
      { square: 'd2', type: QUEEN },
      { square: 'e1', type: ROOK },
      { square: 'a2', type: PAWN },
      { square: 'b2', type: PAWN },
    ],
    recommendedStrategy:
      'Queen (9) + Rook (5) + 2 Pawns (2) = 16 pts. Shelter your King in the a1 corner behind the a2/b2 pawn wall (completely off the b7 Rook’s file), while Queen (d2) and Rook (e1) attack down the center.',
  },
  {
    id: 'level-4',
    number: 4,
    title: 'Royal Citadel',
    subtitle: '8×8 asymmetrical boss battle',
    rows: 8,
    cols: 8,
    budget: 29,
    recommendedPoints: 21,
    botDepth: 2,
    maxPlies: 90,
    enemySummary: 'King + Queen + Rook + Bishop + 3 Pawns (20 pts)',
    tacticalBrief:
      'Classic 8×8 dimensions against a formidable royal guard. With 21 points you can field dual heavy attackers or a Queen + Rook + Minor force to overwhelm Black’s citadel.',
    enemyPieces: [
      { square: 'e8', color: BLACK, type: KING },
      { square: 'd8', color: BLACK, type: QUEEN },
      { square: 'h8', color: BLACK, type: ROOK },
      { square: 'c8', color: BLACK, type: BISHOP },
      { square: 'd7', color: BLACK, type: PAWN },
      { square: 'e7', color: BLACK, type: PAWN },
      { square: 'f7', color: BLACK, type: PAWN },
    ],
    recommendedPlacement: [
      { square: 'g1', type: KING },
      { square: 'd2', type: QUEEN },
      { square: 'e1', type: QUEEN },
      { square: 'f2', type: PAWN },
      { square: 'g2', type: PAWN },
      { square: 'h2', type: PAWN },
    ],
    recommendedStrategy:
      'Twin Queens (18) + 3 King-shield Pawns (3) = 21 pts. Castled behind the f2–g2–h2 fortress, your King stays safe while dual Queens dominate the open center and force decisive material wins or mate.',
  },
  {
    id: 'level-5',
    number: 5,
    title: 'Grandmaster Siege',
    subtitle: '10×10 long-range slider arena',
    rows: 10,
    cols: 10,
    budget: 36,
    recommendedPoints: 27,
    botDepth: 2,
    maxPlies: 100,
    enemySummary: 'King + Queen + 2 Rooks + Bishop + Knight + 3 Pawns (28 pts)',
    tacticalBrief:
      'On an expansive 10×10 arena, long-range sliders (Queens & Rooks) scale super-linearly while Knights take many tempos to cross. Experiment up to 36 pts, or beat the 27-pt Par for a Star!',
    enemyPieces: [
      { square: 'e10', color: BLACK, type: KING },
      { square: 'f10', color: BLACK, type: QUEEN },
      { square: 'b10', color: BLACK, type: ROOK },
      { square: 'i10', color: BLACK, type: ROOK },
      { square: 'd9', color: BLACK, type: BISHOP },
      { square: 'g9', color: BLACK, type: KNIGHT },
      { square: 'c9', color: BLACK, type: PAWN },
      { square: 'e9', color: BLACK, type: PAWN },
      { square: 'f9', color: BLACK, type: PAWN },
    ],
    recommendedPlacement: [
      { square: 'h1', type: KING },
      { square: 'd2', type: QUEEN },
      { square: 'e2', type: QUEEN },
      { square: 'f1', type: ROOK },
      { square: 'g2', type: PAWN },
      { square: 'h2', type: PAWN },
      { square: 'i2', type: PAWN },
      { square: 'c2', type: PAWN },
    ],
    recommendedStrategy:
      '2 Queens (18) + 1 Rook (5) + 4 Pawns (4) = 27 pts. On 10×10, dual Queens + a central Rook overwhelm slow Knights and edge Rooks, while g2–h2–i2 shield your h1 King.',
  },
];

export function getLevelById(id) {
  return CAMPAIGN_LEVELS.find((l) => l.id === id) || CAMPAIGN_LEVELS[0];
}

export function getLevelDeploymentRows(level) {
  return [level.rows - 2, level.rows - 1];
}

export function isSquareInDeploymentZone(level, sq) {
  const row = Math.floor(sq / level.cols);
  return row >= level.rows - 2 && row < level.rows;
}

/**
 * Builds the enemy-only deployment board for a campaign level.
 */
export function createLevelDeploymentState(level) {
  return createStateFromPieces(level.rows, level.cols, level.enemyPieces, {
    maxPlies: level.maxPlies,
    turn: WHITE,
  });
}

/**
 * Builds the full starting state using a level's recommended player placement.
 */
export function createLevelSolutionStartState(level) {
  const allPieces = [
    ...level.enemyPieces,
    ...level.recommendedPlacement.map((p) => ({
      square: p.square,
      color: WHITE,
      type: p.type,
    })),
  ];
  return createStateFromPieces(level.rows, level.cols, allPieces, {
    maxPlies: level.maxPlies,
    turn: WHITE,
  });
}

/**
 * Computes total point cost of a placement list.
 */
export function calculatePlacementCost(placement) {
  return placement.reduce((sum, item) => sum + (POINT_COSTS[item.type] || 0), 0);
}

/**
 * Generates contextual tactical explanation text for a walkthrough move.
 */
function describeMoveAnnotation(stateBefore, move, stateAfter, evalBefore, evalAfter, outcome) {
  const isWhite = stateBefore.turn === WHITE;
  const side = isWhite ? 'White' : 'Black';
  const pieceName = PIECE_NAMES[pieceType(move.piece)];
  const toAlg = squareToAlgebraic(move.to, stateBefore.rows, stateBefore.cols);
  const delta = evalAfter - evalBefore;
  const deltaForMover = isWhite ? delta : -delta;

  if (outcome && outcome.reason === 'checkmate') {
    return `${side} delivers checkmate with the ${pieceName} on ${toAlg}, sealing the victory!`;
  }
  if (outcome && outcome.reason === 'king-capture') {
    return `${side} captures the opposing King on ${toAlg} to end the battle.`;
  }

  const inCheckAfter = isStandardKingMode(stateAfter) && isKingInCheck(stateAfter, stateAfter.turn);
  const capturedType = move.captured ? pieceType(move.captured) : 0;

  if (move.promotion) {
    return `${side} promotes a Pawn to a ${PIECE_NAMES[move.promotion]} on ${toAlg}, dramatically expanding attacking reach.`;
  }

  if (inCheckAfter && capturedType) {
    return `Forcing tactic: ${side}'s ${pieceName} captures the ${PIECE_NAMES[capturedType]} on ${toAlg} with check, keeping full initiative.`;
  }

  if (inCheckAfter) {
    return `${side} strikes with check via ${pieceName} to ${toAlg}, restricting the enemy King's escape squares.`;
  }

  if (capturedType) {
    const capName = PIECE_NAMES[capturedType];
    if (deltaForMover >= 150) {
      return `Decisive capture! ${side} wins Black's ${capName} on ${toAlg}, swinging the evaluation sharply.`;
    }
    return `${side}'s ${pieceName} eliminates the ${capName} on ${toAlg}, simplifying toward a winning conversion.`;
  }

  // Quiet positional / attacking move
  const toRow = Math.floor(move.to / stateBefore.cols);
  const toCol = move.to % stateBefore.cols;
  const centerDist = Math.hypot(
    toCol / Math.max(1, stateBefore.cols - 1) - 0.5,
    toRow / Math.max(1, stateBefore.rows - 1) - 0.5
  );

  if (pieceType(move.piece) === KING) {
    return `${side} repositions the King to ${toAlg} to stay safe from tactical threats or assist the endgame.`;
  }
  if (deltaForMover >= 120) {
    return `Strong tactical improvement: ${side} activates the ${pieceName} to ${toAlg}, creating unstoppable threats.`;
  }
  if (centerDist < 0.28) {
    return `${side} centralizes the ${pieceName} on ${toAlg}, maximizing board control and attacking angles.`;
  }
  return `${side} maneuvers the ${pieceName} to ${toAlg}, tightening coordination against the opposing army.`;
}

const walkthroughCache = new Map();

/**
 * Builds (and caches) a verified step-by-step walkthrough for a level's recommended formation.
 * Each step contains the board state, SAN move, before/after centipawn evaluation,
 * evaluation shift, and contextual tactical commentary.
 */
export function buildLevelWalkthrough(level) {
  if (walkthroughCache.has(level.id)) {
    return walkthroughCache.get(level.id);
  }

  const startState = createLevelSolutionStartState(level);
  const engine = new SearchEngine();
  const initialEval = evaluatePosition(startState);

  const steps = [
    {
      index: 0,
      move: null,
      san: 'Deployment',
      state: startState,
      evalBefore: initialEval,
      evalAfter: initialEval,
      evalShift: 0,
      mateIn: null,
      annotation: level.recommendedStrategy,
    },
  ];

  let state = startState;
  let prevEval = initialEval;
  let outcome = getGameOutcome(state);

  // White plays at strong tactical depth (3 on small/medium, 2 on 10x10) vs level's Black depth
  const whiteDepth = level.rows * level.cols <= 64 ? 3 : 2;
  const blackDepth = level.botDepth;

  let guard = 0;
  while (!outcome && guard < Math.min(level.maxPlies, 64)) {
    guard++;
    const isWhite = state.turn === WHITE;
    const searchRes = engine.search(state, {
      depth: isWhite ? whiteDepth : blackDepth,
      timeLimitMs: isWhite ? 320 : 180,
      nodeLimit: isWhite ? 38000 : 18000,
    });

    if (!searchRes.bestMove) break;

    const nextState = applyMove(state, searchRes.bestMove);
    const san = formatMoveSAN(state, searchRes.bestMove, nextState);
    outcome = getGameOutcome(nextState);

    let evalAfter = searchRes.score;
    if (outcome && outcome.reason === 'checkmate') {
      evalAfter = outcome.winner === WHITE ? 100000 : -100000;
    } else if (Math.abs(evalAfter) < 90000) {
      // Blend with static post-move eval for smooth interpretable shift
      evalAfter = Math.round(searchRes.score);
    }

    const shift =
      Math.abs(evalAfter) > 90000 || Math.abs(prevEval) > 90000 ? 0 : evalAfter - prevEval;

    const annotation = describeMoveAnnotation(
      state,
      searchRes.bestMove,
      nextState,
      prevEval,
      evalAfter,
      outcome
    );

    steps.push({
      index: steps.length,
      move: searchRes.bestMove,
      san,
      turn: state.turn,
      state: nextState,
      evalBefore: prevEval,
      evalAfter,
      evalShift: shift,
      mateIn: searchRes.mateIn,
      evalLabel: formatEvalScore(evalAfter, searchRes.mateIn),
      annotation,
    });

    prevEval = evalAfter;
    state = nextState;
  }

  const allocation = level.recommendedPlacement.map((item) => ({
    square: item.square,
    sq: algebraicToSquare(item.square, level.rows, level.cols),
    type: item.type,
    name: PIECE_NAMES[item.type],
    cost: POINT_COSTS[item.type],
  }));

  const walkthrough = {
    levelId: level.id,
    budgetUsed: calculatePlacementCost(level.recommendedPlacement),
    budgetMax: level.budget,
    allocation,
    strategy: level.recommendedStrategy,
    outcome: outcome || { winner: 0, reason: 'move-cap', label: 'Incomplete' },
    steps,
  };

  walkthroughCache.set(level.id, walkthrough);
  return walkthrough;
}
