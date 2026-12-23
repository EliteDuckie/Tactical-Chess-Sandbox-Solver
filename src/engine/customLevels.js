/**
 * Custom Level Builder serialization, URL-hash sharing (zero backend),
 * validation/sanitization, localStorage library, and starter templates.
 */

import {
  BLACK,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  PIECE_KEYS,
  KEY_TO_TYPE,
  POINT_COSTS,
  PIECE_NAMES,
  getSafeDepthCap,
} from './constants.js';
import { clampBoardDim, algebraicToSquare, squareToAlgebraic } from './board.js';

const STORAGE_CUSTOM_LEVELS_KEY = 'tcss_custom_levels_v1';

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Computes a concise human-readable summary of an enemy piece list (e.g. "King + 2 Rooks + 3 Pawns (13 pts)").
 */
export function summarizeEnemyArmy(enemyPieces) {
  const counts = { [KING]: 0, [QUEEN]: 0, [ROOK]: 0, [BISHOP]: 0, [KNIGHT]: 0, [PAWN]: 0 };
  let pts = 0;
  for (const item of enemyPieces) {
    const t = typeof item.type === 'string' ? KEY_TO_TYPE[item.type.toLowerCase()] : item.type;
    if (!t) continue;
    counts[t]++;
    pts += POINT_COSTS[t] || 0;
  }
  const parts = [];
  for (const t of [KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN]) {
    if (counts[t] === 1) parts.push(PIECE_NAMES[t]);
    else if (counts[t] > 1) parts.push(`${counts[t]} ${PIECE_NAMES[t]}s`);
  }
  if (parts.length === 0) return 'Empty (0 pts)';
  return `${parts.join(' + ')} (${pts} pts)`;
}

/**
 * Sanitizes and normalizes a raw custom level definition into a campaign-ready level object.
 */
export function normalizeCustomLevel(raw) {
  const rows = clampBoardDim(raw.rows ?? 6);
  const cols = clampBoardDim(raw.cols ?? 6);
  const cap = getSafeDepthCap(rows, cols);

  const seenSquares = new Set();
  const enemyPieces = [];
  for (const item of raw.enemyPieces || []) {
    const type = typeof item.type === 'string' ? KEY_TO_TYPE[item.type.toLowerCase()] : item.type;
    if (!type || !PIECE_KEYS[type]) continue;
    let sq = -1;
    if (typeof item.square === 'string') {
      sq = algebraicToSquare(item.square, rows, cols);
    } else if (typeof item.sq === 'number' && item.sq >= 0 && item.sq < rows * cols) {
      sq = item.sq;
    }
    if (sq < 0 || seenSquares.has(sq)) continue;
    seenSquares.add(sq);
    enemyPieces.push({
      square: squareToAlgebraic(sq, rows, cols),
      color: BLACK,
      type,
    });
  }

  const budget = Math.max(1, Math.min(60, Math.round(raw.budget ?? 15)));
  const recommendedPoints = Math.max(
    1,
    Math.min(budget, Math.round(raw.recommendedPoints ?? Math.max(1, budget - 4)))
  );
  const botDepth = Math.max(1, Math.min(cap.maxDepth, Math.round(raw.botDepth ?? 2)));
  const maxPlies = Math.max(30, Math.min(200, Math.round(raw.maxPlies ?? 80)));

  const title = String(raw.title || 'Custom Tactical Level').trim().slice(0, 48) || 'Custom Tactical Level';
  const tacticalBrief =
    String(raw.tacticalBrief || 'Defeat the custom enemy formation within your point budget.')
      .trim()
      .slice(0, 220);

  return {
    id: raw.id || `custom-${Date.now().toString(36)}`,
    isCustom: true,
    number: '★',
    title,
    subtitle: `${rows}×${cols} custom community level`,
    rows,
    cols,
    budget,
    recommendedPoints,
    botDepth,
    maxPlies,
    enemySummary: summarizeEnemyArmy(enemyPieces),
    tacticalBrief,
    enemyPieces,
    recommendedPlacement: [],
    recommendedStrategy:
      'Custom community level — run the Min-Points Solver on this scenario to discover an optimal low-cost winning formation!',
  };
}

/**
 * Encodes a custom level into a compact, URL-safe share string.
 */
export function encodeCustomLevel(level) {
  const norm = normalizeCustomLevel(level);
  const payload = {
    v: 1,
    t: norm.title,
    b: norm.tacticalBrief,
    r: norm.rows,
    c: norm.cols,
    g: norm.budget,
    p: norm.recommendedPoints,
    d: norm.botDepth,
    m: norm.maxPlies,
    e: norm.enemyPieces.map((item) => [item.square, PIECE_KEYS[item.type]]),
  };
  return toBase64Url(JSON.stringify(payload));
}

/**
 * Decodes a share code or full URL containing `#level=...` back into a validated custom level.
 * Returns null if invalid.
 */
export function decodeCustomLevel(input) {
  if (!input || typeof input !== 'string') return null;
  let code = input.trim();
  const hashIdx = code.indexOf('#level=');
  if (hashIdx >= 0) {
    code = code.slice(hashIdx + '#level='.length);
  } else if (code.startsWith('level=')) {
    code = code.slice('level='.length);
  }
  // Strip trailing query/fragment noise if any
  code = code.split(/[&#\s]/)[0];
  if (!code) return null;

  try {
    const json = fromBase64Url(code);
    const data = JSON.parse(json);
    if (!data || typeof data !== 'object' || !Array.isArray(data.e)) return null;

    const enemyPieces = data.e
      .filter((pair) => Array.isArray(pair) && pair.length >= 2)
      .map(([square, key]) => ({
        square: String(square),
        color: BLACK,
        type: KEY_TO_TYPE[String(key).toLowerCase()],
      }))
      .filter((item) => Boolean(item.type));

    return normalizeCustomLevel({
      id: `shared-${code.slice(0, 10)}`,
      title: data.t,
      tacticalBrief: data.b,
      rows: data.r,
      cols: data.c,
      budget: data.g,
      recommendedPoints: data.p,
      botDepth: data.d,
      maxPlies: data.m,
      enemyPieces,
    });
  } catch {
    return null;
  }
}

/**
 * Builds a full shareable URL compatible with GitHub Pages project-site subpaths.
 */
export function buildShareUrl(level, baseHref = null) {
  const code = encodeCustomLevel(level);
  const href = baseHref || (typeof window !== 'undefined' ? window.location.href : 'https://eliteduckie.github.io/Custom-Chess-Sandbox-Tactical-Solver/');
  const cleanBase = href.split('#')[0];
  return `${cleanBase}#level=${code}`;
}

export function loadSavedCustomLevels() {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_LEVELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeCustomLevel(item));
  } catch {
    return [];
  }
}

export function saveCustomLevelToStorage(level) {
  const norm = normalizeCustomLevel(level);
  const existing = loadSavedCustomLevels();
  const idx = existing.findIndex((l) => l.id === norm.id);
  if (idx >= 0) existing[idx] = norm;
  else existing.unshift(norm);
  try {
    localStorage.setItem(STORAGE_CUSTOM_LEVELS_KEY, JSON.stringify(existing.slice(0, 24)));
  } catch {
    // Ignore storage quota errors
  }
  return existing.slice(0, 24);
}

export function deleteCustomLevelFromStorage(levelId) {
  const filtered = loadSavedCustomLevels().filter((l) => l.id !== levelId);
  try {
    localStorage.setItem(STORAGE_CUSTOM_LEVELS_KEY, JSON.stringify(filtered));
  } catch {
    // Ignore
  }
  return filtered;
}

export const BUILDER_TEMPLATES = {
  ambush: {
    label: '5×5 Ambush',
    level: {
      title: 'Knight Ambush',
      tacticalBrief: 'Outsmart two flanking Black Knights and a central Bishop on a tight 5×5 grid.',
      rows: 5,
      cols: 5,
      budget: 14,
      recommendedPoints: 9,
      botDepth: 2,
      maxPlies: 60,
      enemyPieces: [
        { square: 'c5', color: BLACK, type: KING },
        { square: 'a5', color: BLACK, type: KNIGHT },
        { square: 'e5', color: BLACK, type: KNIGHT },
        { square: 'c4', color: BLACK, type: BISHOP },
        { square: 'b4', color: BLACK, type: PAWN },
        { square: 'd4', color: BLACK, type: PAWN },
      ],
    },
  },
  fortress: {
    label: '7×7 Fortress',
    level: {
      title: 'Iron Fortress',
      tacticalBrief: 'Break through a Pawn wall backed by twin Rooks guarding the 7th rank.',
      rows: 7,
      cols: 7,
      budget: 24,
      recommendedPoints: 16,
      botDepth: 2,
      maxPlies: 80,
      enemyPieces: [
        { square: 'd7', color: BLACK, type: KING },
        { square: 'c7', color: BLACK, type: ROOK },
        { square: 'e7', color: BLACK, type: ROOK },
        { square: 'b6', color: BLACK, type: PAWN },
        { square: 'c6', color: BLACK, type: PAWN },
        { square: 'd6', color: BLACK, type: PAWN },
        { square: 'e6', color: BLACK, type: PAWN },
        { square: 'f6', color: BLACK, type: PAWN },
      ],
    },
  },
  horde: {
    label: '6×8 Horde',
    level: {
      title: 'Kingless Horde',
      tacticalBrief: 'Eliminate every Black invader before they capture your King (King-Capture / Elimination rules!).',
      rows: 6,
      cols: 8,
      budget: 20,
      recommendedPoints: 14,
      botDepth: 2,
      maxPlies: 80,
      enemyPieces: [
        { square: 'b6', color: BLACK, type: KNIGHT },
        { square: 'd6', color: BLACK, type: BISHOP },
        { square: 'e6', color: BLACK, type: BISHOP },
        { square: 'g6', color: BLACK, type: KNIGHT },
        { square: 'a5', color: BLACK, type: PAWN },
        { square: 'c5', color: BLACK, type: PAWN },
        { square: 'd5', color: BLACK, type: PAWN },
        { square: 'e5', color: BLACK, type: PAWN },
        { square: 'f5', color: BLACK, type: PAWN },
        { square: 'h5', color: BLACK, type: PAWN },
      ],
    },
  },
};
