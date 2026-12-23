/**
 * Viewport-clamped floating Help Tooltip (?) system.
 * Uses event delegation on `[data-tip]` so tooltips never get clipped by
 * scrollable containers (`overflow-y: auto`) and work on hover, focus, and touch.
 */

let popoverEl = null;
let activeTrigger = null;

function ensurePopover() {
  if (popoverEl) return popoverEl;
  popoverEl = document.createElement('div');
  popoverEl.className = 'floating-tooltip hidden';
  popoverEl.setAttribute('role', 'tooltip');
  document.body.appendChild(popoverEl);
  return popoverEl;
}

function positionPopover(trigger) {
  const pop = ensurePopover();
  const text = trigger.getAttribute('data-tip');
  if (!text) return;

  pop.textContent = text;
  pop.classList.remove('hidden');

  const trigRect = trigger.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const margin = 10;

  let left = trigRect.left + trigRect.width / 2 - popRect.width / 2;
  left = Math.max(margin, Math.min(window.innerWidth - popRect.width - margin, left));

  // Prefer above the trigger; flip below if too close to the top edge
  let top = trigRect.top - popRect.height - 9;
  let placedBelow = false;
  if (top < margin) {
    top = trigRect.bottom + 9;
    placedBelow = true;
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.classList.toggle('below', placedBelow);
}

export function hideTooltip() {
  activeTrigger = null;
  if (popoverEl) {
    popoverEl.classList.add('hidden');
  }
}

export function initTooltips() {
  if (typeof document === 'undefined') return;

  const showForEvent = (e) => {
    const trigger = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!trigger) return;
    activeTrigger = trigger;
    positionPopover(trigger);
  };

  const hideIfLeaving = (e) => {
    if (!activeTrigger) return;
    const trigger = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (trigger === activeTrigger) {
      hideTooltip();
    }
  };

  document.addEventListener('pointerover', showForEvent);
  document.addEventListener('pointerout', hideIfLeaving);
  document.addEventListener('focusin', showForEvent);
  document.addEventListener('focusout', hideIfLeaving);
  window.addEventListener('scroll', hideTooltip, true);
  window.addEventListener('resize', hideTooltip);
}

function escapeAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Returns an inline `?` help badge HTML string with hover/focus tooltip text.
 */
export function helpTip(text) {
  const safe = escapeAttr(text);
  return `<span class="help-tip" tabindex="0" role="button" aria-label="Help: ${safe}" data-tip="${safe}">?</span>`;
}
