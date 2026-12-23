/**
 * Live vertical Evaluation Bar component displaying White/Black advantage & mate distance.
 */

import { evalToWhitePercent, formatEvalScore } from '../engine/eval.js';
import { helpTip } from './tooltips.js';

export class EvalBar {
  constructor(containerEl) {
    this.container = containerEl;
    this.container.innerHTML = `
      <div class="eval-bar-wrap">
        <div class="eval-score-label" data-role="score">0.0</div>
        <div class="eval-bar" data-role="bar">
          <div class="eval-fill-white" data-role="fill" style="height: 50%;"></div>
          <div class="eval-midline"></div>
        </div>
        ${helpTip('Live Evaluation Bar (White perspective): +1.0 means White is roughly 1 Pawn ahead; -1.0 favors Black; M2 means forced checkmate in 2 moves.')}
      </div>
    `;
    this.barEl = this.container.querySelector('[data-role="bar"]');
    this.fillEl = this.container.querySelector('[data-role="fill"]');
    this.scoreEl = this.container.querySelector('[data-role="score"]');
  }

  update(scoreCp = 0, mateIn = null, flipped = false) {
    const pct = evalToWhitePercent(scoreCp, mateIn);
    this.fillEl.style.height = `${pct.toFixed(1)}%`;
    this.barEl.classList.toggle('flipped', Boolean(flipped));
    const text = formatEvalScore(scoreCp, mateIn);
    this.scoreEl.textContent = text;

    if (mateIn !== null && mateIn !== undefined) {
      this.scoreEl.style.color = mateIn > 0 ? '#4ade80' : '#f87171';
    } else if (scoreCp >= 80) {
      this.scoreEl.style.color = '#4ade80';
    } else if (scoreCp <= -80) {
      this.scoreEl.style.color = '#f87171';
    } else {
      this.scoreEl.style.color = '#f1f5f9';
    }
  }
}
