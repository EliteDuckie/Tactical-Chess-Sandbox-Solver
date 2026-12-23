/**
 * Custom Level Builder & Share Panel:
 * - Build custom N x M point-buy puzzles with smooth Rows/Cols, Budget, Par, and Bot Depth sliders
 * - Paint or drag Black enemy pieces directly on the board while previewing the player's deployment zone
 * - Zero-backend shareable URLs (#level=...) + import code + localStorage saved library
 * - Direct integration with Point-Buy Campaign ("Play Level") and Min-Points Solver ("Solve Min-Points")
 */

import {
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
import { countPieces } from '../engine/board.js';
import { BUILDER_TEMPLATES } from '../engine/customLevels.js';
import { getPieceSvgByType } from './pieces.js';
import { helpTip } from './tooltips.js';

const ENEMY_PALETTE = [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN];

function sliderPct(val, min, max) {
  if (max <= min) return '100%';
  const p = ((val - min) / (max - min)) * 100;
  return `${Math.max(0, Math.min(100, p)).toFixed(1)}%`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class BuilderPanel {
  constructor(containerEl, actions) {
    this.container = containerEl;
    this.actions = actions;
  }

  render(vm) {
    const {
      draft, // { id, title, tacticalBrief, rows, cols, budget, recommendedPoints, botDepth, maxPlies }
      state,
      tool, // pieceType or 'erase'
      savedLevels,
      shareFeedback,
      importError,
    } = vm;

    const counts = countPieces(state);
    const cap = getSafeDepthCap(draft.rows, draft.cols, counts.bTotal + 8);
    const safeBotDepth = Math.min(draft.botDepth, cap.maxDepth);
    const clampedPar = Math.min(draft.recommendedPoints, draft.budget);
    const hasEnemy = counts.bTotal > 0;

    const templateChips = Object.entries(BUILDER_TEMPLATES)
      .map(
        ([key, tpl]) =>
          `<button type="button" class="chip" data-builder-tpl="${key}">${tpl.label}</button>`
      )
      .join('');

    const paletteHtml = ENEMY_PALETTE.map((type) => {
      const active = tool === type;
      return `
        <button type="button" class="palette-item ${active ? 'active' : ''}" data-builder-tool="${type}">
          <div class="mini-svg">${getPieceSvgByType(BLACK, type)}</div>
          <span class="p-name">${PIECE_NAMES[type]}</span>
          <span class="p-cost">${POINT_COSTS[type]} pt${POINT_COSTS[type] === 1 ? '' : 's'}</span>
        </button>
      `;
    }).join('');

    const savedHtml =
      savedLevels.length === 0
        ? '<p class="muted-note">No saved custom levels yet. Build one above or import a friend’s share link!</p>'
        : savedLevels
            .map(
              (lv) => `
          <div class="saved-level-row">
            <div class="saved-level-info">
              <strong>${escapeHtml(lv.title)}</strong>
              <span class="muted-note">${lv.rows}×${lv.cols} · Budget ${lv.budget} (Par ${lv.recommendedPoints}) · ${escapeHtml(
                lv.enemySummary
              )}</span>
            </div>
            <div class="saved-level-actions">
              <button type="button" class="btn btn-sm btn-primary" data-saved-play="${lv.id}" title="Play in Campaign">▶</button>
              <button type="button" class="btn btn-sm btn-teal" data-saved-solve="${lv.id}" title="Open in Min-Points Solver">⚡</button>
              <button type="button" class="btn btn-sm" data-saved-edit="${lv.id}" title="Load into Builder">✎</button>
              <button type="button" class="btn btn-sm" data-saved-share="${lv.id}" title="Copy Share Link">🔗</button>
              <button type="button" class="btn btn-sm btn-danger" data-saved-del="${lv.id}" title="Delete">✕</button>
            </div>
          </div>
        `
            )
            .join('');

    this.container.innerHTML = `
      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Custom Level Builder</h3>
          <span class="badge gold">${draft.rows}×${draft.cols}</span>
        </div>

        <div class="field">
          <label>Level Title</label>
          <input type="text" maxlength="48" value="${escapeHtml(draft.title)}" data-role="builder-title" placeholder="e.g. Twin Knight Ambush" />
        </div>

        <div class="field">
          <label>Tactical Brief (shown to players)</label>
          <input type="text" maxlength="200" value="${escapeHtml(draft.tacticalBrief)}" data-role="builder-brief" placeholder="Short tactical hint or challenge goal..." />
        </div>

        <div class="chip-row">
          ${templateChips}
          <button type="button" class="chip" data-action="builder-clear">Clear Enemies</button>
        </div>

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Rows ${helpTip('Number of board ranks (4–12). The bottom 2 rows are automatically reserved as the player deployment zone.')}</span>
              <strong data-slider-label="b-rows">${draft.rows}</strong>
            </label>
            <input type="range" min="4" max="12" step="1" value="${draft.rows}" style="--slider-pct:${sliderPct(draft.rows, 4, 12)}" data-role="b-rows" />
          </div>
          <div class="field">
            <label>
              <span>Columns ${helpTip('Number of board files (4–12). Wider boards give Rooks, Bishops, and Queens longer attacking rays.')}</span>
              <strong data-slider-label="b-cols">${draft.cols}</strong>
            </label>
            <input type="range" min="4" max="12" step="1" value="${draft.cols}" style="--slider-pct:${sliderPct(draft.cols, 4, 12)}" data-role="b-cols" />
          </div>
        </div>

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Max Budget ${helpTip('Maximum points the player may spend to build their army. Give generous headroom above Par so players can experiment.')}</span>
              <strong data-slider-label="b-budget">${draft.budget} pts</strong>
            </label>
            <input type="range" min="3" max="45" step="1" value="${draft.budget}" style="--slider-pct:${sliderPct(draft.budget, 3, 45)}" data-role="b-budget" />
          </div>
          <div class="field">
            <label>
              <span>Rec. Par ${helpTip('Reference target point cost displayed as a marker on the budget bar. Players beating the level at or under Par earn a Star (★).')}</span>
              <strong data-slider-label="b-par">${clampedPar} pts</strong>
            </label>
            <input type="range" min="1" max="${draft.budget}" step="1" value="${clampedPar}" style="--slider-pct:${sliderPct(clampedPar, 1, draft.budget)}" data-role="b-par" />
          </div>
        </div>

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Bot Depth ${helpTip('Alpha-Beta search depth used by the Black AI defending your custom level (dynamically capped by board size).')}</span>
              <strong data-slider-label="b-depth">D${safeBotDepth} / ${cap.maxDepth}</strong>
            </label>
            <input type="range" min="1" max="${cap.maxDepth}" step="1" value="${safeBotDepth}" style="--slider-pct:${sliderPct(safeBotDepth, 1, cap.maxDepth)}" data-role="b-depth" data-cap="${cap.maxDepth}" />
          </div>
          <div class="field">
            <label>
              <span>Turn Limit ${helpTip('Maximum total turns (each side moving counts as 1 turn) before the match ends in a Draw.')}</span>
              <strong data-slider-label="b-plies">${draft.maxPlies} turns</strong>
            </label>
            <input type="range" min="40" max="160" step="10" value="${draft.maxPlies}" style="--slider-pct:${sliderPct(draft.maxPlies, 40, 160)}" data-role="b-plies" />
          </div>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Paint Enemy Army (Black)</h3>
          <span class="badge teal">${counts.bTotal} pcs · ${counts.bPoints} pts</span>
        </div>

        <div class="palette-grid">${paletteHtml}</div>
        <div class="control-grid-2">
          <button type="button" class="btn btn-sm ${tool === 'erase' ? 'btn-danger' : ''}" data-builder-tool="erase">
            Eraser Tool
          </button>
          <button type="button" class="btn btn-sm btn-teal" data-action="builder-solve" ${hasEnemy ? '' : 'disabled'}>
            ⚡ Auto-Solve Min-Pts
          </button>
        </div>
        <p class="muted-note">Click or drag Black pieces anywhere above the teal deployment zone. Right-click to erase.</p>

        <div class="control-grid-2">
          <button type="button" class="btn btn-primary btn-sm" data-action="builder-play" ${hasEnemy ? '' : 'disabled'}>
            ▶ Play Level
          </button>
          <button type="button" class="btn btn-sm" data-action="builder-save" ${hasEnemy ? '' : 'disabled'}>
            💾 Save to Library
          </button>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">
            Share &amp; Import
            ${helpTip('Zero-backend sharing: encodes your entire custom level directly into a #level=... URL hash that works on GitHub Pages. Anyone who opens your link plays immediately!')}
          </h3>
        </div>

        <button type="button" class="btn btn-teal btn-sm btn-block" data-action="builder-copy-link" ${hasEnemy ? '' : 'disabled'}>
          🔗 Copy Shareable Level Link
        </button>

        ${shareFeedback ? `<div class="cap-note" style="color:#4ade80;border-color:rgba(34,197,94,0.4);background:rgba(34,197,94,0.12);">${escapeHtml(shareFeedback)}</div>` : ''}

        <div class="import-row">
          <input type="text" data-role="import-input" placeholder="Paste share link or #level=... code" />
          <button type="button" class="btn btn-sm" data-action="builder-import">Import</button>
        </div>
        ${importError ? `<div class="muted-note" style="color:#f87171;">${escapeHtml(importError)}</div>` : ''}
      </div>

      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Saved Custom Levels</h3>
          <span class="badge">${savedLevels.length}</span>
        </div>
        <div class="saved-level-list">${savedHtml}</div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const titleEl = this.container.querySelector('[data-role="builder-title"]');
    if (titleEl) {
      titleEl.addEventListener('input', (e) => this.actions.onUpdateDraftField('title', e.target.value));
    }
    const briefEl = this.container.querySelector('[data-role="builder-brief"]');
    if (briefEl) {
      briefEl.addEventListener('input', (e) => this.actions.onUpdateDraftField('tacticalBrief', e.target.value));
    }

    const bindSlider = (role, fmt, onInput, onChange = null) => {
      const el = this.container.querySelector(`[data-role="${role}"]`);
      const label = this.container.querySelector(`[data-slider-label="${role}"]`);
      if (!el) return;
      el.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        el.style.setProperty('--slider-pct', sliderPct(v, Number(el.min), Number(el.max)));
        if (label) label.textContent = fmt(v, el);
        onInput(v);
      });
      if (onChange) {
        el.addEventListener('change', (e) => onChange(Number(e.target.value)));
      }
    };

    bindSlider(
      'b-rows',
      (v) => `${v}`,
      () => {},
      (v) => this.actions.onResizeDraft(v, null)
    );
    bindSlider(
      'b-cols',
      (v) => `${v}`,
      () => {},
      (v) => this.actions.onResizeDraft(null, v)
    );

    // Budget slider also dynamically adjusts Par slider max without tearing down DOM!
    const budgetEl = this.container.querySelector('[data-role="b-budget"]');
    const budgetLabel = this.container.querySelector('[data-slider-label="b-budget"]');
    const parEl = this.container.querySelector('[data-role="b-par"]');
    const parLabel = this.container.querySelector('[data-slider-label="b-par"]');
    if (budgetEl) {
      budgetEl.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        budgetEl.style.setProperty('--slider-pct', sliderPct(v, Number(budgetEl.min), Number(budgetEl.max)));
        if (budgetLabel) budgetLabel.textContent = `${v} pts`;
        this.actions.onUpdateDraftField('budget', v);
        if (parEl) {
          parEl.max = String(v);
          const curPar = Math.min(Number(parEl.value), v);
          parEl.value = String(curPar);
          parEl.style.setProperty('--slider-pct', sliderPct(curPar, 1, v));
          if (parLabel) parLabel.textContent = `${curPar} pts`;
          this.actions.onUpdateDraftField('recommendedPoints', curPar);
        }
      });
    }

    bindSlider(
      'b-par',
      (v) => `${v} pts`,
      (v) => this.actions.onUpdateDraftField('recommendedPoints', v)
    );
    bindSlider(
      'b-depth',
      (v, el) => `D${v} / ${el.dataset.cap}`,
      (v) => this.actions.onUpdateDraftField('botDepth', v)
    );
    bindSlider(
      'b-plies',
      (v) => `${v} turns`,
      (v) => this.actions.onUpdateDraftField('maxPlies', v)
    );

    this.container.querySelectorAll('[data-builder-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onLoadTemplate(btn.dataset.builderTpl));
    });
    this.container.querySelectorAll('[data-builder-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.builderTool;
        this.actions.onSelectTool(raw === 'erase' ? 'erase' : Number(raw));
      });
    });

    const actMap = {
      'builder-clear': () => this.actions.onClearDraft(),
      'builder-play': () => this.actions.onPlayDraft(),
      'builder-save': () => this.actions.onSaveDraft(),
      'builder-solve': () => this.actions.onSolveDraft(),
      'builder-copy-link': () => this.actions.onCopyShareLink(),
      'builder-import': () => {
        const val = this.container.querySelector('[data-role="import-input"]')?.value || '';
        this.actions.onImportLink(val);
      },
    };
    for (const [act, fn] of Object.entries(actMap)) {
      const el = this.container.querySelector(`[data-action="${act}"]`);
      if (el) el.addEventListener('click', fn);
    }

    this.container.querySelectorAll('[data-saved-play]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onSavedAction('play', b.dataset.savedPlay))
    );
    this.container.querySelectorAll('[data-saved-solve]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onSavedAction('solve', b.dataset.savedSolve))
    );
    this.container.querySelectorAll('[data-saved-edit]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onSavedAction('edit', b.dataset.savedEdit))
    );
    this.container.querySelectorAll('[data-saved-share]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onSavedAction('share', b.dataset.savedShare))
    );
    this.container.querySelectorAll('[data-saved-del]').forEach((b) =>
      b.addEventListener('click', () => this.actions.onSavedAction('delete', b.dataset.savedDel))
    );
  }
}
