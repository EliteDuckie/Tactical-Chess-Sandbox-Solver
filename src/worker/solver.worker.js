/**
 * Background Web Worker for the Bot vs. Bot Minimum-Points Solver.
 * Cooperatively yields between simulations so CANCEL_SOLVER is handled immediately
 * and live progress updates stream smoothly to the main thread.
 */

import { deserializeState, serializeState, listArmyPieces, countPieces } from '../engine/board.js';
import { WHITE, POINT_COSTS, PIECE_NAMES } from '../engine/constants.js';
import {
  createSolverSession,
  simulateBotMatch,
  outcomeMatchesTarget,
  extractPinnedWhitePieces,
  formatComposition,
} from '../engine/solver.js';

let activeSession = null;
let timerId = null;

function stopLoop() {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}

function serializeResult(result) {
  return {
    ...result,
    startState: result.startState ? serializeState(result.startState) : null,
    bestCloseAttempt: result.bestCloseAttempt
      ? {
          ...result.bestCloseAttempt,
          startState: serializeState(result.bestCloseAttempt.startState),
        }
      : null,
  };
}

function runNextTick() {
  if (!activeSession) return;
  try {
    const { done, progress, result } = activeSession.step();
    if (progress) {
      self.postMessage({ type: 'PROGRESS', payload: progress });
    }
    if (done) {
      activeSession = null;
      stopLoop();
      self.postMessage({ type: 'RESULT', payload: serializeResult(result) });
      return;
    }
    timerId = setTimeout(runNextTick, 0);
  } catch (err) {
    activeSession = null;
    stopLoop();
    self.postMessage({
      type: 'ERROR',
      payload: { message: err instanceof Error ? err.message : String(err) },
    });
  }
}

self.onmessage = (event) => {
  const { type, payload } = event.data || {};

  if (type === 'START_SOLVER') {
    stopLoop();
    if (activeSession) {
      activeSession.cancel();
      activeSession = null;
    }
    try {
      const baseState = deserializeState(payload.baseState);
      activeSession = createSolverSession(baseState, {
        target: payload.target,
        allowWinForDraw: payload.allowWinForDraw,
        startBudget: payload.startBudget ?? 1,
        maxBudget: payload.maxBudget,
        maxSimulations: payload.maxSimulations,
        whiteDepth: payload.whiteDepth,
        blackDepth: payload.blackDepth,
        maxPlies: payload.maxPlies,
        timePerMoveMs: payload.timePerMoveMs,
        nodeLimit: payload.nodeLimit,
        includeKing: payload.includeKing,
        allowedPieces: payload.allowedPieces,
        allowedStyles: payload.allowedStyles,
        keepPinnedWhite: payload.keepPinnedWhite,
      });
      timerId = setTimeout(runNextTick, 0);
    } catch (err) {
      self.postMessage({
        type: 'ERROR',
        payload: { message: err instanceof Error ? err.message : String(err) },
      });
    }
  } else if (type === 'TEST_PLACEMENT') {
    stopLoop();
    if (activeSession) {
      activeSession.cancel();
      activeSession = null;
    }
    try {
      const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const startState = deserializeState(payload.state);
      const target = payload.target || 'win';
      const allowWinForDraw = Boolean(payload.allowWinForDraw);
      const sim = simulateBotMatch(startState, {
        whiteDepth: payload.whiteDepth ?? 2,
        blackDepth: payload.blackDepth ?? 2,
        maxPlies: payload.maxPlies ?? 70,
        timePerMoveMs: payload.timePerMoveMs ?? 140,
        nodeLimit: payload.nodeLimit ?? 20000,
        target,
      });
      const elapsedMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt
      );
      const counts = countPieces(startState);
      const pinned = extractPinnedWhitePieces(startState);
      const compLabel = formatComposition(pinned.comp, pinned.hasKing);
      const matched = outcomeMatchesTarget(sim.outcome, target, allowWinForDraw);
      const placement = listArmyPieces(startState, WHITE).map((p) => ({
        type: p.type,
        name: PIECE_NAMES[p.type],
        square: p.square,
        cost: POINT_COSTS[p.type],
      }));
      const budgetRow = {
        budget: counts.wPoints,
        tested: 1,
        wins: sim.outcome.winner === WHITE ? 1 : 0,
        draws: sim.outcome.winner === 0 ? 1 : 0,
        losses: sim.outcome.winner !== WHITE && sim.outcome.winner !== 0 ? 1 : 0,
      };

      const result = {
        found: matched,
        cancelled: false,
        testedExactPlacement: true,
        target,
        minPoints: matched ? counts.wPoints : null,
        testedPoints: counts.wPoints,
        composition: compLabel,
        style: 'your-placement',
        placement,
        startState,
        moves: sim.moves,
        evaluations: sim.evaluations,
        outcome: sim.outcome,
        simulationsRun: 1,
        elapsedMs,
        testedBudgets: [budgetRow],
        bestCloseAttempt: {
          budget: counts.wPoints,
          composition: compLabel,
          style: 'your-placement',
          startState,
          moves: sim.moves,
          evaluations: sim.evaluations,
          outcome: sim.outcome,
          placement,
        },
      };

      self.postMessage({ type: 'RESULT', payload: serializeResult(result) });
    } catch (err) {
      self.postMessage({
        type: 'ERROR',
        payload: { message: err instanceof Error ? err.message : String(err) },
      });
    }
  } else if (type === 'CANCEL_SOLVER') {
    stopLoop();
    if (activeSession) {
      const partial = activeSession.cancel();
      activeSession = null;
      self.postMessage({ type: 'CANCELLED', payload: serializeResult(partial) });
    }
  }
};
