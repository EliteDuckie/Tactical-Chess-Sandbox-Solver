/**
 * Flexible N x M legal move generation, attack detection, fast make/unmake,
 * win/draw outcome rules (checkmate, stalemate, king-capture, elimination,
 * insufficient material, threefold repetition, move-cap), and SAN move formatting.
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
  CASTLE_WK,
  CASTLE_WQ,
  CASTLE_BK,
  CASTLE_BQ,
  PIECE_LETTERS,
  pieceType,
  pieceColor,
  makePiece,
} from './constants.js';
import {
  inBounds,
  sqIndex,
  squareToAlgebraic,
  fileLetter,
  cloneState,
  countPieces,
  findPieceSquare,
} from './board.js';
import {
  ZOBRIST_PIECE_HI,
  ZOBRIST_PIECE_LO,
  ZOBRIST_CASTLE_HI,
  ZOBRIST_CASTLE_LO,
  ZOBRIST_EP_HI,
  ZOBRIST_EP_LO,
  ZOBRIST_SIDE_HI,
  ZOBRIST_SIDE_LO,
  pieceHashIndex,
  hashKey,
} from './zobrist.js';

const KNIGHT_DELTAS = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];

const KING_DELTAS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

const BISHOP_DIRS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const ROOK_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];
const PROMO_TYPES = [QUEEN, ROOK, BISHOP, KNIGHT];

/**
 * Returns true if `sq` is attacked by any piece belonging to `byColor`.
 */
export function isSquareAttacked(state, sq, byColor) {
  const { rows, cols, squares } = state;
  const r = Math.floor(sq / cols);
  const c = sq % cols;

  // 1. Pawn attacks: a White pawn attacks upward (r-1), so a White attacker is at r+1.
  const pawnSrcRow = byColor === WHITE ? r + 1 : r - 1;
  const enemyPawn = makePiece(byColor, PAWN);
  if (pawnSrcRow >= 0 && pawnSrcRow < rows) {
    if (c - 1 >= 0 && squares[pawnSrcRow * cols + (c - 1)] === enemyPawn) return true;
    if (c + 1 < cols && squares[pawnSrcRow * cols + (c + 1)] === enemyPawn) return true;
  }

  // 2. Knight attacks
  const enemyKnight = makePiece(byColor, KNIGHT);
  for (let i = 0; i < 8; i++) {
    const nr = r + KNIGHT_DELTAS[i][0];
    const nc = c + KNIGHT_DELTAS[i][1];
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      if (squares[nr * cols + nc] === enemyKnight) return true;
    }
  }

  // 3. King attacks
  const enemyKing = makePiece(byColor, KING);
  for (let i = 0; i < 8; i++) {
    const kr = r + KING_DELTAS[i][0];
    const kc = c + KING_DELTAS[i][1];
    if (kr >= 0 && kr < rows && kc >= 0 && kc < cols) {
      if (squares[kr * cols + kc] === enemyKing) return true;
    }
  }

  // 4. Orthogonal sliders (Rook / Queen)
  const enemyRook = makePiece(byColor, ROOK);
  const enemyQueen = makePiece(byColor, QUEEN);
  for (let d = 0; d < 4; d++) {
    const dr = ROOK_DIRS[d][0];
    const dc = ROOK_DIRS[d][1];
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      const p = squares[nr * cols + nc];
      if (p !== EMPTY) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // 5. Diagonal sliders (Bishop / Queen)
  const enemyBishop = makePiece(byColor, BISHOP);
  for (let d = 0; d < 4; d++) {
    const dr = BISHOP_DIRS[d][0];
    const dc = BISHOP_DIRS[d][1];
    let nr = r + dr;
    let nc = c + dc;
    while (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      const p = squares[nr * cols + nc];
      if (p !== EMPTY) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

/**
 * Returns true if `color`'s King is present and attacked by the opponent.
 */
export function isKingInCheck(state, color) {
  const kingSq = findPieceSquare(state, color, KING);
  if (kingSq === -1) return false;
  return isSquareAttacked(state, kingSq, -color);
}

/**
 * True when both sides have exactly one King, enabling classic check/checkmate rules.
 * Otherwise, King-capture / Elimination fallback rules govern custom armies.
 */
export function isStandardKingMode(state) {
  let wKings = 0;
  let bKings = 0;
  const { squares } = state;
  const wK = makePiece(WHITE, KING);
  const bK = makePiece(BLACK, KING);
  for (let i = 0; i < squares.length; i++) {
    const p = squares[i];
    if (p === wK) wKings++;
    else if (p === bK) bKings++;
  }
  return wKings === 1 && bKings === 1;
}

/**
 * Generates all pseudo-legal moves for `state.turn` on any N x M board.
 * @param {object} state
 * @param {{ capturesOnly?: boolean }} [opts]
 */
export function generatePseudoLegalMoves(state, opts = {}) {
  const capturesOnly = Boolean(opts.capturesOnly);
  const { rows, cols, squares, turn, enPassantSq, castling } = state;
  const moves = [];
  const enemy = -turn;
  const pawnDir = turn === WHITE ? -1 : 1;
  const pawnStartRow = turn === WHITE ? rows - 2 : 1;
  const pawnPromoRow = turn === WHITE ? 0 : rows - 1;
  const allowDoublePush = rows >= 6;

  for (let sq = 0; sq < squares.length; sq++) {
    const piece = squares[sq];
    if (pieceColor(piece) !== turn) continue;
    const type = pieceType(piece);
    const r = Math.floor(sq / cols);
    const c = sq % cols;

    if (type === PAWN) {
      const nr = r + pawnDir;
      if (nr >= 0 && nr < rows) {
        // Forward single push
        const fwdSq = nr * cols + c;
        if (squares[fwdSq] === EMPTY) {
          if (nr === pawnPromoRow) {
            for (const promo of PROMO_TYPES) {
              moves.push({
                from: sq,
                to: fwdSq,
                piece,
                captured: EMPTY,
                promotion: promo,
                isEnPassant: false,
                isCastle: false,
                isDoublePush: false,
              });
            }
          } else if (!capturesOnly) {
            moves.push({
              from: sq,
              to: fwdSq,
              piece,
              captured: EMPTY,
              promotion: 0,
              isEnPassant: false,
              isCastle: false,
              isDoublePush: false,
            });
            // Forward double push from starting row on boards with >= 6 rows
            if (allowDoublePush && r === pawnStartRow) {
              const nr2 = r + pawnDir * 2;
              if (nr2 >= 0 && nr2 < rows) {
                const fwd2Sq = nr2 * cols + c;
                if (squares[fwd2Sq] === EMPTY) {
                  moves.push({
                    from: sq,
                    to: fwd2Sq,
                    piece,
                    captured: EMPTY,
                    promotion: 0,
                    isEnPassant: false,
                    isCastle: false,
                    isDoublePush: true,
                  });
                }
              }
            }
          }
        }

        // Diagonal captures & en passant
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const capSq = nr * cols + nc;
          const target = squares[capSq];
          if (pieceColor(target) === enemy) {
            if (nr === pawnPromoRow) {
              for (const promo of PROMO_TYPES) {
                moves.push({
                  from: sq,
                  to: capSq,
                  piece,
                  captured: target,
                  promotion: promo,
                  isEnPassant: false,
                  isCastle: false,
                  isDoublePush: false,
                });
              }
            } else {
              moves.push({
                from: sq,
                to: capSq,
                piece,
                captured: target,
                promotion: 0,
                isEnPassant: false,
                isCastle: false,
                isDoublePush: false,
              });
            }
          } else if (capSq === enPassantSq) {
            const epCapturedSq = r * cols + nc;
            const epTarget = squares[epCapturedSq];
            if (epTarget === makePiece(enemy, PAWN)) {
              moves.push({
                from: sq,
                to: capSq,
                piece,
                captured: epTarget,
                promotion: 0,
                isEnPassant: true,
                isCastle: false,
                isDoublePush: false,
              });
            }
          }
        }
      }
    } else if (type === KNIGHT) {
      for (let i = 0; i < 8; i++) {
        const nr = r + KNIGHT_DELTAS[i][0];
        const nc = c + KNIGHT_DELTAS[i][1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const to = nr * cols + nc;
        const target = squares[to];
        if (pieceColor(target) === turn) continue;
        if (capturesOnly && target === EMPTY) continue;
        moves.push({
          from: sq,
          to,
          piece,
          captured: target,
          promotion: 0,
          isEnPassant: false,
          isCastle: false,
          isDoublePush: false,
        });
      }
    } else if (type === BISHOP || type === ROOK || type === QUEEN) {
      const dirs = type === BISHOP ? BISHOP_DIRS : type === ROOK ? ROOK_DIRS : QUEEN_DIRS;
      for (let d = 0; d < dirs.length; d++) {
        const dr = dirs[d][0];
        const dc = dirs[d][1];
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
          const to = nr * cols + nc;
          const target = squares[to];
          if (target === EMPTY) {
            if (!capturesOnly) {
              moves.push({
                from: sq,
                to,
                piece,
                captured: EMPTY,
                promotion: 0,
                isEnPassant: false,
                isCastle: false,
                isDoublePush: false,
              });
            }
          } else {
            if (pieceColor(target) === enemy) {
              moves.push({
                from: sq,
                to,
                piece,
                captured: target,
                promotion: 0,
                isEnPassant: false,
                isCastle: false,
                isDoublePush: false,
              });
            }
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    } else if (type === KING) {
      for (let i = 0; i < 8; i++) {
        const nr = r + KING_DELTAS[i][0];
        const nc = c + KING_DELTAS[i][1];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const to = nr * cols + nc;
        const target = squares[to];
        if (pieceColor(target) === turn) continue;
        if (capturesOnly && target === EMPTY) continue;
        moves.push({
          from: sq,
          to,
          piece,
          captured: target,
          promotion: 0,
          isEnPassant: false,
          isCastle: false,
          isDoublePush: false,
        });
      }

      // Castling on boards with width >= 6 when enabled
      if (!capturesOnly && cols >= 6) {
        const homeRow = turn === WHITE ? rows - 1 : 0;
        const kingStartCol = Math.floor(cols / 2);
        if (r === homeRow && c === kingStartCol) {
          const ksFlag = turn === WHITE ? CASTLE_WK : CASTLE_BK;
          const qsFlag = turn === WHITE ? CASTLE_WQ : CASTLE_BQ;
          const ownRook = makePiece(turn, ROOK);

          // Kingside castling
          if ((castling & ksFlag) !== 0 && squares[homeRow * cols + (cols - 1)] === ownRook) {
            let pathClear = true;
            for (let cc = c + 1; cc < cols - 1; cc++) {
              if (squares[homeRow * cols + cc] !== EMPTY) {
                pathClear = false;
                break;
              }
            }
            if (
              pathClear &&
              c + 2 < cols - 1 + 1 &&
              !isSquareAttacked(state, sq, enemy) &&
              !isSquareAttacked(state, homeRow * cols + (c + 1), enemy) &&
              !isSquareAttacked(state, homeRow * cols + (c + 2), enemy)
            ) {
              moves.push({
                from: sq,
                to: homeRow * cols + (c + 2),
                piece,
                captured: EMPTY,
                promotion: 0,
                isEnPassant: false,
                isCastle: 'K',
                isDoublePush: false,
              });
            }
          }

          // Queenside castling
          if ((castling & qsFlag) !== 0 && squares[homeRow * cols] === ownRook) {
            let pathClear = true;
            for (let cc = 1; cc < c; cc++) {
              if (squares[homeRow * cols + cc] !== EMPTY) {
                pathClear = false;
                break;
              }
            }
            if (
              pathClear &&
              c - 2 >= 1 &&
              !isSquareAttacked(state, sq, enemy) &&
              !isSquareAttacked(state, homeRow * cols + (c - 1), enemy) &&
              !isSquareAttacked(state, homeRow * cols + (c - 2), enemy)
            ) {
              moves.push({
                from: sq,
                to: homeRow * cols + (c - 2),
                piece,
                captured: EMPTY,
                promotion: 0,
                isEnPassant: false,
                isCastle: 'Q',
                isDoublePush: false,
              });
            }
          }
        }
      }
    }
  }

  return moves;
}

/**
 * Applies a move IN PLACE for fast search traversal. Returns an undo token for `unmakeMove`.
 */
export function makeMove(state, move) {
  const { squares, cols, rows, turn } = state;
  const undo = {
    prevEnPassantSq: state.enPassantSq,
    prevCastling: state.castling,
    prevHalfMoveClock: state.halfMoveClock,
    prevHashHi: state.hashHi,
    prevHashLo: state.hashLo,
    epCapturedSq: -1,
    castleRookFrom: -1,
    castleRookTo: -1,
  };

  let hi = state.hashHi;
  let lo = state.hashLo;

  // Remove old en passant hash
  if (state.enPassantSq >= 0) {
    const oldEpCol = state.enPassantSq % cols;
    hi ^= ZOBRIST_EP_HI[oldEpCol];
    lo ^= ZOBRIST_EP_LO[oldEpCol];
  }
  // Remove old castling hash
  hi ^= ZOBRIST_CASTLE_HI[state.castling & 15];
  lo ^= ZOBRIST_CASTLE_LO[state.castling & 15];

  const { from, to, piece, captured, promotion, isEnPassant, isCastle, isDoublePush } = move;
  const placedPiece = promotion ? makePiece(turn, promotion) : piece;

  // Remove moving piece from `from`
  squares[from] = EMPTY;
  const fromIdx = pieceHashIndex(from, piece);
  hi ^= ZOBRIST_PIECE_HI[fromIdx];
  lo ^= ZOBRIST_PIECE_LO[fromIdx];

  // Remove captured piece
  if (isEnPassant) {
    const capSq = Math.floor(from / cols) * cols + (to % cols);
    undo.epCapturedSq = capSq;
    squares[capSq] = EMPTY;
    const capIdx = pieceHashIndex(capSq, captured);
    hi ^= ZOBRIST_PIECE_HI[capIdx];
    lo ^= ZOBRIST_PIECE_LO[capIdx];
  } else if (captured !== EMPTY) {
    const capIdx = pieceHashIndex(to, captured);
    hi ^= ZOBRIST_PIECE_HI[capIdx];
    lo ^= ZOBRIST_PIECE_LO[capIdx];
  }

  // Place moving (or promoted) piece at `to`
  squares[to] = placedPiece;
  const toIdx = pieceHashIndex(to, placedPiece);
  hi ^= ZOBRIST_PIECE_HI[toIdx];
  lo ^= ZOBRIST_PIECE_LO[toIdx];

  // Handle castling rook shift
  if (isCastle) {
    const row = Math.floor(from / cols);
    const rookPiece = makePiece(turn, ROOK);
    let rookFrom;
    let rookTo;
    if (isCastle === 'K') {
      rookFrom = row * cols + (cols - 1);
      rookTo = to - 1;
    } else {
      rookFrom = row * cols;
      rookTo = to + 1;
    }
    undo.castleRookFrom = rookFrom;
    undo.castleRookTo = rookTo;

    squares[rookFrom] = EMPTY;
    const rfIdx = pieceHashIndex(rookFrom, rookPiece);
    hi ^= ZOBRIST_PIECE_HI[rfIdx];
    lo ^= ZOBRIST_PIECE_LO[rfIdx];

    squares[rookTo] = rookPiece;
    const rtIdx = pieceHashIndex(rookTo, rookPiece);
    hi ^= ZOBRIST_PIECE_HI[rtIdx];
    lo ^= ZOBRIST_PIECE_LO[rtIdx];
  }

  // Update castling rights
  let newCastling = state.castling;
  if (newCastling !== 0) {
    const wBack = rows - 1;
    const wKsSq = wBack * cols + (cols - 1);
    const wQsSq = wBack * cols;
    const bKsSq = cols - 1;
    const bQsSq = 0;

    if (piece === makePiece(WHITE, KING)) {
      newCastling &= ~(CASTLE_WK | CASTLE_WQ);
    } else if (piece === makePiece(BLACK, KING)) {
      newCastling &= ~(CASTLE_BK | CASTLE_BQ);
    }
    if (from === wKsSq || to === wKsSq) newCastling &= ~CASTLE_WK;
    if (from === wQsSq || to === wQsSq) newCastling &= ~CASTLE_WQ;
    if (from === bKsSq || to === bKsSq) newCastling &= ~CASTLE_BK;
    if (from === bQsSq || to === bQsSq) newCastling &= ~CASTLE_BQ;
  }
  state.castling = newCastling;
  hi ^= ZOBRIST_CASTLE_HI[newCastling & 15];
  lo ^= ZOBRIST_CASTLE_LO[newCastling & 15];

  // Update en passant square
  if (isDoublePush) {
    const midRow = (Math.floor(from / cols) + Math.floor(to / cols)) >> 1;
    const epSq = midRow * cols + (from % cols);
    state.enPassantSq = epSq;
    const epCol = epSq % cols;
    hi ^= ZOBRIST_EP_HI[epCol];
    lo ^= ZOBRIST_EP_LO[epCol];
  } else {
    state.enPassantSq = -1;
  }

  // Clocks & side to move
  state.halfMoveClock = pieceType(piece) === PAWN || captured !== EMPTY ? 0 : state.halfMoveClock + 1;
  state.ply += 1;
  state.turn = -turn;
  hi ^= ZOBRIST_SIDE_HI;
  lo ^= ZOBRIST_SIDE_LO;

  state.hashHi = hi;
  state.hashLo = lo;

  return undo;
}

/**
 * Reverts an in-place move applied by `makeMove`.
 */
export function unmakeMove(state, move, undo) {
  const { squares } = state;
  const movingColor = -state.turn;
  state.turn = movingColor;
  state.ply -= 1;
  state.halfMoveClock = undo.prevHalfMoveClock;
  state.enPassantSq = undo.prevEnPassantSq;
  state.castling = undo.prevCastling;
  state.hashHi = undo.prevHashHi;
  state.hashLo = undo.prevHashLo;

  const { from, to, piece, captured, isEnPassant, isCastle } = move;

  squares[from] = piece;
  if (isEnPassant) {
    squares[to] = EMPTY;
    squares[undo.epCapturedSq] = captured;
  } else {
    squares[to] = captured;
  }

  if (isCastle) {
    const rookPiece = makePiece(movingColor, ROOK);
    squares[undo.castleRookFrom] = rookPiece;
    squares[undo.castleRookTo] = EMPTY;
  }
}

/**
 * Immutably applies a move, returning a brand-new GameState with updated repetition counts.
 */
export function applyMove(state, move) {
  const next = cloneState(state);
  makeMove(next, move);
  const key = hashKey(next.hashHi, next.hashLo);
  next.positionCounts.set(key, (next.positionCounts.get(key) || 0) + 1);
  return next;
}

/**
 * Generates all legal moves for `state.turn`.
 * - When both sides have 1 King: filters out moves leaving own King in check.
 * - Custom army fallback (missing King on one/both sides): pseudo-legal moves allowed
 *   so King-capture or total elimination resolves the game cleanly.
 */
export function generateLegalMoves(state, opts = {}) {
  const pseudo = generatePseudoLegalMoves(state, opts);
  const standardMode = isStandardKingMode(state);
  if (!standardMode) {
    return pseudo;
  }

  const movingColor = state.turn;
  const legal = [];
  for (let i = 0; i < pseudo.length; i++) {
    const move = pseudo[i];
    const undo = makeMove(state, move);
    const inCheck = isKingInCheck(state, movingColor);
    unmakeMove(state, move, undo);
    if (!inCheck) {
      legal.push(move);
    }
  }
  return legal;
}

/**
 * Detects insufficient mating material in standard king-vs-king games.
 */
export function isInsufficientMaterial(state) {
  let wMinor = 0;
  let bMinor = 0;
  let wBishopColor = -1;
  let bBishopColor = -1;
  const { squares, cols } = state;

  for (let sq = 0; sq < squares.length; sq++) {
    const p = squares[sq];
    if (p === EMPTY) continue;
    const t = pieceType(p);
    if (t === KING) continue;
    if (t === PAWN || t === ROOK || t === QUEEN) return false;
    const sqColor = ((Math.floor(sq / cols) + (sq % cols)) & 1);
    if (p > 0) {
      wMinor++;
      if (t === BISHOP) wBishopColor = sqColor;
    } else {
      bMinor++;
      if (t === BISHOP) bBishopColor = sqColor;
    }
  }

  // K vs K, K+B vs K, K+N vs K
  if (wMinor === 0 && bMinor === 0) return true;
  if (wMinor === 1 && bMinor === 0) return true;
  if (wMinor === 0 && bMinor === 1) return true;
  // K+B vs K+B on same-colored squares
  if (wMinor === 1 && bMinor === 1 && wBishopColor !== -1 && wBishopColor === bBishopColor) {
    return true;
  }
  return false;
}

/**
 * Checks immediate terminal conditions without needing full legal move generation.
 * Returns null if the game is not immediately terminated.
 */
export function checkImmediateOutcome(state, repetitionCountOverride = null) {
  const counts = countPieces(state);

  // 1. King-capture fallback (when a side started with a King and lost it)
  if (state.initialKings.w > 0 && counts.wKings === 0) {
    if (state.initialKings.b > 0 && counts.bKings === 0) {
      return { winner: 0, reason: 'king-capture-draw', label: 'Draw — Both Kings Captured' };
    }
    return { winner: BLACK, reason: 'king-capture', label: 'Black Wins — White King Captured' };
  }
  if (state.initialKings.b > 0 && counts.bKings === 0) {
    return { winner: WHITE, reason: 'king-capture', label: 'White Wins — Black King Captured' };
  }

  // 2. Total elimination fallback (custom armies with or without Kings)
  if (counts.wTotal === 0 && counts.bTotal === 0) {
    return { winner: 0, reason: 'elimination-draw', label: 'Draw — Mutual Elimination' };
  }
  if (counts.wTotal === 0) {
    return { winner: BLACK, reason: 'elimination', label: 'Black Wins — Army Eliminated' };
  }
  if (counts.bTotal === 0) {
    return { winner: WHITE, reason: 'elimination', label: 'White Wins — Army Eliminated' };
  }

  // 3. Insufficient material (only when both kings exist)
  if (counts.wKings === 1 && counts.bKings === 1 && isInsufficientMaterial(state)) {
    return { winner: 0, reason: 'insufficient-material', label: 'Draw — Insufficient Material' };
  }

  // 4. Threefold repetition
  const repCount =
    repetitionCountOverride !== null
      ? repetitionCountOverride
      : state.positionCounts?.get(hashKey(state.hashHi, state.hashLo)) || 0;
  if (repCount >= 3) {
    return { winner: 0, reason: 'repetition', label: 'Draw — Threefold Repetition' };
  }

  // 5. Move-cap draw detection
  if (state.ply >= state.maxPlies) {
    return { winner: 0, reason: 'move-cap', label: `Draw — Turn Limit (${state.maxPlies} turns)` };
  }

  // 6. 50-move (100 half-move) no-progress draw
  if (state.halfMoveClock >= 100) {
    return { winner: 0, reason: 'fifty-move', label: 'Draw — 50-Move Rule' };
  }

  return null;
}

/**
 * Evaluates full terminal outcome including checkmate and stalemate.
 * Returns null if the game is still active.
 */
export function getGameOutcome(state, precomputedLegalMoves = null) {
  const immediate = checkImmediateOutcome(state);
  if (immediate) return immediate;

  const legalMoves = precomputedLegalMoves ?? generateLegalMoves(state);
  if (legalMoves.length === 0) {
    if (isStandardKingMode(state) && isKingInCheck(state, state.turn)) {
      const winner = -state.turn;
      return {
        winner,
        reason: 'checkmate',
        label: `${winner === WHITE ? 'White' : 'Black'} Wins — Checkmate`,
      };
    }
    return { winner: 0, reason: 'stalemate', label: 'Draw — Stalemate' };
  }

  return null;
}

/**
 * Formats a move in readable Standard Algebraic Notation (SAN) for any N x M board.
 */
export function formatMoveSAN(stateBefore, move, stateAfter = null) {
  if (!move) return '';
  if (move.isCastle === 'K') return 'O-O';
  if (move.isCastle === 'Q') return 'O-O-O';

  const { rows, cols } = stateBefore;
  const type = pieceType(move.piece);
  const toAlg = squareToAlgebraic(move.to, rows, cols);
  const fromCol = move.from % cols;
  const fromRow = Math.floor(move.from / cols);
  const isCapture = move.captured !== EMPTY || move.isEnPassant;

  let san = '';
  if (type === PAWN) {
    if (isCapture) {
      san += `${fileLetter(fromCol)}x${toAlg}`;
    } else {
      san += toAlg;
    }
  } else {
    san += PIECE_LETTERS[type];
    // Disambiguate if another same-type friendly piece can also reach `move.to`
    const legal = generateLegalMoves(stateBefore);
    const ambiguous = legal.filter(
      (m) => m.from !== move.from && m.to === move.to && m.piece === move.piece
    );
    if (ambiguous.length > 0) {
      const sameFile = ambiguous.some((m) => m.from % cols === fromCol);
      const sameRank = ambiguous.some((m) => Math.floor(m.from / cols) === fromRow);
      if (!sameFile) {
        san += fileLetter(fromCol);
      } else if (!sameRank) {
        san += String(rows - fromRow);
      } else {
        san += squareToAlgebraic(move.from, rows, cols);
      }
    }
    if (isCapture) san += 'x';
    san += toAlg;
  }

  if (move.promotion) {
    san += `=${PIECE_LETTERS[move.promotion]}`;
  }

  const next = stateAfter || applyMove(stateBefore, move);
  const outcome = getGameOutcome(next);
  if (outcome && outcome.reason === 'checkmate') {
    san += '#';
  } else if (isStandardKingMode(next) && isKingInCheck(next, next.turn)) {
    san += '+';
  }

  return san;
}

/**
 * Checks whether a move matches a legal move in `legalMoves`.
 */
export function findMatchingMove(legalMoves, from, to, promotion = 0) {
  return (
    legalMoves.find(
      (m) => m.from === from && m.to === to && (promotion ? m.promotion === promotion : true)
    ) || null
  );
}
