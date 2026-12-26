// Renders a submitted decklist (already parsed + legality-checked by
// deckLegality.js) as a single PNG image DMed back to the player on
// successful /submit — explicit request: "when submitting a decklist to the
// bot in dms, it should send you back an image of the decklist submitted."
//
// Uses @napi-rs/canvas, NOT the "canvas" package — "canvas" is a natively
// compiled module (node-gyp) that failed to even build in this sandbox, and
// would risk the exact kind of silent Railway build failure this project
// already lost a lot of time to once this segment (the Railpack/root-directory
// saga). @napi-rs/canvas ships prebuilt binaries for Railway's platform
// (linux-x64-gnu) — confirmed installing and rendering with zero native
// compilation needed.
//
// Each UNIQUE card is drawn once with a small "×N" badge for duplicates
// (the common decklist-image convention), not drawn N separate times — keeps
// a 40+15+15 card list to a reasonably sized image instead of a huge one.
'use strict';

const { createCanvas, loadImage } = require('@napi-rs/canvas');

const CARD_W = 94;
const CARD_H = 137; // ygoprodeck card art aspect ratio (421:614), scaled down
const GAP = 8;
const COLS = 10;
const SECTION_HEADER_H = 34;
const SECTION_GAP = 20;
const MARGIN = 20;
const BG = '#14141c';
const HEADER_COLOR = '#ffc24d';
const TEXT_COLOR = '#e8e8ec';
const PLACEHOLDER_BG = '#2a2a38';

function rowsFor(count) {
  return Math.max(1, Math.ceil(count / COLS));
}

// Groups passcodes into [{id, count}], preserving first-seen order so the
// image roughly matches the order the player's own file listed them in.
function groupCounts(ids) {
  const order = [];
  const counts = {};
  for (const id of ids) {
    if (!(id in counts)) order.push(id);
    counts[id] = (counts[id] || 0) + 1;
  }
  return order.map(id => ({ id, count: counts[id] }));
}

async function loadCardImage(card) {
  if (!card) return null;
  const url = card.card_images && card.card_images[0] &&
    (card.card_images[0].image_url_small || card.card_images[0].image_url);
  if (!url) return null;
  try {
    return await loadImage(url);
  } catch (e) {
    return null; // fall through to the placeholder box below
  }
}

function drawPlaceholder(ctx, x, y, label) {
  ctx.fillStyle = PLACEHOLDER_BG;
  ctx.fillRect(x, y, CARD_W, CARD_H);
  ctx.strokeStyle = '#444';
  ctx.strokeRect(x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1);
  ctx.fillStyle = '#999';
  ctx.font = '9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = String(label || '?').split(' ');
  let line = '', lines = [];
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > CARD_W - 8 && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  lines = lines.slice(0, 5);
  const lineH = 11;
  const startY = y + CARD_H / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((l, i) => ctx.fillText(l, x + CARD_W / 2, startY + i * lineH));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawCountBadge(ctx, x, y, count) {
  if (count <= 1) return;
  const r = 11;
  const cx = x + CARD_W - r - 3;
  const cy = y + r + 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffc24d';
  ctx.fill();
  ctx.fillStyle = '#14141c';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('×' + count, cx, cy + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/**
 * Renders the decklist to a PNG Buffer.
 * @param {{main:number[], extra:number[], side:number[]}} passcodes
 * @param {Object} cards - id -> ygoprodeck card-info object (from deckLegality.fetchCardsByIds)
 * @param {{playerName?:string, eventName?:string, formatLabel?:string}} meta
 */
async function renderDecklistImage(passcodes, cards, meta = {}) {
  const sections = [
    { key: 'main', label: `Main Deck (${passcodes.main.length})`, groups: groupCounts(passcodes.main) },
    { key: 'extra', label: `Extra Deck (${passcodes.extra.length})`, groups: groupCounts(passcodes.extra) },
    { key: 'side', label: `Side Deck (${passcodes.side.length})`, groups: groupCounts(passcodes.side) },
  ].filter(s => s.groups.length > 0);

  const titleH = meta.playerName || meta.eventName ? 34 : 0;
  let height = MARGIN * 2 + titleH;
  for (const s of sections) {
    height += SECTION_HEADER_H + rowsFor(s.groups.length) * (CARD_H + GAP) + SECTION_GAP;
  }
  const width = MARGIN * 2 + COLS * CARD_W + (COLS - 1) * GAP;

  const canvas = createCanvas(width, Math.round(height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);

  let y = MARGIN;
  if (titleH) {
    ctx.fillStyle = HEADER_COLOR;
    ctx.font = 'bold 18px sans-serif';
    const title = [meta.playerName, meta.formatLabel, meta.eventName].filter(Boolean).join('  •  ');
    ctx.fillText(title, MARGIN, y + 18);
    y += titleH;
  }

  // Load every unique card image across all sections up front, in parallel —
  // registration/submission is already a DM round-trip, no reason to serialize
  // dozens of small image fetches one at a time.
  const allIds = [...new Set(sections.flatMap(s => s.groups.map(g => g.id)))];
  const images = {};
  await Promise.all(allIds.map(async (id) => {
    images[id] = await loadCardImage(cards[id]);
  }));

  for (const section of sections) {
    ctx.fillStyle = HEADER_COLOR;
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(section.label, MARGIN, y + 18);
    y += SECTION_HEADER_H;

    section.groups.forEach((g, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const x = MARGIN + col * (CARD_W + GAP);
      const cellY = y + row * (CARD_H + GAP);
      const img = images[g.id];
      if (img) {
        ctx.drawImage(img, x, cellY, CARD_W, CARD_H);
      } else {
        const card = cards[g.id];
        drawPlaceholder(ctx, x, cellY, card ? card.name : `#${g.id}`);
      }
      drawCountBadge(ctx, x, cellY, g.count);
    });

    y += rowsFor(section.groups.length) * (CARD_H + GAP) + SECTION_GAP;
  }

  return canvas.toBuffer('image/png');
}

module.exports = { renderDecklistImage, groupCounts };
