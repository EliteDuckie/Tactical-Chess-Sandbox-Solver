/**
 * Point-Buy Campaign Panel:
 * - 5 progressive levels (5x5 -> 10x10) + support for saved/shared Custom Levels
 * - Generous max budget with a visual Recommended Par marker & Par Star (★) tracker
 * - Deployment phase with exact point costs (K=0, P=1, N=3, B=3, R=5, Q=9)
 * - Live battle vs bot + post-attempt step-by-step walkthrough with annotations & eval shifts
 */

import {
  WHITE,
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
import { isKingInCheck } from '../engine/rules.js';
import { formatEvalScore } from '../engine/eval.js';
import { getPieceSvgByType } from './pieces.js';
import { helpTip } from './tooltips.js';

const BUY_ORDER = [KING, PAWN, KNIGHT, BISHOP, ROOK, QUEEN];

export class CampaignPanel {
  constructor(containerEl, actions) {
    this.container = containerEl;
    this.actions = actions;
  }

  render(vm) {
    const {
      level,
      savedCustomLevels = [],
      clearedLevels,
      parStars = new Set(),
      phase, // 'deploy' | 'play' | 'finished' | 'walkthrough'
      state,
      selectedTool, // pieceType or 'erase'
      history,
      historyIndex,
      attemptUnlocked,
      lastOutcome,
      deployedCost = 0,
      walkthrough,
      walkthroughStep,
      walkthroughPlaying,
    } = vm;

    const counts = countPieces(state);
    const spent = counts.wPoints;
    const remaining = level.budget - spent;
    const recPts = level.recommendedPoints ?? level.budget;
    const hasKing = counts.wKings === 1;
    const kingInCheckAtDeploy = phase === 'deploy' && hasKing && isKingInCheck(state, WHITE);
    const canStart = hasKing && spent <= level.budget && !kingInCheckAtDeploy;

    const levelCardsHtml = CAMPAIGN_LEVELS.map((lv) => {
      const isActive = lv.id === level.id;
      const isCleared = clearedLevels.has(lv.id);
      const isStar = parStars.has(lv.id);
      return `
        <button type="button" class="level-card ${isActive ? 'active' : ''} ${
        isCleared ? 'cleared' : ''
      } ${isStar ? 'starred' : ''}" data-level-id="${lv.id}" title="Level ${lv.number}: ${lv.title} (Par ${lv.recommendedPoints} / Max ${lv.budget} pts)">
          <span class="lv-num">L${lv.number}</span>
          <span class="lv-dim">${lv.rows}×${lv.cols}</span>
        </button>
      `;
    }).join('');

    const customChipRow =
      savedCustomLevels.length > 0
        ? `
      <div class="field" style="margin-top:4px;">
        <label>Custom / Shared Levels</label>
        <div class="chip-row">
          ${savedCustomLevels
            .slice(0, 6)
            .map(
              (clv) =>
                `<button type="button" class="chip ${level.id === clv.id ? 'active' : ''}" data-custom-level-id="${clv.id}">★ ${clv.title}</button>`
            )
            .join('')}
        </div>
      </div>
    `
        : '';

    let bodyHtml = '';

    if (phase === 'deploy') {
      const pct = Math.min(100, Math.round((spent / Math.max(1, level.budget)) * 100));
      const recPct = Math.min(98, Math.max(4, Math.round((recPts / Math.max(1, level.budget)) * 100)));
      const overPar = spent > recPts;
      const parStatusText =
        spent === 0
          ? `Recommended Par: ${recPts} pts`
          : overPar
          ? `+${spent - recPts} over Par (${recPts} pts) — Exploring`
          : spent === recPts
          ? `At Recommended Par (${recPts} pts) ★`
          : `${recPts - spent} under Par (${recPts} pts) ★`;

      const paletteHtml = BUY_ORDER.map((type) => {
        const cost = POINT_COSTS[type];
        const disabled =
          (type === KING && hasKing) || (type !== KING && cost > remaining);
        const active = selectedTool === type && !disabled;
        return `
          <button type="button" class="palette-item ${active ? 'active' : ''}" data-buy-tool="${type}" ${
          disabled ? 'disabled' : ''
        }>
            <div class="mini-svg">${getPieceSvgByType(WHITE, type)}</div>
            <span class="p-name">${PIECE_NAMES[type]}</span>
            <span class="p-cost">${cost === 0 ? 'FREE (0)' : cost + ' pt' + (cost === 1 ? '' : 's')}</span>
          </button>
        `;
      }).join('');

      bodyHtml = `
        <div class="panel-section">
          <div class="section-header">
            <h3 class="section-title">
              Point-Buy Deployment
              ${helpTip('Place your free King (0 pts) and buy units inside the highlighted bottom 2 rows. You can drag already-placed pieces to reposition them or right-click to refund.')}
            </h3>
            <span class="badge ${hasKing ? 'emerald' : 'gold'}">${
        hasKing ? 'King Placed ✓' : 'Place Free King'
      }</span>
          </div>

          <div class="control-row" style="font-size:12.5px;">
            <span>Spent: <strong>${spent} / ${level.budget} pts</strong></span>
            <span style="color:#5eead4;"><strong>${remaining}</strong> left</span>
          </div>

          <div class="budget-meter-wrap">
            <div class="progress-track" style="position:relative;overflow:visible;">
              <div class="progress-fill ${overPar ? 'over-par' : ''}" style="width:${pct}%;border-radius:999px;"></div>
              <div class="par-marker" style="left:${recPct}%;" title="Recommended Par: ${recPts} pts"></div>
            </div>
            <div class="par-row">
              <span class="par-pill ${overPar ? 'over' : 'under'}">${parStatusText}</span>
              ${helpTip('Recommended Par is the point budget used by the reference solution. You have extra Max Budget to experiment with larger armies, or win at/under Par to earn a ★ Star!')}
            </div>
          </div>

          <div class="palette-grid">${paletteHtml}</div>

          <div class="control-grid-2">
            <button type="button" class="btn btn-sm ${
              selectedTool === 'erase' ? 'btn-danger' : ''
            }" data-buy-tool="erase">Refund / Erase</button>
            <button type="button" class="btn btn-sm" data-action="clear-deploy">Clear Army</button>
          </div>

          ${
            kingInCheckAtDeploy
              ? `<div class="cap-note" style="color:#fca5a5;border-color:rgba(239,68,68,0.45);background:rgba(239,68,68,0.12);">Your King is currently in check! Drag or move your King to a safe deployment square before starting.</div>`
              : `<p class="muted-note">Click teal deployment squares to place · Drag placed pieces to adjust · Right-click to refund.</p>`
          }

          <button type="button" class="btn btn-primary btn-block" data-action="start-battle" ${
            canStart ? '' : 'disabled'
          }>
            Start Battle vs. Bot (Depth ${level.botDepth})
          </button>

          ${
            attemptUnlocked && !level.isCustom
              ? `<button type="button" class="btn btn-teal btn-sm btn-block" data-action="open-walkthrough">Open Unlocked Solution Walkthrough</button>`
              : ''
          }
          ${
            level.isCustom
              ? `<button type="button" class="btn btn-teal btn-sm btn-block" data-action="solve-this-level">⚡ Find Minimum Points in Solver</button>`
              : ''
          }
        </div>
      `;
    } else if (phase === 'play' || phase === 'finished') {
      let logHtml = '<span class="muted-note" style="padding:2px 4px;">Your turn — click or drag a White piece to move.</span>';
      if (history.length > 1) {
        const parts = [];
        for (let i = 1; i < history.length; i++) {
          if (i % 2 === 1) parts.push(`<span class="move-num">${Math.ceil(i / 2)}.</span>`);
          parts.push(
            `<button type="button" class="move-ply ${
              i === historyIndex ? 'active' : ''
            }" data-ply="${i}">${history[i].san}</button>`
          );
        }
        logHtml = parts.join('');
      }

      const earnedStar = lastOutcome && lastOutcome.winner === WHITE && deployedCost <= recPts;

      bodyHtml = `
        <div class="panel-section">
          <div class="section-header">
            <h3 class="section-title">${phase === 'play' ? 'Live Battle vs. Bot' : 'Attempt Complete'}</h3>
            <span class="badge gold">Army: ${deployedCost} pts · Par ${recPts}</span>
          </div>

          ${
            lastOutcome
              ? `<div class="game-banner ${
                  lastOutcome.winner === WHITE ? 'win' : lastOutcome.winner === 0 ? 'draw' : 'loss'
                }">
                  <span>${lastOutcome.label}${earnedStar ? ' — ★ Under/At Par!' : ''}</span>
                </div>`
              : ''
          }

          <div class="move-log">${logHtml}</div>

          <div class="control-grid-2">
            <button type="button" class="btn btn-sm" data-action="retry-deploy">Retry Deployment</button>
            ${
              level.isCustom
                ? `<button type="button" class="btn btn-sm btn-teal" data-action="solve-this-level">⚡ Run Solver</button>`
                : phase === 'play'
                ? `<button type="button" class="btn btn-sm btn-danger" data-action="concede">Resign &amp; View Solution</button>`
                : `<button type="button" class="btn btn-sm btn-primary" data-action="open-walkthrough">View Solution Walkthrough</button>`
            }
          </div>
        </div>
      `;
    } else if (phase === 'walkthrough' && walkthrough) {
      const step = walkthrough.steps[walkthroughStep] || walkthrough.steps[0];
      const totalSteps = walkthrough.steps.length - 1;
      const beforeStr = formatEvalScore(step.evalBefore);
      const afterStr = formatEvalScore(step.evalAfter, step.mateIn);
      const shiftVal = step.evalShift / 100;
      let shiftClass = 'neutral';
      let shiftText = '0.0';
      if (step.mateIn !== null && step.mateIn !== undefined) {
        shiftClass = step.mateIn > 0 ? 'pos' : 'neg';
        shiftText = step.mateIn > 0 ? `Mate in ${step.mateIn}` : `-M${Math.abs(step.mateIn)}`;
      } else if (shiftVal >= 0.15) {
        shiftClass = 'pos';
        shiftText = `▲ +${shiftVal.toFixed(1)}`;
      } else if (shiftVal <= -0.15) {
        shiftClass = 'neg';
        shiftText = `▼ ${shiftVal.toFixed(1)}`;
      }

      const allocHtml = walkthrough.allocation
        .map(
          (a) =>
            `<span class="alloc-chip">${a.name}@<strong>${a.square}</strong> (${a.cost})</span>`
        )
        .join('');

      bodyHtml = `
        <div class="panel-section">
          <div class="section-header">
            <h3 class="section-title">
              Solution Walkthrough
              ${helpTip('Displays the recommended Par point allocation and steps through a verified winning line with per-move evaluation shifts.')}
            </h3>
            <span class="badge emerald">Par ${walkthrough.budgetUsed} / ${walkthrough.budgetMax} pts</span>
          </div>

          <div class="muted-note" style="font-size:11.5px;">Recommended Allocation &amp; Placement:</div>
          <div class="allocation-chips">${allocHtml}</div>

          <div class="walkthrough-card">
            <div class="control-row">
              <strong>${
                walkthroughStep === 0
                  ? 'Step 0 · Deployment Setup'
                  : `Step ${walkthroughStep}/${totalSteps} · ${
                      step.turn === WHITE ? 'White' : 'Black'
                    } ${step.san}`
              }</strong>
              <span class="shift-pill ${shiftClass}" title="Evaluation shift from before to after this move">${
        walkthroughStep === 0 ? `Eval ${afterStr}` : `${beforeStr} → ${afterStr} (${shiftText})`
      }</span>
            </div>
            <p class="muted-note" style="color:#e2e8f0;font-size:12.5px;">${step.annotation}</p>
          </div>

          <div class="control-grid-2">
            <button type="button" class="btn btn-sm" data-action="wt-prev" ${
              walkthroughStep <= 0 ? 'disabled' : ''
            }>◀ Previous</button>
            <button type="button" class="btn btn-sm" data-action="wt-next" ${
              walkthroughStep >= totalSteps ? 'disabled' : ''
            }>Next ▶</button>
          </div>

          <div class="control-grid-2">
            <button type="button" class="btn btn-sm btn-teal" data-action="wt-autoplay">
              ${walkthroughPlaying ? 'Pause Walkthrough' : 'Auto-Play Walkthrough'}
            </button>
            <button type="button" class="btn btn-sm btn-primary" data-action="deploy-solution">
              Try Formation Yourself
            </button>
          </div>

          <button type="button" class="btn btn-sm btn-block" data-action="retry-deploy">
            Back to Custom Deployment
          </button>
        </div>
      `;
    }

    this.container.innerHTML = `
      <div class="panel-section">
        <div class="section-header">
          <h3 class="section-title">Campaign Levels (1–5)</h3>
          <span class="badge teal">${clearedLevels.size}/5 · ${parStars.size}★</span>
        </div>
        <div class="level-list">${levelCardsHtml}</div>
        ${customChipRow}
        <div>
          <div style="font-weight:700;font-size:14px;">${
            level.isCustom ? `★ Custom: ${level.title}` : `Level ${level.number}: ${level.title}`
          }</div>
          <div class="muted-note" style="margin-top:2px;">${level.subtitle} · Enemy: <strong style="color:#f1f5f9;">${level.enemySummary}</strong></div>
          <p class="muted-note" style="margin-top:6px;">${level.tacticalBrief}</p>
        </div>
      </div>
      ${bodyHtml}
    `;

    this._bindEvents();
  }

  _bindEvents() {
    this.container.querySelectorAll('[data-level-id]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onSelectLevel(btn.dataset.levelId));
    });
    this.container.querySelectorAll('[data-custom-level-id]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onSelectCustomLevel(btn.dataset.customLevelId));
    });

    this.container.querySelectorAll('[data-buy-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.buyTool;
        this.actions.onSelectBuyTool(raw === 'erase' ? 'erase' : Number(raw));
      });
    });

    const map = {
      'clear-deploy': () => this.actions.onClearDeploy(),
      'start-battle': () => this.actions.onStartBattle(),
      'retry-deploy': () => this.actions.onRetryDeploy(),
      concede: () => this.actions.onConcede(),
      'open-walkthrough': () => this.actions.onOpenWalkthrough(),
      'wt-prev': () => this.actions.onWalkthroughStep(-1),
      'wt-next': () => this.actions.onWalkthroughStep(1),
      'wt-autoplay': () => this.actions.onToggleWalkthroughPlay(),
      'deploy-solution': () => this.actions.onDeployRecommended(),
      'solve-this-level': () => this.actions.onSendToSolver(),
    };

    for (const [act, fn] of Object.entries(map)) {
      const el = this.container.querySelector(`[data-action="${act}"]`);
      if (el) el.addEventListener('click', fn);
    }

    this.container.querySelectorAll('[data-ply]').forEach((btn) => {
      btn.addEventListener('click', () => this.actions.onJumpToPly(Number(btn.dataset.ply)));
    });
  }
}
