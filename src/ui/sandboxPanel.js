/**
 * Sandbox & AI Mode Panel:
 * - Configurable N x M board presets + smooth Rows/Cols sliders
 * - Custom Army Editor palette (White/Black pieces + Eraser)
 * - Independent White & Black depth sliders with dynamic safe depth caps
 * - Time & Node search safety limits + live search telemetry
 * - Interactive clickable move history + hover help tooltips (?)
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
  PIECE_NAMES,
  POINT_COSTS,
  getSafeDepthCap,
} from '../engine/constants.js';
import { BOARD_PRESETS, countPieces } from '../engine/board.js';
import { isStandardKingMode } from '../engine/rules.js';
import { getPieceSvgByType } from './pieces.js';
import { helpTip } from './tooltips.js';

const PALETTE_ORDER = [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN];

function sliderPct(val, min, max) {
  if (max <= min) return '100%';
  const p = ((val - min) / (max - min)) * 100;
  return `${Math.max(0, Math.min(100, p)).toFixed(1)}%`;
}

export class SandboxPanel {
  constructor(containerEl, actions) {
    this.container = containerEl;
    this.actions = actions;
  }

  render(vm) {
    const {
      state,
      presetId,
      editMode,
      editorColor,
      editorTool, // pieceType number or 'erase'
      whiteController,
      blackController,
      whiteDepth,
      blackDepth,
      timeLimitMs,
      nodeLimit,
      telemetry,
      history,
      historyIndex,
    } = vm;

    const counts = countPieces(state);
    const totalPieces = counts.wTotal + counts.bTotal;
    const safeCap = getSafeDepthCap(state.rows, state.cols, totalPieces);
    const ruleLabel = isStandardKingMode(state)
      ? 'Checkmate / Stalemate (Both Kings)'
      : 'King-Capture / Elimination Fallback';

    const presetButtons = Object.values(BOARD_PRESETS)
      .map(
        (p) =>
          `<button type="button" class="chip ${presetId === p.id ? 'active' : ''}" data-preset="${
            p.id
          }" title="${p.description}">${p.name}</button>`
      )
      .join('');

    const paletteHtml = PALETTE_ORDER.map((type) => {
      const active = editMode && editorTool === type;
      return `
        <button type="button" class="palette-item ${active ? 'active' : ''}" data-tool="${type}">
          <div class="mini-svg">${getPieceSvgByType(editorColor, type)}</div>
          <span class="p-name">${PIECE_NAMES[type]}</span>
          <span class="p-cost">${POINT_COSTS[type]} pt${POINT_COSTS[type] === 1 ? '' : 's'}</span>
        </button>
      `;
    }).join('');

    let logHtml = '<span class="muted-note" style="padding:2px 4px;">No moves played yet.</span>';
    if (history.length > 1) {
      const parts = [];
      for (let i = 1; i < history.length; i++) {
        const entry = history[i];
        if (i % 2 === 1) {
          parts.push(`<span class="move-num">${Math.ceil(i / 2)}.</span>`);
        }
        parts.push(
          `<button type="button" class="move-ply ${
            i === historyIndex ? 'active' : ''
          }" data-ply="${i}">${entry.san}</button>`
        );
      }
      logHtml = parts.join('');
    }

    const wDepthClamped = Math.min(whiteDepth, safeCap.maxDepth);
    const bDepthClamped = Math.min(blackDepth, safeCap.maxDepth);

    this.container.innerHTML = `
      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Board &amp; Presets</h3>
          <span class="badge gold" data-slider-label="board-dim-badge">${state.rows}×${state.cols}</span>
        </div>
        <div class="chip-row">${presetButtons}</div>

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Rows ${helpTip('Adjust vertical board height from 4 to 12 ranks. Release the slider to resize the board immediately.')}</span>
              <strong data-slider-label="rows-slider">${state.rows}</strong>
            </label>
            <input type="range" min="4" max="12" step="1" value="${state.rows}" style="--slider-pct:${sliderPct(state.rows, 4, 12)}" data-role="rows-slider" />
          </div>
          <div class="field">
            <label>
              <span>Columns ${helpTip('Adjust horizontal board width from 4 to 12 files. Supports square and rectangular N×M grids.')}</span>
              <strong data-slider-label="cols-slider">${state.cols}</strong>
            </label>
            <input type="range" min="4" max="12" step="1" value="${state.cols}" style="--slider-pct:${sliderPct(state.cols, 4, 12)}" data-role="cols-slider" />
          </div>
        </div>

        <div class="control-grid-2">
          <button type="button" class="btn btn-sm" data-action="apply-size">Rebuild Board Army</button>
          <button type="button" class="btn btn-sm btn-danger" data-action="clear-board">Clear Board</button>
        </div>

        <div class="field">
          <label>
            <span>Draw Turn Limit ${helpTip('Maximum total turns before the game ends in a Draw (each time White or Black moves counts as 1 turn). Prevents bots from looping forever.')}</span>
            <strong data-slider-label="max-plies">${state.maxPlies} turns</strong>
          </label>
          <input type="range" min="40" max="200" step="10" value="${state.maxPlies}" style="--slider-pct:${sliderPct(state.maxPlies, 40, 200)}" data-role="max-plies" />
        </div>
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Custom Army Editor</h3>
          <button type="button" class="btn btn-sm ${editMode ? 'btn-primary' : 'btn-teal'}" data-action="toggle-edit">
            ${editMode ? 'Done Editing' : 'Edit Armies'}
          </button>
        </div>
        <div class="control-row" style="font-size:12px;">
          <span>White: <strong>${counts.wTotal}</strong> pcs (<strong>${counts.wPoints}</strong> pts)</span>
          <span>Black: <strong>${counts.bTotal}</strong> pcs (<strong>${counts.bPoints}</strong> pts)</span>
        </div>
        <div class="muted-note" style="font-size:11.5px;display:flex;align-items:center;gap:5px;">
          <span>Ruleset: <strong style="color:#e2e8f0;">${ruleLabel}</strong></span>
          ${helpTip('When both sides have 1 King, standard checkmate & stalemate apply. If either side has no King, King-Capture or Total Elimination ends the battle.')}
        </div>

        ${
          editMode
            ? `
          <div class="segmented">
            <button type="button" class="${editorColor === WHITE ? 'active' : ''}" data-editor-color="${WHITE}">White Pieces</button>
            <button type="button" class="${editorColor === BLACK ? 'active' : ''}" data-editor-color="${BLACK}">Black Pieces</button>
          </div>
          <div class="palette-grid">${paletteHtml}</div>
          <div class="control-grid-2">
            <button type="button" class="btn btn-sm ${editorTool === 'erase' ? 'btn-danger' : ''}" data-tool="erase">
              Eraser Tool
            </button>
            <button type="button" class="btn btn-sm" data-action="toggle-turn">
              To Move: ${state.turn === WHITE ? 'White' : 'Black'}
            </button>
          </div>
          <p class="muted-note">Left-click to place, drag pieces to relocate, right-click to erase.</p>
        `
            : ''
        }
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Adjustable Bot AI</h3>
          <span class="badge teal">
            Cap: D${safeCap.maxDepth}
            ${helpTip('Dynamic Safe Depth Cap automatically scales down on large boards (e.g. 10×10) because higher branching factors grow the search tree exponentially.')}
          </span>
        </div>

        <div class="control-grid-2">
          <div class="field">
            <label>White Player</label>
            <select data-role="white-ctrl">
              <option value="human" ${whiteController === 'human' ? 'selected' : ''}>Human</option>
              <option value="bot" ${whiteController === 'bot' ? 'selected' : ''}>Bot AI</option>
            </select>
          </div>
          <div class="field">
            <label>Black Player</label>
            <select data-role="black-ctrl">
              <option value="human" ${blackController === 'human' ? 'selected' : ''}>Human</option>
              <option value="bot" ${blackController === 'bot' ? 'selected' : ''}>Bot AI</option>
            </select>
          </div>
        </div>

        <div class="field">
          <label>
            <span>White Bot Depth ${helpTip('How many turns ahead the White AI thinks using Alpha-Beta pruning. Higher depth plays stronger tactics.')}</span>
            <strong data-slider-label="white-depth">Depth ${wDepthClamped} / ${safeCap.maxDepth}</strong>
          </label>
          <input type="range" min="1" max="${safeCap.maxDepth}" step="1" value="${wDepthClamped}" style="--slider-pct:${sliderPct(wDepthClamped, 1, safeCap.maxDepth)}" data-role="white-depth" data-cap="${safeCap.maxDepth}" />
        </div>

        <div class="field">
          <label>
            <span>Black Bot Depth ${helpTip('How many turns ahead the Black AI thinks. Set White & Black to different depths to simulate skill mismatches.')}</span>
            <strong data-slider-label="black-depth">Depth ${bDepthClamped} / ${safeCap.maxDepth}</strong>
          </label>
          <input type="range" min="1" max="${safeCap.maxDepth}" step="1" value="${bDepthClamped}" style="--slider-pct:${sliderPct(bDepthClamped, 1, safeCap.maxDepth)}" data-role="black-depth" data-cap="${safeCap.maxDepth}" />
        </div>

        <div class="cap-note">${safeCap.reason}</div>

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Time Cap ${helpTip('Maximum milliseconds the AI may think per move. Iterative deepening safely returns its best move found so far if time expires.')}</span>
              <strong data-slider-label="time-limit">${timeLimitMs}ms</strong>
            </label>
            <input type="range" min="200" max="3000" step="100" value="${timeLimitMs}" style="--slider-pct:${sliderPct(timeLimitMs, 200, 3000)}" data-role="time-limit" />
          </div>
          <div class="field">
            <label>
              <span>Node Cap ${helpTip('Maximum board positions evaluated per move. Prevents large boards with many sliders from slowing down the worker.')}</span>
              <strong data-slider-label="node-limit">${Math.round(nodeLimit / 1000)}k</strong>
            </label>
            <input type="range" min="10000" max="250000" step="10000" value="${nodeLimit}" style="--slider-pct:${sliderPct(nodeLimit, 10000, 250000)}" data-role="node-limit" />
          </div>
        </div>

        <div class="section-header" style="margin-top:2px;">
          <span class="muted-note" style="font-size:11px;display:inline-flex;align-items:center;gap:5px;">
            Search Telemetry
            ${helpTip('Nodes = total positions inspected. Cutoffs = branches pruned by Alpha-Beta without affecting the optimal move (more cutoffs = faster search).')}
          </span>
        </div>

        <div class="telemetry-grid">
          <div class="stat-box">
            <span class="stat-label">Depth</span>
            <span class="stat-val">${telemetry ? telemetry.depthReached : '—'}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Nodes</span>
            <span class="stat-val">${telemetry ? telemetry.nodes.toLocaleString() : '—'}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Cutoffs</span>
            <span class="stat-val">${telemetry ? telemetry.cutoffs.toLocaleString() : '—'}</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">Time</span>
            <span class="stat-val">${telemetry ? telemetry.timeMs + 'ms' : '—'}</span>
          </div>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Move History</h3>
          <span class="muted-note">${historyIndex} / ${history.length - 1} turns</span>
        </div>
        <div class="move-log">${logHtml}</div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    this.container.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onSelectPreset(btn.dataset.preset));
    });

    const rowsSlider = this.container.querySelector('[data-role="rows-slider"]');
    const colsSlider = this.container.querySelector('[data-role="cols-slider"]');
    const rowsLabel = this.container.querySelector('[data-slider-label="rows-slider"]');
    const colsLabel = this.container.querySelector('[data-slider-label="cols-slider"]');
    const dimBadge = this.container.querySelector('[data-slider-label="board-dim-badge"]');

    const syncDimPreview = () => {
      if (!rowsSlider || !colsSlider) return;
      const r = Number(rowsSlider.value);
      const c = Number(colsSlider.value);
      rowsSlider.style.setProperty('--slider-pct', sliderPct(r, 4, 12));
      colsSlider.style.setProperty('--slider-pct', sliderPct(c, 4, 12));
      if (rowsLabel) rowsLabel.textContent = String(r);
      if (colsLabel) colsLabel.textContent = String(c);
      if (dimBadge) dimBadge.textContent = `${r}×${c}`;
    };

    if (rowsSlider) {
      rowsSlider.addEventListener('input', syncDimPreview);
      rowsSlider.addEventListener('change', () =>
        this.actions.onApplyCustomSize(Number(rowsSlider.value), Number(colsSlider.value))
      );
    }
    if (colsSlider) {
      colsSlider.addEventListener('input', syncDimPreview);
      colsSlider.addEventListener('change', () =>
        this.actions.onApplyCustomSize(Number(rowsSlider.value), Number(colsSlider.value))
      );
    }

    const applySizeBtn = this.container.querySelector('[data-action="apply-size"]');
    if (applySizeBtn && rowsSlider && colsSlider) {
      applySizeBtn.addEventListener('click', () => {
        this.actions.onApplyCustomSize(Number(rowsSlider.value), Number(colsSlider.value));
      });
    }

    const clearBtn = this.container.querySelector('[data-action="clear-board"]');
    if (clearBtn) clearBtn.addEventListener('click', () => this.actions.onClearBoard());

    const bindSmoothRange = (role, formatLabel, onUpdate) => {
      const el = this.container.querySelector(`[data-role="${role}"]`);
      const labelEl = this.container.querySelector(`[data-slider-label="${role}"]`);
      if (!el) return;
      el.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        el.style.setProperty('--slider-pct', sliderPct(val, Number(el.min), Number(el.max)));
        if (labelEl) labelEl.textContent = formatLabel(val, el);
        onUpdate(val);
      });
    };

    bindSmoothRange(
      'max-plies',
      (v) => `${v} turns`,
      (v) => this.actions.onChangeMaxPlies(v)
    );

    const editBtn = this.container.querySelector('[data-action="toggle-edit"]');
    if (editBtn) editBtn.addEventListener('click', () => this.actions.onToggleEditMode());

    const turnBtn = this.container.querySelector('[data-action="toggle-turn"]');
    if (turnBtn) turnBtn.addEventListener('click', () => this.actions.onToggleTurn());

    this.container.querySelectorAll('[data-editor-color]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.actions.onSelectEditorColor(Number(btn.dataset.editorColor))
      );
    });

    this.container.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.tool;
        this.actions.onSelectEditorTool(raw === 'erase' ? 'erase' : Number(raw));
      });
    });

    const whiteCtrl = this.container.querySelector('[data-role="white-ctrl"]');
    if (whiteCtrl) {
      whiteCtrl.addEventListener('change', (e) =>
        this.actions.onChangeController('white', e.target.value)
      );
    }
    const blackCtrl = this.container.querySelector('[data-role="black-ctrl"]');
    if (blackCtrl) {
      blackCtrl.addEventListener('change', (e) =>
        this.actions.onChangeController('black', e.target.value)
      );
    }

    bindSmoothRange(
      'white-depth',
      (v, el) => `Depth ${v} / ${el.dataset.cap}`,
      (v) => this.actions.onChangeDepth('white', v)
    );
    bindSmoothRange(
      'black-depth',
      (v, el) => `Depth ${v} / ${el.dataset.cap}`,
      (v) => this.actions.onChangeDepth('black', v)
    );
    bindSmoothRange(
      'time-limit',
      (v) => `${v}ms`,
      (v) => this.actions.onChangeTimeLimit(v)
    );
    bindSmoothRange(
      'node-limit',
      (v) => `${Math.round(v / 1000)}k`,
      (v) => this.actions.onChangeNodeLimit(v)
    );

    this.container.querySelectorAll('[data-ply]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onJumpToPly(Number(btn.dataset.ply)));
    });
  }
}
