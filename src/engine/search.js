/**
 * Negamax Alpha-Beta search with iterative deepening, move ordering (TT/PV, MVV-LVA,
 * promotions, killer moves, history heuristic), quiescence search, transposition table,
 * and configurable time/node safety limits.
 */

import {
  WHITE,
  EMPTY,
  PAWN,
  QUEEN,
  KING,
  MATERIAL_VALUES,
  MATE_SCORE,
  MATE_THRESHOLD,
  pieceType,
  makePiece,
} from './constants.js';
import { cloneState, countPieces } from './board.js';
import {
  generateLegalMoves,
  makeMove,
  unmakeMove,
  isStandardKingMode,
  isKingInCheck,
  isInsufficientMaterial,
} from './rules.js';
import { evaluatePosition } from './eval.js';
import { hashKey } from './zobrist.js';

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;
const TT_SIZE = 1 << 15; // 32768 slots
const TT_MASK = TT_SIZE - 1;
const MAX_SEARCH_PLY = 64;

function encodeMoveKey(move) {
  if (!move) return 0;
  return (move.from << 11) | (move.to << 3) | (move.promotion & 7);
}

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Reusable search context with transposition table, killers, and history heuristics.
 */
export class SearchEngine {
  constructor() {
    this.ttHi = new Int32Array(TT_SIZE);
    this.ttLo = new Int32Array(TT_SIZE);
    this.ttDepth = new Int8Array(TT_SIZE);
    this.ttFlag = new Uint8Array(TT_SIZE);
    this.ttScore = new Int32Array(TT_SIZE);
    this.ttMove = new Int32Array(TT_SIZE);
    this.ttGen = new Uint16Array(TT_SIZE);
    this.generation = 1;

    this.killers1 = new Int32Array(MAX_SEARCH_PLY);
    this.killers2 = new Int32Array(MAX_SEARCH_PLY);
    this.history = new Int32Array(144 * 144);
  }

  clearTables() {
    this.generation = (this.generation + 1) & 0xffff;
    if (this.generation === 0) {
      this.ttGen.fill(0);
      this.generation = 1;
    }
    this.killers1.fill(0);
    this.killers2.fill(0);
    this.history.fill(0);
  }

  probeTT(hi, lo, depth, alpha, beta, ply) {
    const idx = hi & TT_MASK;
    if (this.ttGen[idx] !== this.generation) return null;
    if (this.ttHi[idx] !== hi || this.ttLo[idx] !== lo) return null;

    const ttMoveKey = this.ttMove[idx];
    if (this.ttDepth[idx] >= depth) {
      let score = this.ttScore[idx];
      if (score > MATE_THRESHOLD) score -= ply;
      else if (score < -MATE_THRESHOLD) score += ply;

      const flag = this.ttFlag[idx];
      if (flag === TT_EXACT) return { hit: true, score, moveKey: ttMoveKey };
      if (flag === TT_LOWER && score >= beta) return { hit: true, score, moveKey: ttMoveKey };
      if (flag === TT_UPPER && score <= alpha) return { hit: true, score, moveKey: ttMoveKey };
    }
    return { hit: false, score: 0, moveKey: ttMoveKey };
  }

  storeTT(hi, lo, depth, score, flag, moveKey, ply) {
    const idx = hi & TT_MASK;
    if (this.ttGen[idx] === this.generation && this.ttDepth[idx] > depth && flag !== TT_EXACT) {
      return;
    }
    let storedScore = score;
    if (storedScore > MATE_THRESHOLD) storedScore += ply;
    else if (storedScore < -MATE_THRESHOLD) storedScore -= ply;

    this.ttHi[idx] = hi;
    this.ttLo[idx] = lo;
    this.ttDepth[idx] = depth;
    this.ttFlag[idx] = flag;
    this.ttScore[idx] = storedScore;
    this.ttMove[idx] = moveKey;
    this.ttGen[idx] = this.generation;
  }

  orderMoves(moves, ttMoveKey, ply) {
    const k1 = ply < MAX_SEARCH_PLY ? this.killers1[ply] : 0;
    const k2 = ply < MAX_SEARCH_PLY ? this.killers2[ply] : 0;
    const scores = new Int32Array(moves.length);

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const key = encodeMoveKey(m);
      if (key === ttMoveKey) {
        scores[i] = 2000000;
      } else if (m.captured !== EMPTY) {
        const victim = MATERIAL_VALUES[pieceType(m.captured)];
        const attacker = MATERIAL_VALUES[pieceType(m.piece)];
        // MVV-LVA: prioritize capturing high-value targets with low-value attackers
        scores[i] = 1000000 + victim * 16 - attacker;
      } else if (m.promotion) {
        scores[i] = 900000 + MATERIAL_VALUES[m.promotion];
      } else if (key === k1) {
        scores[i] = 800000;
      } else if (key === k2) {
        scores[i] = 750000;
      } else {
        scores[i] = this.history[m.from * 144 + m.to];
      }
    }

    // Simple insertion sort is faster than Array.prototype.sort for small chess move lists
    for (let i = 1; i < moves.length; i++) {
      const s = scores[i];
      const mv = moves[i];
      let j = i - 1;
      while (j >= 0 && scores[j] < s) {
        scores[j + 1] = scores[j];
        moves[j + 1] = moves[j];
        j--;
      }
      scores[j + 1] = s;
      moves[j + 1] = mv;
    }
  }

  /**
   * Searches for the best move from `rootState`.
   * Always returns score normalized to White's perspective.
   *
   * @param {object} rootState
   * @param {object} [options]
   */
  search(rootState, options = {}) {
    const maxDepth = Math.max(1, Math.min(8, options.depth ?? 3));
    const timeLimitMs = options.timeLimitMs ?? 1500;
    const nodeLimit = options.nodeLimit ?? 150000;
    const usePruning = options.usePruning !== false;
    const useQuiescence = options.useQuiescence !== false;
    const useTT = options.useTT !== false;
    const useIterativeDeepening = options.iterativeDeepening !== false && usePruning;
    const drawScore = options.drawScore ?? 0;

    const state = cloneState(rootState);
    const startTime = nowMs();
    const deadline = timeLimitMs > 0 ? startTime + timeLimitMs : Infinity;

    const legalRootMoves = generateLegalMoves(state);
    if (legalRootMoves.length === 0) {
      const staticEval = evaluatePosition(state);
      return {
        bestMove: null,
        score: staticEval,
        mateIn: null,
        depthReached: 0,
        nodes: 0,
        cutoffs: 0,
        timeMs: 0,
        pv: [],
        aborted: false,
      };
    }

    // Immediate shortcut only if 1 legal move and no exact eval needed (still eval at depth 1)
    this.clearTables();

    const ctx = {
      nodes: 0,
      cutoffs: 0,
      aborted: false,
      deadline,
      nodeLimit,
      usePruning,
      useQuiescence,
      useTT,
      drawScore,
      enforceLimits: false, // Don't abort during depth 1 so we always have a sane move
      repCounts: new Map(state.positionCounts),
    };

    let bestMove = legalRootMoves[0];
    let bestScoreSide = 0;
    let depthReached = 0;
    let bestPV = [];

    const startDepth = useIterativeDeepening ? 1 : maxDepth;

    for (let d = startDepth; d <= maxDepth; d++) {
      ctx.enforceLimits = d > 1;
      const pvLine = [];
      const score = this._negamax(
        state,
        d,
        -MATE_SCORE - 1000,
        MATE_SCORE + 1000,
        0,
        ctx,
        pvLine
      );

      if (ctx.aborted && d > 1) {
        break;
      }

      depthReached = d;
      bestScoreSide = score;
      if (pvLine.length > 0) {
        bestMove = pvLine[0];
        bestPV = pvLine;
      }

      // Stop early if forced mate found within search horizon
      if (Math.abs(score) > MATE_THRESHOLD) {
        break;
      }

      // If we've already used > 60% of the time budget, skip next deeper iteration
      if (timeLimitMs > 0 && nowMs() - startTime > timeLimitMs * 0.62) {
        break;
      }
    }

    // Normalize score to White's perspective
    const scoreWhite = state.turn === WHITE ? bestScoreSide : -bestScoreSide;
    let mateIn = null;
    if (Math.abs(scoreWhite) > MATE_THRESHOLD) {
      const pliesToMate = MATE_SCORE - Math.abs(scoreWhite);
      const movesToMate = Math.max(1, Math.ceil(pliesToMate / 2));
      mateIn = scoreWhite > 0 ? movesToMate : -movesToMate;
    }

    return {
      bestMove,
      score: scoreWhite,
      mateIn,
      depthReached,
      nodes: ctx.nodes,
      cutoffs: ctx.cutoffs,
      timeMs: Math.max(1, Math.round(nowMs() - startTime)),
      pv: bestPV,
      aborted: ctx.aborted,
    };
  }

  _checkTerminal(state, ply, ctx) {
    // Check king-capture & elimination terminal conditions rapidly
    let wTotal = 0;
    let bTotal = 0;
    let wKings = 0;
    let bKings = 0;
    const { squares } = state;
    const wK = makePiece(WHITE, KING);
    const bK = -wK;

    for (let i = 0; i < squares.length; i++) {
      const p = squares[i];
      if (p > 0) {
        wTotal++;
        if (p === wK) wKings++;
      } else if (p < 0) {
        bTotal++;
        if (p === bK) bKings++;
      }
    }

    if (state.initialKings.w > 0 && wKings === 0) {
      if (state.initialKings.b > 0 && bKings === 0) return { done: true, score: ctx.drawScore };
      const sideScore = state.turn === WHITE ? -(MATE_SCORE - ply) : MATE_SCORE - ply;
      return { done: true, score: sideScore };
    }
    if (state.initialKings.b > 0 && bKings === 0) {
      const sideScore = state.turn === WHITE ? MATE_SCORE - ply : -(MATE_SCORE - ply);
      return { done: true, score: sideScore };
    }
    if (wTotal === 0 && bTotal === 0) return { done: true, score: ctx.drawScore };
    if (wTotal === 0) {
      const sideScore = state.turn === WHITE ? -(MATE_SCORE - ply) : MATE_SCORE - ply;
      return { done: true, score: sideScore };
    }
    if (bTotal === 0) {
      const sideScore = state.turn === WHITE ? MATE_SCORE - ply : -(MATE_SCORE - ply);
      return { done: true, score: sideScore };
    }
    if (wKings === 1 && bKings === 1 && isInsufficientMaterial(state)) {
      return { done: true, score: ctx.drawScore };
    }
    if (state.ply >= state.maxPlies || state.halfMoveClock >= 100) {
      return { done: true, score: ctx.drawScore };
    }

    if (ply > 0) {
      const key = hashKey(state.hashHi, state.hashLo);
      if ((ctx.repCounts.get(key) || 0) >= 2) {
        return { done: true, score: ctx.drawScore };
      }
    }

    return { done: false, score: 0 };
  }

  _checkLimits(ctx) {
    if (!ctx.enforceLimits) return false;
    if (ctx.nodeLimit > 0 && ctx.nodes >= ctx.nodeLimit) {
      ctx.aborted = true;
      return true;
    }
    if ((ctx.nodes & 511) === 0 && nowMs() >= ctx.deadline) {
      ctx.aborted = true;
      return true;
    }
    return false;
  }

  _negamax(state, depth, alpha, beta, ply, ctx, pvOut) {
    ctx.nodes++;
    if (this._checkLimits(ctx)) return 0;

    const term = this._checkTerminal(state, ply, ctx);
    if (term.done) {
      pvOut.length = 0;
      return term.score;
    }

    const origAlpha = alpha;
    let ttMoveKey = 0;

    if (ctx.useTT && ctx.usePruning && ply > 0) {
      const tt = this.probeTT(state.hashHi, state.hashLo, depth, alpha, beta, ply);
      if (tt) {
        ttMoveKey = tt.moveKey;
        if (tt.hit) {
          pvOut.length = 0;
          return tt.score;
        }
      }
    } else if (ctx.useTT && ply === 0) {
      const tt = this.probeTT(state.hashHi, state.hashLo, 0, alpha, beta, ply);
      if (tt) ttMoveKey = tt.moveKey;
    }

    if (depth <= 0) {
      pvOut.length = 0;
      if (ctx.useQuiescence) {
        return this._quiesce(state, alpha, beta, ply, 0, ctx);
      }
      const ev = evaluatePosition(state);
      return state.turn === WHITE ? ev : -ev;
    }

    const moves = generateLegalMoves(state);
    if (moves.length === 0) {
      pvOut.length = 0;
      if (isStandardKingMode(state) && isKingInCheck(state, state.turn)) {
        return -(MATE_SCORE - ply);
      }
      return ctx.drawScore;
    }

    if (ctx.usePruning) {
      this.orderMoves(moves, ttMoveKey, ply);
    }

    let bestScore = -MATE_SCORE - 2000;
    let bestMove = moves[0];
    let bestChildPV = [];

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      const undo = makeMove(state, move);
      const key = hashKey(state.hashHi, state.hashLo);
      ctx.repCounts.set(key, (ctx.repCounts.get(key) || 0) + 1);

      const childPV = [];
      const score = -this._negamax(
        state,
        depth - 1,
        ctx.usePruning ? -beta : -MATE_SCORE - 1000,
        ctx.usePruning ? -alpha : MATE_SCORE + 1000,
        ply + 1,
        ctx,
        childPV
      );

      const cnt = ctx.repCounts.get(key) || 1;
      if (cnt <= 1) ctx.repCounts.delete(key);
      else ctx.repCounts.set(key, cnt - 1);
      unmakeMove(state, move, undo);

      if (ctx.aborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
        bestChildPV = childPV;
      }

      if (ctx.usePruning && score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          ctx.cutoffs++;
          // Update killer & history heuristics for quiet moves
          if (move.captured === EMPTY && !move.promotion && ply < MAX_SEARCH_PLY) {
            const mk = encodeMoveKey(move);
            if (this.killers1[ply] !== mk) {
              this.killers2[ply] = this.killers1[ply];
              this.killers1[ply] = mk;
            }
            const hIdx = move.from * 144 + move.to;
            this.history[hIdx] = Math.min(500000, this.history[hIdx] + depth * depth);
          }
          break;
        }
      }
    }

    pvOut.length = 0;
    pvOut.push(bestMove, ...bestChildPV);

    if (ctx.useTT && ctx.usePruning) {
      let flag = TT_EXACT;
      if (bestScore <= origAlpha) flag = TT_UPPER;
      else if (bestScore >= beta) flag = TT_LOWER;
      this.storeTT(state.hashHi, state.hashLo, depth, bestScore, flag, encodeMoveKey(bestMove), ply);
    }

    return bestScore;
  }

  _quiesce(state, alpha, beta, ply, qDepth, ctx) {
    ctx.nodes++;
    if (this._checkLimits(ctx)) return 0;

    const term = this._checkTerminal(state, ply, ctx);
    if (term.done) return term.score;

    const rawEval = evaluatePosition(state);
    const standPat = state.turn === WHITE ? rawEval : -rawEval;

    if (qDepth >= 4) return standPat;

    if (ctx.usePruning) {
      if (standPat >= beta) {
        ctx.cutoffs++;
        return beta;
      }
      if (standPat > alpha) {
        alpha = standPat;
      }
    }

    const captures = generateLegalMoves(state, { capturesOnly: true });
    if (captures.length === 0) return standPat;

    if (ctx.usePruning) {
      this.orderMoves(captures, 0, ply);
    }

    let best = standPat;
    for (let i = 0; i < captures.length; i++) {
      const move = captures[i];
      // Delta pruning for clearly hopeless captures (except promotions & king captures)
      if (ctx.usePruning && !move.promotion && pieceType(move.captured) !== KING) {
        const gain = MATERIAL_VALUES[pieceType(move.captured)] + 180;
        if (standPat + gain < alpha) continue;
      }

      const undo = makeMove(state, move);
      const score = -this._quiesce(state, -beta, -alpha, ply + 1, qDepth + 1, ctx);
      unmakeMove(state, move, undo);

      if (ctx.aborted) return 0;

      if (score > best) best = score;
      if (ctx.usePruning) {
        if (score >= beta) {
          ctx.cutoffs++;
          return beta;
        }
        if (score > alpha) alpha = score;
      }
    }

    return best;
  }
}

const defaultEngine = new SearchEngine();

/**
 * Convenience function using the shared SearchEngine instance.
 */
export function searchBestMove(state, options = {}) {
  return defaultEngine.search(state, options);
}
