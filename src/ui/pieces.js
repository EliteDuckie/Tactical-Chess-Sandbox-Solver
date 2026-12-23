/**
 * Crisp inline SVG chess piece artwork (self-contained, zero external dependencies).
 * Designed for high contrast on both light and dark chessboard tiles.
 */

import { WHITE, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, pieceType, pieceColor } from '../engine/constants.js';

function palette(isWhite) {
  if (isWhite) {
    return {
      fill: '#f8f5ec',
      fillAlt: '#e5dfd1',
      stroke: '#1b2230',
      detail: '#475569',
    };
  }
  return {
    fill: '#1e2636',
    fillAlt: '#131924',
    stroke: '#e2e8f0',
    detail: '#cbd5e1',
  };
}

function renderSvg(type, isWhite) {
  const c = palette(isWhite);
  const sw = isWhite ? '1.8' : '1.65';
  let body = '';

  switch (type) {
    case PAWN:
      body = `
        <circle cx="22.5" cy="13.5" r="5" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}"/>
        <path d="M16.5 21 C18 19 27 19 28.5 21 L26.5 25 C28.5 28 31.5 31 32 36 L13 36 C13.5 31 16.5 28 18.5 25 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <rect x="11" y="36" width="23" height="4" rx="1.8" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    case KNIGHT:
      body = `
        <path d="M14 36 C14 29 17 24 19 21 L14.5 22 C12.5 22.5 11 20.5 12 18.5 L15.5 12.5 C17 10 20 8.5 24 8.5 L26 6.5 L28 9.5 C32.5 12 34 18 33 25 C32.5 29 31.5 32.5 32.5 36 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <circle cx="20.5" cy="14" r="1.4" fill="${c.stroke}"/>
        <path d="M25 14 C28 17 29.5 22 28.5 29" fill="none" stroke="${c.detail}" stroke-width="1.4" stroke-linecap="round"/>
        <rect x="10.5" y="36" width="24" height="4" rx="1.8" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    case BISHOP:
      body = `
        <circle cx="22.5" cy="8" r="2.6" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}"/>
        <path d="M22.5 11 C17 14 14.5 19.5 16.5 25.5 C17.8 28.5 15.5 32 13 36 L32 36 C29.5 32 27.2 28.5 28.5 25.5 C30.5 19.5 28 14 22.5 11 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M19.5 19.5 L25.5 19.5 M22.5 16.5 L22.5 22.5" stroke="${c.detail}" stroke-width="1.7" stroke-linecap="round"/>
        <path d="M16.5 28 L28.5 28" stroke="${c.detail}" stroke-width="1.5" stroke-linecap="round"/>
        <rect x="10.5" y="36" width="24" height="4" rx="1.8" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    case ROOK:
      body = `
        <path d="M12 9 L16 9 L16 12.5 L20 12.5 L20 9 L25 9 L25 12.5 L29 12.5 L29 9 L33 9 L33 16.5 L29.5 19.5 L29.5 31.5 L32.5 36 L12.5 36 L15.5 31.5 L15.5 19.5 L12 16.5 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <line x1="15.5" y1="19.5" x2="29.5" y2="19.5" stroke="${c.detail}" stroke-width="1.5"/>
        <line x1="15.5" y1="31.5" x2="29.5" y2="31.5" stroke="${c.detail}" stroke-width="1.5"/>
        <rect x="10" y="36" width="25" height="4" rx="1.8" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    case QUEEN:
      body = `
        <circle cx="9.5" cy="13" r="2.2" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"/>
        <circle cx="16" cy="9.5" r="2.2" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"/>
        <circle cx="22.5" cy="8" r="2.4" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"/>
        <circle cx="29" cy="9.5" r="2.2" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"/>
        <circle cx="35.5" cy="13" r="2.2" fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.4"/>
        <path d="M10.5 15 L15 26 L16.5 12 L21 25 L22.5 10.5 L24 25 L28.5 12 L30 26 L34.5 15 L31.5 33 L13.5 33 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M13 33 L32 33 L33 36 L12 36 Z" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <rect x="10.5" y="36" width="24" height="4" rx="1.8" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    case KING:
      body = `
        <path d="M21 5 H24 V7.5 H26.8 V10.5 H24 V14 H21 V10.5 H18.2 V7.5 H21 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="1.35" stroke-linejoin="round"/>
        <path d="M22.5 14 C19 14 14 16 12.5 21 C11 26 14 30 15.5 33 L29.5 33 C31 30 34 26 32.5 21 C31 16 26 14 22.5 14 Z"
              fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}" stroke-linejoin="round"/>
        <path d="M22.5 14 L22.5 33" stroke="${c.detail}" stroke-width="1.4"/>
        <path d="M14.5 29 C18.5 27 26.5 27 30.5 29" fill="none" stroke="${c.detail}" stroke-width="1.4"/>
        <rect x="10.5" y="34" width="24" height="6" rx="2" fill="${c.fillAlt}" stroke="${c.stroke}" stroke-width="${sw}"/>
      `;
      break;

    default:
      return '';
  }

  return `<svg class="piece-svg" viewBox="0 0 45 45" aria-hidden="true">${body}</svg>`;
}

const svgCache = new Map();

export function getPieceSvgByType(color, type) {
  const key = `${color}:${type}`;
  if (!svgCache.has(key)) {
    svgCache.set(key, renderSvg(type, color === WHITE));
  }
  return svgCache.get(key);
}

export function getPieceSvg(pieceCode) {
  if (!pieceCode) return '';
  return getPieceSvgByType(pieceColor(pieceCode), pieceType(pieceCode));
}
