/**
 * Dynamic N x M Interactive Chessboard Component.
 * Supports arbitrary rows x cols grids, click-to-move AND smooth pointer drag-and-drop,
 * legal move highlights, deployment zones, king-in-check alerts, SVG move arrows,
 * right-click editing, and promotion dialogs.
 */

import { QUEEN, ROOK, BISHOP, KNIGHT, KING, makePiece } from '../engine/constants.js';
import { fileLetter, rankNumber } from '../engine/board.js';
import { isKingInCheck, isStandardKingMode } from '../engine/rules.js';
import { getPieceSvg, getPieceSvgByType } from './pieces.js';

export class BoardView {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.onSquareClick = callbacks.onSquareClick || (() => {});
    this.onSquareRightClick = callbacks.onSquareRightClick || (() => {});
    this.getDragInfo = callbacks.getDragInfo || (() => ({ allowed: false }));
    this.onPieceSelectDown = callbacks.onPieceSelectDown || (() => {});
    this.onPieceDeselect = callbacks.onPieceDeselect || (() => {});
    this.onPieceDrop = callbacks.onPieceDrop || (() => {});

    this.container.innerHTML = `
      <div class="chessboard-container" data-role="frame">
        <div class="chessboard-grid" data-role="grid"></div>
        <svg class="board-arrow-overlay" data-role="arrows"></svg>
        <div class="promo-modal hidden" data-role="promo-modal">
          <div class="promo-card">
            <h4>Choose Promotion Piece</h4>
            <div class="promo-options" data-role="promo-options"></div>
          </div>
        </div>
      </div>
    `;

    this.frameEl = this.container.querySelector('[data-role="frame"]');
    this.gridEl = this.container.querySelector('[data-role="grid"]');
    this.arrowSvg = this.container.querySelector('[data-role="arrows"]');
    this.promoModal = this.container.querySelector('[data-role="promo-modal"]');
    this.promoOptions = this.container.querySelector('[data-role="promo-options"]');
    this.pendingPromoResolve = null;

    this.drag = null;
    this.suppressNextClick = false;
    this._onPointerMove = (e) => this._handlePointerMove(e);
    this._onPointerUp = (e) => this._handlePointerUp(e);

    this.gridEl.addEventListener('pointerdown', (e) => this._handlePointerDown(e));

    this.gridEl.addEventListener('click', (e) => {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      const sqEl = e.target.closest('.square');
      if (!sqEl) return;
      this.onSquareClick(Number(sqEl.dataset.sq));
    });

    this.gridEl.addEventListener('contextmenu', (e) => {
      const sqEl = e.target.closest('.square');
      if (!sqEl) return;
      e.preventDefault();
      this.onSquareRightClick(Number(sqEl.dataset.sq));
    });
  }

  _handlePointerDown(e) {
    if (e.button !== 0) return; // Primary button / touch only
    const sqEl = e.target.closest('.square');
    if (!sqEl) return;
    const sq = Number(sqEl.dataset.sq);

    const info = this.getDragInfo(sq);
    if (!info || !info.allowed) return;

    const rect = sqEl.getBoundingClientRect();
    this.drag = {
      pointerId: e.pointerId,
      fromSq: sq,
      mode: info.mode || 'play',
      pieceCode: info.pieceCode,
      alreadySelected: Boolean(info.alreadySelected),
      startX: e.clientX,
      startY: e.clientY,
      tileSize: Math.min(rect.width, rect.height),
      active: false,
      ghostEl: null,
      hoverSqEl: null,
    };

    // In play mode, immediately select & display legal moves on press so user sees targets while dragging or clicking
    if (this.drag.mode === 'play' && !this.drag.alreadySelected) {
      this.onPieceSelectDown(sq);
    }

    window.addEventListener('pointermove', this._onPointerMove, { passive: false });
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
  }

  _activateDrag(e) {
    const d = this.drag;
    if (!d || d.active) return;
    d.active = true;

    const size = Math.max(36, Math.round(d.tileSize * 0.92));
    const ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.style.width = `${size}px`;
    ghost.style.height = `${size}px`;
    ghost.innerHTML = getPieceSvg(d.pieceCode);
    document.body.appendChild(ghost);
    d.ghostEl = ghost;
    d.ghostSize = size;

    document.body.classList.add('dragging-piece');
    this._markOriginDragging(d.fromSq, true);
    this._positionGhost(e.clientX, e.clientY);
  }

  _markOriginDragging(sq, dragging) {
    const originCell = this.gridEl.querySelector(`.square[data-sq="${sq}"] .piece-wrap`);
    if (originCell) {
      originCell.classList.toggle('dragging-origin', dragging);
    }
  }

  _positionGhost(clientX, clientY) {
    const d = this.drag;
    if (!d || !d.ghostEl) return;
    const half = d.ghostSize / 2;
    d.ghostEl.style.transform = `translate3d(${Math.round(clientX - half)}px, ${Math.round(
      clientY - half
    )}px, 0)`;
  }

  _handlePointerMove(e) {
    const d = this.drag;
    if (!d) return;

    if (!d.active) {
      const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
      if (dist >= 5) {
        this._activateDrag(e);
      } else {
        return;
      }
    }

    e.preventDefault();
    this._positionGhost(e.clientX, e.clientY);

    const under = document.elementFromPoint(e.clientX, e.clientY);
    const sqEl = under ? under.closest('.square') : null;
    if (d.hoverSqEl !== sqEl) {
      if (d.hoverSqEl) d.hoverSqEl.classList.remove('drag-over');
      d.hoverSqEl = sqEl && this.gridEl.contains(sqEl) ? sqEl : null;
      if (d.hoverSqEl) d.hoverSqEl.classList.add('drag-over');
    }
  }

  _handlePointerUp(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;

    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);

    document.body.classList.remove('dragging-piece');
    if (d.hoverSqEl) d.hoverSqEl.classList.remove('drag-over');
    if (d.ghostEl && d.ghostEl.parentNode) {
      d.ghostEl.parentNode.removeChild(d.ghostEl);
    }
    this._markOriginDragging(d.fromSq, false);

    if (d.active) {
      // Actual drag finished: suppress synthetic click event
      this.suppressNextClick = true;
      setTimeout(() => {
        this.suppressNextClick = false;
      }, 0);

      const under = document.elementFromPoint(e.clientX, e.clientY);
      const sqEl = under ? under.closest('.square') : null;
      const toSq = sqEl && this.gridEl.contains(sqEl) ? Number(sqEl.dataset.sq) : -1;

      if (toSq >= 0 && toSq !== d.fromSq) {
        this.onPieceDrop(d.fromSq, toSq);
      }
      return;
    }

    // Plain click (no drag movement)
    if (d.mode === 'play') {
      // Suppress browser's subsequent click since pointerdown/up already handled selection cleanly
      this.suppressNextClick = true;
      setTimeout(() => {
        this.suppressNextClick = false;
      }, 0);

      if (d.alreadySelected) {
        this.onPieceDeselect();
      }
    }
    // In edit/deploy mode, let the browser's normal click event run onSquareClick(sq)
  }

  /**
   * Prompts the human player to pick a promotion piece (Q, R, B, N).
   * @param {number} color
   * @returns {Promise<number>}
   */
  askPromotion(color) {
    return new Promise((resolve) => {
      this.pendingPromoResolve = resolve;
      const choices = [QUEEN, ROOK, BISHOP, KNIGHT];
      this.promoOptions.innerHTML = choices
        .map(
          (type) =>
            `<button type="button" class="promo-btn" data-promo="${type}" title="Promote">${getPieceSvgByType(
              color,
              type
            )}</button>`
        )
        .join('');

      this.promoModal.classList.remove('hidden');

      const handler = (e) => {
        const btn = e.target.closest('[data-promo]');
        if (!btn) return;
        this.promoOptions.removeEventListener('click', handler);
        this.promoModal.classList.add('hidden');
        this.pendingPromoResolve = null;
        resolve(Number(btn.dataset.promo));
      };
      this.promoOptions.addEventListener('click', handler);
    });
  }

  cancelPromotion() {
    if (this.pendingPromoResolve) {
      this.promoModal.classList.add('hidden');
      this.pendingPromoResolve(0);
      this.pendingPromoResolve = null;
    }
  }

  /**
   * Renders the current board state with visual overlays.
   */
  render(state, opts = {}) {
    const {
      flipped = false,
      selectedSq = -1,
      legalTargets = [],
      draggableSquares = null,
      lastMove = null,
      deployRows = null,
      highlightSquares = null,
      arrow = null,
    } = opts;

    const { rows, cols, squares } = state;

    // Adapt board container geometry cleanly for rectangular or large boards
    const maxPx = Math.min(620, Math.round(window.innerHeight * 0.67));
    const aspect = cols / rows;
    if (aspect >= 1) {
      this.frameEl.style.maxWidth = `${maxPx}px`;
    } else {
      this.frameEl.style.maxWidth = `${Math.round(maxPx * aspect)}px`;
    }
    this.frameEl.style.aspectRatio = `${cols} / ${rows}`;
    this.gridEl.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    this.gridEl.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

    const legalSet = new Set(legalTargets);
    const dragSet = draggableSquares ? new Set(draggableSquares) : null;
    const deploySet = deployRows ? new Set(deployRows) : null;
    const recSet = highlightSquares ? new Set(highlightSquares) : null;

    // Identify checked king square in standard king mode
    let checkedKingSq = -1;
    if (isStandardKingMode(state) && isKingInCheck(state, state.turn)) {
      const targetKing = makePiece(state.turn, KING);
      for (let i = 0; i < squares.length; i++) {
        if (squares[i] === targetKing) {
          checkedKingSq = i;
          break;
        }
      }
    }

    const rowOrder = [];
    for (let r = 0; r < rows; r++) rowOrder.push(flipped ? rows - 1 - r : r);
    const colOrder = [];
    for (let c = 0; c < cols; c++) colOrder.push(flipped ? cols - 1 - c : c);

    const frag = document.createDocumentFragment();

    for (let vr = 0; vr < rows; vr++) {
      const r = rowOrder[vr];
      for (let vc = 0; vc < cols; vc++) {
        const c = colOrder[vc];
        const sq = r * cols + c;
        const piece = squares[sq];
        const isLight = ((r + c) & 1) === 0;

        const cell = document.createElement('div');
        cell.className = `square ${isLight ? 'light' : 'dark'}`;
        cell.dataset.sq = String(sq);

        if (deploySet && deploySet.has(r)) cell.classList.add('deploy-zone');
        if (recSet && recSet.has(sq)) cell.classList.add('highlight-rec');
        if (lastMove && (lastMove.from === sq || lastMove.to === sq)) {
          cell.classList.add('last-move');
        }
        if (sq === selectedSq) cell.classList.add('selected');
        if (legalSet.has(sq)) cell.classList.add('legal-target');
        if (sq === checkedKingSq) cell.classList.add('in-check');

        // Edge coordinate labels
        if (vc === 0) {
          const rankSpan = document.createElement('span');
          rankSpan.className = 'coord-rank';
          rankSpan.textContent = String(rankNumber(r, rows));
          cell.appendChild(rankSpan);
        }
        if (vr === rows - 1) {
          const fileSpan = document.createElement('span');
          fileSpan.className = 'coord-file';
          fileSpan.textContent = fileLetter(c);
          cell.appendChild(fileSpan);
        }

        if (piece !== 0) {
          const wrap = document.createElement('div');
          wrap.className = 'piece-wrap';
          if (dragSet && dragSet.has(sq)) wrap.classList.add('draggable');
          if (this.drag && this.drag.active && this.drag.fromSq === sq) {
            wrap.classList.add('dragging-origin');
          }
          wrap.innerHTML = getPieceSvg(piece);
          cell.appendChild(wrap);
        }

        if (legalSet.has(sq)) {
          const indicator = document.createElement('div');
          indicator.className = piece !== 0 ? 'legal-capture-ring' : 'legal-dot';
          cell.appendChild(indicator);
        }

        frag.appendChild(cell);
      }
    }

    this.gridEl.innerHTML = '';
    this.gridEl.appendChild(frag);
    this._renderArrow(arrow, rows, cols, flipped);
  }

  _renderArrow(arrow, rows, cols, flipped) {
    if (!arrow || arrow.from < 0 || arrow.to < 0) {
      this.arrowSvg.innerHTML = '';
      return;
    }

    const vbW = cols * 100;
    const vbH = rows * 100;
    this.arrowSvg.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);

    const mapPos = (sq) => {
      const r = Math.floor(sq / cols);
      const c = sq % cols;
      const vr = flipped ? rows - 1 - r : r;
      const vc = flipped ? cols - 1 - c : c;
      return { x: vc * 100 + 50, y: vr * 100 + 50 };
    };

    const p1 = mapPos(arrow.from);
    const p2 = mapPos(arrow.to);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const shorten = 22;
    const ex = p2.x - (dx / len) * shorten;
    const ey = p2.y - (dy / len) * shorten;
    const color = arrow.color || 'rgba(245, 158, 11, 0.88)';

    this.arrowSvg.innerHTML = `
      <defs>
        <marker id="tcss-arrowhead" markerWidth="4.2" markerHeight="4.2" refX="2.2" refY="2.1" orient="auto">
          <polygon points="0 0, 4.2 2.1, 0 4.2" fill="${color}" />
        </marker>
      </defs>
      <line x1="${p1.x}" y1="${p1.y}" x2="${ex}" y2="${ey}"
            stroke="${color}" stroke-width="13" stroke-linecap="round"
            marker-end="url(#tcss-arrowhead)" opacity="0.88" />
    `;
  }
}
