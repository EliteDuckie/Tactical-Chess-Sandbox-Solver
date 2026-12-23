/**
 * Material + parametric N x M positional evaluation function.
 * Always returns centipawns from White's perspective (+ favors White, - favors Black).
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
  MATERIAL_VALUES,
  pieceType,
} from './constants.js';

// Reusable scratch buffers (zero heap allocation inside search leaves)
const wPawnCountCol = new Int8Array(12);
const bPawnCountCol = new Int8Array(12);
const wBottomPawnRow = new Int8Array(12);
const bTopPawnRow = new Int8Array(12);

/**
 * Evaluates a board position statically in centipawns (White's perspective).
 * Adapts piece-square heuristics dynamically to arbitrary N x M dimensions.
 *
 * @param {object} state
 * @returns {number}
 */
export function evaluatePosition(state) {
  const { rows, cols, squares } = state;
  const maxR = Math.max(1, rows - 1);
  const maxC = Math.max(1, cols - 1);

  for (let c = 0; c < cols; c++) {
    wPawnCountCol[c] = 0;
    bPawnCountCol[c] = 0;
    wBottomPawnRow[c] = -1;
    bTopPawnRow[c] = rows;
  }

  let wMaterial = 0;
  let bMaterial = 0;
  let wBishops = 0;
  let bBishops = 0;
  let wKings = 0;
  let bKings = 0;
  let wKingRow = -1;
  let wKingCol = -1;
  let bKingRow = -1;
  let bKingCol = -1;
  let wPos = 0;
  let bPos = 0;

  // First pass: material, pawn column stats, king locations, piece centralization
  for (let sq = 0; sq < squares.length; sq++) {
    const p = squares[sq];
    if (p === EMPTY) continue;

    const r = Math.floor(sq / cols);
    const c = sq % cols;
    const isWhite = p > 0;
    const type = isWhite ? p : -p;

    // Normalized coordinates in [0, 1]
    const u = c / maxC;
    const progress = isWhite ? (maxR - r) / maxR : r / maxR; // 0 = home rank, 1 = promotion rank
    const centerDist = Math.hypot(u - 0.5, progress - 0.5); // 0 at center, ~0.707 at corners

    if (isWhite) {
      if (type !== KING) wMaterial += MATERIAL_VALUES[type];
      else {
        wKings++;
        wKingRow = r;
        wKingCol = c;
      }
    } else {
      if (type !== KING) bMaterial += MATERIAL_VALUES[type];
      else {
        bKings++;
        bKingRow = r;
        bKingCol = c;
      }
    }

    let bonus = 0;
    if (type === PAWN) {
      if (isWhite) {
        wPawnCountCol[c]++;
        if (r > wBottomPawnRow[c]) wBottomPawnRow[c] = r;
      } else {
        bPawnCountCol[c]++;
        if (r < bTopPawnRow[c]) bTopPawnRow[c] = r;
      }
      // Reward advancement (accelerates near promotion) and central files
      const centerFile = 1 - Math.abs(u - 0.5) * 2; // 1 in center, 0 on edges
      bonus = Math.round(progress * progress * 68 + centerFile * 14);
    } else if (type === KNIGHT) {
      // Knights strongly love the center and dislike corners/rims
      bonus = Math.round((0.46 - centerDist) * 78 + progress * 10);
    } else if (type === BISHOP) {
      if (isWhite) wBishops++;
      else bBishops++;
      bonus = Math.round((0.44 - centerDist) * 52 + progress * 8);
    } else if (type === ROOK) {
      // Rooks love 7th-rank equivalent and slight centrality
      const rankBonus = progress >= 0.72 && progress < 0.99 ? 24 : 0;
      const fileCenter = (1 - Math.abs(u - 0.5) * 2) * 10;
      bonus = Math.round(rankBonus + fileCenter);
    } else if (type === QUEEN) {
      // Mild centralization, avoid premature edge trapping
      bonus = Math.round((0.45 - centerDist) * 32 + progress * 6);
    }

    if (isWhite) wPos += bonus;
    else bPos += bonus;
  }

  // Bishop pair bonus
  if (wBishops >= 2) wPos += 28;
  if (bBishops >= 2) bPos += 28;

  // Second pass: passed pawns, doubled pawns, rook open files
  for (let sq = 0; sq < squares.length; sq++) {
    const p = squares[sq];
    if (p === EMPTY) continue;
    const isWhite = p > 0;
    const type = isWhite ? p : -p;
    if (type !== PAWN && type !== ROOK) continue;

    const r = Math.floor(sq / cols);
    const c = sq % cols;

    if (type === PAWN) {
      const progress = isWhite ? (maxR - r) / maxR : r / maxR;
      if (isWhite) {
        if (wPawnCountCol[c] > 1) wPos -= 12;
        const leftOk = c === 0 || bTopPawnRow[c - 1] >= r;
        const midOk = bTopPawnRow[c] >= r;
        const rightOk = c === cols - 1 || bTopPawnRow[c + 1] >= r;
        if (leftOk && midOk && rightOk) {
          wPos += Math.round(18 + progress * progress * 85);
        }
      } else {
        if (bPawnCountCol[c] > 1) bPos -= 12;
        const leftOk = c === 0 || wBottomPawnRow[c - 1] <= r;
        const midOk = wBottomPawnRow[c] <= r;
        const rightOk = c === cols - 1 || wBottomPawnRow[c + 1] <= r;
        if (leftOk && midOk && rightOk) {
          bPos += Math.round(18 + progress * progress * 85);
        }
      }
    } else if (type === ROOK) {
      if (isWhite) {
        if (wPawnCountCol[c] === 0) {
          wPos += bPawnCountCol[c] === 0 ? 20 : 11;
        }
      } else {
        if (bPawnCountCol[c] === 0) {
          bPos += wPawnCountCol[c] === 0 ? 20 : 11;
        }
      }
    }
  }

  // Endgame interpolation factor (0 = opening/middlegame, 1 = pure endgame)
  const totalNonKing = wMaterial + bMaterial;
  const endgame = Math.max(0, Math.min(1, 1 - totalNonKing / 2600));

  // King safety (opening) vs centralization (endgame) + mating mop-up
  if (wKings === 1) {
    const wu = wKingCol / maxC;
    const wv = (maxR - wKingRow) / maxR;
    const wCenterDist = Math.hypot(wu - 0.5, wv - 0.5);
    // Opening: stay back and away from dead center; Endgame: centralize
    const openSafety = Math.round((wCenterDist - 0.3) * 48 - wv * 42);
    const endActivity = Math.round((0.5 - wCenterDist) * 65);
    let pawnShield = 0;
    if (endgame < 0.7 && wKingRow > 0) {
      const shieldRow = wKingRow - 1;
      for (let dc = -1; dc <= 1; dc++) {
        const sc = wKingCol + dc;
        if (sc >= 0 && sc < cols && squares[shieldRow * cols + sc] === PAWN) {
          pawnShield += 14;
        }
      }
    }
    wPos += Math.round(openSafety * (1 - endgame) + endActivity * endgame + pawnShield * (1 - endgame));
  }

  if (bKings === 1) {
    const bu = bKingCol / maxC;
    const bv = bKingRow / maxR;
    const bCenterDist = Math.hypot(bu - 0.5, bv - 0.5);
    const openSafety = Math.round((bCenterDist - 0.3) * 48 - bv * 42);
    const endActivity = Math.round((0.5 - bCenterDist) * 65);
    let pawnShield = 0;
    if (endgame < 0.7 && bKingRow < rows - 1) {
      const shieldRow = bKingRow + 1;
      for (let dc = -1; dc <= 1; dc++) {
        const sc = bKingCol + dc;
        if (sc >= 0 && sc < cols && squares[shieldRow * cols + sc] === -PAWN) {
          pawnShield += 14;
        }
      }
    }
    bPos += Math.round(openSafety * (1 - endgame) + endActivity * endgame + pawnShield * (1 - endgame));
  }

  // Endgame mop-up: drive lone enemy King to corner/edge & bring own King close to force mate
  const matDiff = wMaterial - bMaterial;
  if (wKings === 1 && bKings === 1) {
    const kingDist = Math.abs(wKingRow - bKingRow) + Math.abs(wKingCol - bKingCol);
    const maxDist = rows + cols - 2;
    const midR = (rows - 1) / 2;
    const midC = (cols - 1) / 2;
    if (matDiff >= 250 && (bMaterial <= 500 || endgame >= 0.45)) {
      const bEdgeDist = Math.min(bKingRow, rows - 1 - bKingRow, bKingCol, cols - 1 - bKingCol);
      const maxEdge = Math.floor(Math.min(rows, cols) / 2);
      const bCenterDist = Math.abs(bKingRow - midR) + Math.abs(bKingCol - midC);
      wPos += Math.round((maxEdge - bEdgeDist) * 28 + bCenterDist * 22 + (maxDist - kingDist) * 22);
    } else if (matDiff <= -250 && (wMaterial <= 500 || endgame >= 0.45)) {
      const wEdgeDist = Math.min(wKingRow, rows - 1 - wKingRow, wKingCol, cols - 1 - wKingCol);
      const maxEdge = Math.floor(Math.min(rows, cols) / 2);
      const wCenterDist = Math.abs(wKingRow - midR) + Math.abs(wKingCol - midC);
      bPos += Math.round((maxEdge - wEdgeDist) * 28 + wCenterDist * 22 + (maxDist - kingDist) * 22);
    }
  } else {
    // Custom army fallback: if one side has a King and the other doesn't, value King survival highly
    if (wKings > 0 && bKings === 0) {
      wMaterial += wKings * 400;
    } else if (bKings > 0 && wKings === 0) {
      bMaterial += bKings * 400;
    }
  }

  // Small tempo bonus for side to move
  const tempo = state.turn === WHITE ? 10 : -10;

  return wMaterial - bMaterial + (wPos - bPos) + tempo;
}

/**
 * Formats a centipawn or mate score into a compact human-readable string (e.g. "+2.4", "M3").
 */
export function formatEvalScore(scoreCp, mateIn = null) {
  if (mateIn !== null && mateIn !== undefined) {
    if (mateIn > 0) return `M${mateIn}`;
    if (mateIn < 0) return `-M${Math.abs(mateIn)}`;
  }
  const pawns = scoreCp / 100;
  const sign = pawns > 0.04 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

/**
 * Maps a centipawn score to a 0..100 White advantage percentage for the evaluation bar.
 */
export function evalToWhitePercent(scoreCp, mateIn = null) {
  if (mateIn !== null && mateIn !== undefined) {
    return mateIn > 0 ? 100 : 0;
  }
  // Smooth sigmoid-like curve: +/- 450cp maps near 88%/12%
  const normalized = Math.tanh(scoreCp / 480);
  return Math.max(2, Math.min(98, 50 + normalized * 48));
}

export function scoreMaterialBalance(state) {
  let diff = 0;
  for (let i = 0; i < state.squares.length; i++) {
    const p = state.squares[i];
    if (p === EMPTY) continue;
    const t = pieceType(p);
    if (t === KING) continue;
    diff += p > 0 ? MATERIAL_VALUES[t] : -MATERIAL_VALUES[t];
  }
  return diff;
}
