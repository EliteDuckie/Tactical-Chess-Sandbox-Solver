/**
 * Background Web Worker for single-move Bot AI search so large boards never block the UI.
 */

import { deserializeState } from '../engine/board.js';
import { SearchEngine } from '../engine/search.js';

const engine = new SearchEngine();

self.onmessage = (event) => {
  const { type, requestId, payload } = event.data || {};
  if (type !== 'COMPUTE_MOVE') return;

  try {
    const state = deserializeState(payload.state);
    const result = engine.search(state, {
      depth: payload.depth,
      timeLimitMs: payload.timeLimitMs,
      nodeLimit: payload.nodeLimit,
    });
    self.postMessage({
      type: 'MOVE_RESULT',
      requestId,
      payload: result,
    });
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      requestId,
      payload: { message: err instanceof Error ? err.message : String(err) },
    });
  }
};
