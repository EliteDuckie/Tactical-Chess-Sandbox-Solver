/**
 * Interactive Bot vs. Bot Minimum-Points Solver Lab (Web Worker driven):
 * - Place your own White units at specific board squares and test/solve immediately!
 * - Also edit Black enemy pieces live, or pick any Campaign / Custom / Sandbox scenario
 * - Run "Test My Exact Placement (Bot vs. Bot)" OR run the Min-Points Solver (optionally keeping placed White pieces pinned)
 * - Tune Start -> Max Budget, Piece Pool restrictions, and Formation Archetypes (Balanced / Spearhead / Fortress)
 * - Live Budget Sweep Ladder + Watch Replay + Play It Yourself + Open in Sandbox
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
} from '../engine/constants.js';
import { CAMPAIGN_LEVELS } from '../engine/levels.js';
import { countPieces } from '../engine/board.js';
import { isStandardKingMode, isKingInCheck } from '../engine/rules.js';
import { getPieceSvgByType } from './pieces.js';
import { helpTip } from './tooltips.js';

const POOL_PIECES = [
  { type: QUEEN, sym: 'Q', label: 'Queen (9)' },
  { type: ROOK, sym: 'R', label: 'Rook (5)' },
  { type: BISHOP, sym: 'B', label: 'Bishop (3)' },
  { type: KNIGHT, sym: 'N', label: 'Knight (3)' },
  { type: PAWN, sym: 'P', label: 'Pawn (1)' },
];

const STYLES = [
  {
    id: 'balanced',
    label: 'Balanced',
    desc: 'Pawns shield the front deployment row while heavy pieces & King sit centrally on the back rank.',
  },
  {
    id: 'spearhead',
    label: 'Spearhead',
    desc: 'Heavy attackers (Queen/Rooks) push onto the front row aligned directly with the enemy King, with your King tucked aside.',
  },
  {
    id: 'corner-fortress',
    label: 'Fortress',
    desc: 'King hides deep in the safest corner shielded by Pawns, ideal for surviving or drawing against stronger forces.',
  },
];

const EDIT_PALETTE = [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN];

function sliderPct(val, min, max) {
  if (max <= min) return '100%';
  const p = ((val - min) / (max - min)) * 100;
  return `${Math.max(0, Math.min(100, p)).toFixed(1)}%`;
}

export class SolverPanel {
  constructor(containerEl, actions) {
    this.container = containerEl;
    this.actions = actions;
  }

  render(vm) {
    const {
      scenarioId,
      sandboxState,
      activeBaseState,
      savedCustomLevels = [],
      referencePar = null,
      editBoardMode = false,
      editColor = WHITE,
      editTool = QUEEN,
      keepPinnedWhite = true,
      target, // 'win' | 'draw'
      allowWinForDraw,
      startBudget = 1,
      maxBudget,
      maxSimulations,
      depth,
      maxPlies,
      includeKing,
      allowedPieces,
      allowedStyles,
      running,
      progress,
      result,
      replayActive,
    } = vm;

    const sbCounts = countPieces(sandboxState);
    const activeCounts = countPieces(activeBaseState);
    const hasCustomWhite = activeCounts.wTotal > 0;
    const blackInCheckIllegal =
      hasCustomWhite &&
      isStandardKingMode(activeBaseState) &&
      isKingInCheck(activeBaseState, BLACK);
    const whiteStartsInCheck =
      hasCustomWhite &&
      isStandardKingMode(activeBaseState) &&
      isKingInCheck(activeBaseState, WHITE);

    const scenarioOptions = [
      ...CAMPAIGN_LEVELS.map(
        (lv) =>
          `<option value="${lv.id}" ${scenarioId === lv.id ? 'selected' : ''}>Level ${
            lv.number
          }: ${lv.title} (${lv.rows}×${lv.cols} · Par ${lv.recommendedPoints} pts)</option>`
      ),
      ...savedCustomLevels.map(
        (clv) =>
          `<option value="custom:${clv.id}" ${
            scenarioId === `custom:${clv.id}` ? 'selected' : ''
          }>★ Custom: ${clv.title} (${clv.rows}×${clv.cols} · Par ${clv.recommendedPoints} pts)</option>`
      ),
      `<option value="sandbox" ${scenarioId === 'sandbox' ? 'selected' : ''}>Current Sandbox Enemy (${
        sandboxState.rows
      }×${sandboxState.cols} · ${sbCounts.bTotal} pcs / ${sbCounts.bPoints} pts)</option>`,
    ].join('');

    const pct = progress
      ? Math.min(100, Math.round((progress.simulationsRun / Math.max(1, progress.maxSimulations)) * 100))
      : result
      ? 100
      : 0;

    // Live Budget Sweep Ladder pills
    const ladderItems = result?.testedBudgets || progress?.testedBudgets || [];
    const ladderHtml =
      ladderItems.length > 0
        ? `
      <div class="budget-ladder">
        ${ladderItems
          .map((b) => {
            let cls = 'loss';
            let tag = `${b.losses}L`;
            if (b.wins > 0) {
              cls = 'win';
              tag = 'WIN';
            } else if (b.draws > 0) {
              cls = 'draw';
              tag = 'DRAW';
            }
            return `<span class="ladder-pill ${cls}" title="Budget ${b.budget} pts: ${b.wins}W / ${b.draws}D / ${b.losses}L">${b.budget}pt · ${tag}</span>`;
          })
          .join('')}
      </div>
    `
        : '';

    const piecePoolHtml = POOL_PIECES.map((p) => {
      const on = allowedPieces.includes(p.type);
      return `<button type="button" class="chip ${on ? 'active' : ''}" data-pool-piece="${p.type}" ${
        running ? 'disabled' : ''
      } title="Toggle ${p.label}">${p.sym} (${POINT_COSTS[p.type]})</button>`;
    }).join('');

    const styleChipsHtml = STYLES.map((s) => {
      const on = allowedStyles.includes(s.id);
      return `<button type="button" class="chip ${on ? 'active' : ''}" data-pool-style="${s.id}" data-tip="${s.desc}" ${
        running ? 'disabled' : ''
      }>${s.label}</button>`;
    }).join('');

    const boardPaletteHtml = editBoardMode
      ? `
      <div class="segmented">
        <button type="button" class="${editColor === WHITE ? 'active' : ''}" data-solver-color="${WHITE}">My Units (White)</button>
        <button type="button" class="${editColor === BLACK ? 'active' : ''}" data-solver-color="${BLACK}">Enemy (Black)</button>
      </div>
      <div class="palette-grid">${EDIT_PALETTE.map(
        (type) => `
          <button type="button" class="palette-item ${editTool === type ? 'active' : ''}" data-solver-tool="${type}">
            <div class="mini-svg">${getPieceSvgByType(editColor, type)}</div>
            <span class="p-name">${PIECE_NAMES[type]}</span>
            <span class="p-cost">${POINT_COSTS[type] === 0 ? 'FREE (0)' : POINT_COSTS[type] + ' pt' + (POINT_COSTS[type] === 1 ? '' : 's')}</span>
          </button>
        `
      ).join('')}</div>
      <div class="control-grid-2">
        <button type="button" class="btn btn-sm ${editTool === 'erase' ? 'btn-danger' : ''}" data-solver-tool="erase">Eraser</button>
        <button type="button" class="btn btn-sm" data-action="clear-solver-white" ${hasCustomWhite ? '' : 'disabled'}>Clear My Units</button>
      </div>
      <button type="button" class="btn btn-sm btn-block" data-action="reset-solver-board">Reset Scenario Board</button>
      <p class="muted-note">Click any square to place ${
        editColor === WHITE ? 'your White unit' : 'an enemy Black unit'
      }, drag pieces to move them, or right-click to remove.</p>
    `
      : '';

    let resultHtml = '';
    if (result) {
      const chipsHtml = (result.placement || [])
        .map(
          (p) =>
            `<span class="alloc-chip">${p.name}@<strong>${p.square}</strong> (${p.cost})</span>`
        )
        .join('');

      const hasMoves = result.moves && result.moves.length > 0;
      const targetLabel = result.testedExactPlacement
        ? 'Your Exact Placement Test'
        : result.target === 'win'
        ? 'Minimum Points to Win'
        : 'Minimum Points to Stalemate / Draw';

      let parComparison = '';
      if (result.found && referencePar && result.minPoints !== null) {
        const diff = referencePar - result.minPoints;
        if (diff > 0) {
          parComparison = `<span class="badge emerald">Beat Par by ${diff} pt${diff === 1 ? '' : 's'}!</span>`;
        } else if (diff === 0) {
          parComparison = `<span class="badge gold">Matched Par (${referencePar} pts)</span>`;
        } else {
          parComparison = `<span class="badge">+${Math.abs(diff)} above Par (${referencePar} pts)</span>`;
        }
      }

      const heroTitle = result.testedExactPlacement
        ? result.found
          ? `Solved (${result.testedPoints} pts)`
          : `Failed (${result.testedPoints} pts)`
        : result.found
        ? `${result.minPoints} Point${result.minPoints === 1 ? '' : 's'}`
        : 'Not Solved Within Cap';

      resultHtml = `
        <div class="solver-result-box">
          <div class="section-header">
            <span class="badge ${result.found ? 'emerald' : result.testedExactPlacement ? 'crimson' : 'gold'}">${
        result.found
          ? result.testedExactPlacement
            ? 'Placement Succeeded!'
            : 'Target Solved'
          : result.cancelled
          ? 'Cancelled'
          : result.testedExactPlacement
          ? 'Placement Missed Target'
          : 'Cap Reached'
      }</span>
            <span class="muted-note">${result.simulationsRun} sim${
        result.simulationsRun === 1 ? '' : 's'
      } · ${(result.elapsedMs / 1000).toFixed(2)}s</span>
          </div>

          <div class="control-row">
            <div class="solver-hero-metric" style="${
              !result.found && result.testedExactPlacement ? 'color:#fca5a5;' : ''
            }">
              ${heroTitle}
            </div>
            ${parComparison}
          </div>

          <div class="muted-note" style="color:#e2e8f0;">
            ${
              result.found || result.testedExactPlacement
                ? `<strong>${targetLabel}:</strong> ${result.composition} (${result.style})`
                : `Closest attempt (${result.bestCloseAttempt?.budget ?? '?'} pts): ${
                    result.composition || 'None'
                  }`
            }
          </div>

          ${
            result.outcome
              ? `<div class="muted-note">Outcome: <strong style="color:#fbbf24;">${
                  result.outcome.label
                }</strong> (${result.moves.length} turns)</div>`
              : ''
          }

          ${chipsHtml ? `<div class="allocation-chips">${chipsHtml}</div>` : ''}

          <div class="control-grid-2">
            <button type="button" class="btn btn-primary btn-sm" data-action="watch-replay" ${
              hasMoves ? '' : 'disabled'
            }>
              ${replayActive ? 'Restart Replay' : '▶ Watch Replay'}
            </button>
            <button type="button" class="btn btn-sm btn-teal" data-action="play-formation" ${
              result.startState ? '' : 'disabled'
            }>
              ⚔ Play It Yourself
            </button>
          </div>
          <div class="control-grid-2">
            <button type="button" class="btn btn-sm" data-action="load-sandbox" ${
              result.startState ? '' : 'disabled'
            }>
              Open in Sandbox
            </button>
            <button type="button" class="btn btn-sm" data-action="apply-par-builder" ${
              result.found ? '' : 'disabled'
            }>
              Send to Builder
            </button>
          </div>
        </div>
      `;
    }

    this.container.innerHTML = `
      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">
            Min-Points Solver Lab
            ${helpTip('Test your own custom White unit placements directly via Bot vs. Bot, or let the background Web Worker sweep upward from Start Budget to discover the cheapest winning/drawing army.')}
          </h3>
          <span class="badge ${running ? 'gold' : 'teal'}">${
      running ? 'Worker Busy' : 'Worker Ready'
    }</span>
        </div>

        <div class="field">
          <label>Enemy Army Scenario</label>
          <select data-role="scenario" ${running ? 'disabled' : ''}>
            ${scenarioOptions}
          </select>
        </div>

        <div class="control-row" style="font-size:12px;">
          <span>You: <strong style="color:#5eead4;">${activeCounts.wTotal}</strong> (${activeCounts.wPoints}pt) · Enemy: <strong>${activeCounts.bTotal}</strong> (${activeCounts.bPoints}pt)</span>
          <button type="button" class="btn btn-sm ${editBoardMode ? 'btn-primary' : 'btn-teal'}" data-action="toggle-edit-board" ${
      running ? 'disabled' : ''
    }>
            ${editBoardMode ? 'Done Placing' : 'Place Units'}
          </button>
        </div>

        ${boardPaletteHtml}

        ${
          blackInCheckIllegal
            ? `<div class="cap-note" style="color:#fca5a5;border-color:rgba(239,68,68,0.45);background:rgba(239,68,68,0.12);">Black's King cannot already be in check at the start of White's turn. Reposition the attacking White piece before testing.</div>`
            : whiteStartsInCheck
            ? `<div class="cap-note">Heads up: your White King starts in check (White must escape on move 1).</div>`
            : ''
        }

        ${
          hasCustomWhite
            ? `
          <button type="button" class="btn btn-teal btn-block" data-action="test-exact-placement" ${
            running || activeCounts.bTotal === 0 || blackInCheckIllegal ? 'disabled' : ''
          }>
            ▶ Test My Exact Placement (${activeCounts.wPoints} pts · Bot vs. Bot)
          </button>
          <label class="checkbox-row">
            <input type="checkbox" data-role="keep-pinned-white" ${keepPinnedWhite ? 'checked' : ''} ${
                running ? 'disabled' : ''
              } />
            <span>Keep my placed White units locked during auto-solve ${helpTip('When checked, Run Min-Points Solver keeps your placed White pieces on their exact squares and sweeps upward adding minimal extra pieces if needed.')}</span>
          </label>
        `
            : ''
        }

        <div class="field">
          <label>
            <span>Optimization Target ${helpTip('Min Points to Win requires checkmate, king-capture, or elimination. Min Points to Draw searches for stalemate, repetition, insufficient material, or move-cap draws.')}</span>
          </label>
          <div class="segmented">
            <button type="button" class="${target === 'win' ? 'active' : ''}" data-target="win" ${
      running ? 'disabled' : ''
    }>Min Points to Win</button>
            <button type="button" class="${target === 'draw' ? 'active' : ''}" data-target="draw" ${
      running ? 'disabled' : ''
    }>Min Points to Draw</button>
          </div>
        </div>

        ${
          target === 'draw'
            ? `
          <label class="checkbox-row">
            <input type="checkbox" data-role="allow-win-draw" ${allowWinForDraw ? 'checked' : ''} ${
                running ? 'disabled' : ''
              } />
            <span>Also accept White victory as satisfying Draw target</span>
          </label>
        `
            : ''
        }

        <div class="control-grid-2">
          <div class="field">
            <label>
              <span>Start Budget ${helpTip('Lowest point budget to begin sweeping upward from (default 1 pt). The solver automatically stops as soon as it finds the minimum winning/drawing budget.')}</span>
              <strong data-slider-label="start-budget">${startBudget} pt${startBudget === 1 ? '' : 's'}</strong>
            </label>
            <input type="range" min="1" max="${maxBudget}" step="1" value="${startBudget}" style="--slider-pct:${sliderPct(startBudget, 1, maxBudget)}" data-role="start-budget" ${
      running ? 'disabled' : ''
    } />
          </div>
          <div class="field">
            <label>
              <span>Bot Depth ${helpTip('How many turns ahead both simulated bots think. Depth 2 runs fast tactical sweeps; Depth 3 plays sharper but simulates slower.')}</span>
              <strong data-slider-label="solver-depth">Depth ${depth}</strong>
            </label>
            <input type="range" min="1" max="3" step="1" value="${depth}" style="--slider-pct:${sliderPct(depth, 1, 3)}" data-role="solver-depth" ${
      running ? 'disabled' : ''
    } />
          </div>
        </div>

        <details class="advanced-details">
          <summary>Advanced Search Limits (Auto Max ${maxBudget} pts · ${maxSimulations} sims · ${maxPlies} turns)</summary>
          <div class="advanced-details-body">
            <div class="field">
              <label>
                <span>Max Budget Stop-Ceiling ${helpTip('Safety ceiling where the solver gives up if an enemy army cannot be beaten earlier. Auto-sized for you — you rarely need to change this.')}</span>
                <strong data-slider-label="max-budget">${maxBudget} pts</strong>
              </label>
              <input type="range" min="4" max="35" step="1" value="${maxBudget}" style="--slider-pct:${sliderPct(maxBudget, 4, 35)}" data-role="max-budget" ${
      running ? 'disabled' : ''
    } />
            </div>
            <div class="control-grid-2">
              <div class="field">
                <label>
                  <span>Sim Limit ${helpTip('Maximum total Bot vs. Bot games simulated in one run so searches stay fast.')}</span>
                  <strong data-slider-label="max-sims">${maxSimulations} games</strong>
                </label>
                <input type="range" min="15" max="140" step="5" value="${maxSimulations}" style="--slider-pct:${sliderPct(maxSimulations, 15, 140)}" data-role="max-sims" ${
      running ? 'disabled' : ''
    } />
              </div>
              <div class="field">
                <label>
                  <span>Turn Limit ${helpTip('Maximum turns per simulated match before declaring a Turn-Limit Draw.')}</span>
                  <strong data-slider-label="solver-plies">${maxPlies} turns</strong>
                </label>
                <input type="range" min="24" max="100" step="4" value="${maxPlies}" style="--slider-pct:${sliderPct(maxPlies, 24, 100)}" data-role="solver-plies" ${
      running ? 'disabled' : ''
    } />
              </div>
            </div>
          </div>
        </details>

        <div class="field">
          <label>
            <span>Allowed Piece Pool ${helpTip('Restrict which pieces the auto-solver may buy — e.g. turn off Queen (Q) to test a "No Queens" challenge!')}</span>
          </label>
          <div class="chip-row">${piecePoolHtml}</div>
        </div>

        <div class="field">
          <label>
            <span>Auto-Deployment Formations ${helpTip('When the solver auto-places bought pieces in the bottom 2 rows, it tries these layouts. Hover each chip to see exactly where it puts your King, Pawns, and attackers!')}</span>
          </label>
          <div class="chip-row">${styleChipsHtml}</div>
        </div>

        <label class="checkbox-row">
          <input type="checkbox" data-role="include-king" ${includeKing ? 'checked' : ''} ${
      running ? 'disabled' : ''
    } />
          <span>Include free White King (0 pts) in auto-solver</span>
        </label>

        ${
          running
            ? `<button type="button" class="btn btn-danger btn-block" data-action="cancel-solver">Cancel Background Search</button>`
            : `<button type="button" class="btn btn-primary btn-block" data-action="start-solver" ${
                activeCounts.bTotal === 0 || (hasCustomWhite && keepPinnedWhite && blackInCheckIllegal)
                  ? 'disabled'
                  : ''
              }>${
                hasCustomWhite && keepPinnedWhite
                  ? `Run Min-Points Solver (Keep My ${activeCounts.wPoints}pt Units)`
                  : 'Run Min-Points Solver (Web Worker)'
              }</button>`
        }
      </div>

      ${
        running || progress || ladderHtml
          ? `
        <div class="panel-section">
          <div class="section-header">
            <h3 class="section-title">
              Live Budget Sweep
              ${helpTip('Tracks every point tier swept: red = lost, blue = draw, green = win.')}
            </h3>
            <span class="muted-note">${
              progress ? `${progress.simulationsRun} / ${progress.maxSimulations} sims` : ''
            }</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;"></div>
          </div>
          ${
            progress
              ? `
            <div class="control-row" style="font-size:12px;">
              <span>Testing: <strong style="color:#fbbf24;">${progress.currentBudget} pts</strong></span>
              <span>${(progress.elapsedMs / 1000).toFixed(1)}s</span>
            </div>
            <div class="muted-note">Formation: <strong style="color:#e2e8f0;">${progress.currentComposition}</strong> (${progress.style})</div>
            <div class="muted-note">Last Sim: ${progress.lastOutcome}</div>
          `
              : ''
          }
          ${ladderHtml}
        </div>
      `
          : ''
      }

      ${resultHtml}
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const scenario = this.container.querySelector('[data-role="scenario"]');
    if (scenario) {
      scenario.addEventListener('change', (e) => this.actions.onSelectScenario(e.target.value));
    }

    this.container.querySelectorAll('[data-target]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onSelectTarget(btn.dataset.target));
    });

    this.container.querySelectorAll('[data-pool-piece]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onTogglePoolPiece(Number(btn.dataset.poolPiece)));
    });
    this.container.querySelectorAll('[data-pool-style]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onTogglePoolStyle(btn.dataset.poolStyle));
    });
    this.container.querySelectorAll('[data-solver-color]').forEach((btn) => {
      btn.addEventListener('click', () =>
        this.actions.onSelectSolverEditColor(Number(btn.dataset.solverColor))
      );
    });
    this.container.querySelectorAll('[data-solver-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.solverTool;
        this.actions.onSelectSolverEditTool(raw === 'erase' ? 'erase' : Number(raw));
      });
    });

    const allowWin = this.container.querySelector('[data-role="allow-win-draw"]');
    if (allowWin) {
      allowWin.addEventListener('change', (e) =>
        this.actions.onChangeOption('allowWinForDraw', e.target.checked)
      );
    }

    const keepPinned = this.container.querySelector('[data-role="keep-pinned-white"]');
    if (keepPinned) {
      keepPinned.addEventListener('change', (e) =>
        this.actions.onChangeOption('keepPinnedWhite', e.target.checked)
      );
    }

    const startEl = this.container.querySelector('[data-role="start-budget"]');
    const startLabel = this.container.querySelector('[data-slider-label="start-budget"]');
    const maxEl = this.container.querySelector('[data-role="max-budget"]');
    const maxLabel = this.container.querySelector('[data-slider-label="max-budget"]');

    if (startEl) {
      startEl.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        startEl.style.setProperty('--slider-pct', sliderPct(val, Number(startEl.min), Number(startEl.max)));
        if (startLabel) startLabel.textContent = `${val} pt${val === 1 ? '' : 's'}`;
        this.actions.onChangeOption('startBudget', val);
      });
    }
    if (maxEl) {
      maxEl.addEventListener('input', (e) => {
        const val = Number(e.target.value);
        maxEl.style.setProperty('--slider-pct', sliderPct(val, Number(maxEl.min), Number(maxEl.max)));
        if (maxLabel) maxLabel.textContent = `${val} pts`;
        this.actions.onChangeOption('maxBudget', val);
        if (startEl) {
          startEl.max = String(val);
          const curStart = Math.min(Number(startEl.value), val);
          startEl.value = String(curStart);
          startEl.style.setProperty('--slider-pct', sliderPct(curStart, 1, val));
          if (startLabel) startLabel.textContent = `${curStart} pt${curStart === 1 ? '' : 's'}`;
          this.actions.onChangeOption('startBudget', curStart);
        }
      });
    }

    const bindRange = (role, key, formatLabel) => {
      const el = this.container.querySelector(`[data-role="${role}"]`);
      const labelEl = this.container.querySelector(`[data-slider-label="${role}"]`);
      if (el) {
        el.addEventListener('input', (e) => {
          const val = Number(e.target.value);
          el.style.setProperty('--slider-pct', sliderPct(val, Number(el.min), Number(el.max)));
          if (labelEl) labelEl.textContent = formatLabel(val);
          this.actions.onChangeOption(key, val);
        });
      }
    };
    bindRange('max-sims', 'maxSimulations', (v) => `${v} games`);
    bindRange('solver-depth', 'depth', (v) => `Depth ${v}`);
    bindRange('solver-plies', 'maxPlies', (v) => `${v} turns`);

    const incKing = this.container.querySelector('[data-role="include-king"]');
    if (incKing) {
      incKing.addEventListener('change', (e) =>
        this.actions.onChangeOption('includeKing', e.target.checked)
      );
    }

    const actMap = {
      'toggle-edit-board': () => this.actions.onToggleEditBoard(),
      'clear-solver-white': () => this.actions.onClearSolverWhite(),
      'reset-solver-board': () => this.actions.onResetSolverBoard(),
      'test-exact-placement': () => this.actions.onTestExactPlacement(),
      'start-solver': () => this.actions.onStartSolver(),
      'cancel-solver': () => this.actions.onCancelSolver(),
      'watch-replay': () => this.actions.onWatchReplay(),
      'play-formation': () => this.actions.onPlayResultFormation(),
      'load-sandbox': () => this.actions.onLoadResultToSandbox(),
      'apply-par-builder': () => this.actions.onSendResultToBuilder(),
    };
    for (const [act, fn] of Object.entries(actMap)) {
      const el = this.container.querySelector(`[data-action="${act}"]`);
      if (el) el.addEventListener('click', fn);
    }
  }
}
