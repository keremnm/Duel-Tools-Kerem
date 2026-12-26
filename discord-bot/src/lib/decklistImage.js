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
// Each COPY of a card gets its own image in the grid (user request
// 2026-12-26: "do not send the decklist like this [one image + a ×N badge],
// show each instance of a card. if there is 2 in the decklist put two of
// that image, same goes for 3.") -- card IMAGES are still only fetched once
// per unique id and reused for every copy, so this doesn't multiply the
// network/decode work, just how many times an already-loaded image gets
// drawn.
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

// Tries every URL in order and returns the first one that actually loads.
async function loadFirstWorkingImage(urls) {
  for (const url of urls) {
    if (!url) continue;
    try {
      return await loadImage(url);
    } catch (e) {
      // try the next candidate
    }
  }
  return null;
}

// User request 2026-12-26 (screenshot of a blank cell in a decklist image):
// "it failled to capture the image of a card. this isnt acceptable and must
// capture a picture, if it is an alternative artwork or what it needs to be
// adjusted and corrected. never do this." The old version gave up entirely
// the moment deckLegality's ygoprodeck BATCH lookup didn't resolve an id
// (common for some alternate-art passcodes, or just a batch hiccup) and went
// straight to a text placeholder. ygoprodeck serves card art directly off a
// predictable CDN path keyed by the passcode itself, independent of whether
// the batched cardinfo.php lookup resolved that id's metadata -- so this now
// always tries, in order: (1) whatever URL the resolved card record gives,
// (2) the direct CDN "small" image for this exact id, (3) the direct CDN
// full-size image for this exact id. Only if every one of those genuinely
// fails to load does it fall back to the placeholder box -- which should now
// only ever happen for a truly bogus/non-existent passcode, not a real card
// ygoprodeck just didn't return metadata for for.
async function loadCardImage(card, id) {
  const fromCard = card && card.card_images && card.card_images[0] &&
    (card.card_images[0].image_url_small || card.card_images[0].image_url);
  const candidates = [
    fromCard,
    id ? `https://images.ygoprodeck.com/images/cards_small/${id}.jpg` : null,
    id ? `https://images.ygoprodeck.com/images/cards/${id}.jpg` : null,
  ];
  return loadFirstWorkingImage(candidates);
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

/**
 * Renders the decklist to a PNG Buffer.
 * @param {{main:number[], extra:number[], side:number[]}} passcodes
 * @param {Object} cards - id -> ygoprodeck card-info object (from deckLegality.fetchCardsByIds)
 * @param {{playerName?:string, eventName?:string, formatLabel?:string}} meta
 */
async function renderDecklistImage(passcodes, cards, meta = {}) {
  // One entry per COPY (not deduped) -- each instance of a card gets drawn
  // separately, in the order the player's decklist listed them.
  const sections = [
    { key: 'main', label: `Main Deck (${passcodes.main.length})`, items: passcodes.main },
    { key: 'extra', label: `Extra Deck (${passcodes.extra.length})`, items: passcodes.extra },
    { key: 'side', label: `Side Deck (${passcodes.side.length})`, items: passcodes.side },
  ].filter(s => s.items.length > 0);

  const titleH = meta.playerName || meta.eventName ? 34 : 0;
  let height = MARGIN * 2 + titleH;
  for (const s of sections) {
    height += SECTION_HEADER_H + rowsFor(s.items.length) * (CARD_H + GAP) + SECTION_GAP;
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

  // Load every UNIQUE card image across all sections up front, in parallel —
  // registration/submission is already a DM round-trip, no reason to serialize
  // dozens of small image fetches one at a time. The same loaded image is
  // then reused for every copy of that card drawn below.
  const allIds = [...new Set(sections.flatMap(s => s.items))];
  const images = {};
  await Promise.all(allIds.map(async (id) => {
    images[id] = await loadCardImage(cards[id], id);
  }));

  for (const section of sections) {
    ctx.fillStyle = HEADER_COLOR;
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(section.label, MARGIN, y + 18);
    y += SECTION_HEADER_H;

    section.items.forEach((id, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const x = MARGIN + col * (CARD_W + GAP);
      const cellY = y + row * (CARD_H + GAP);
      const img = images[id];
      if (img) {
        ctx.drawImage(img, x, cellY, CARD_W, CARD_H);
      } else {
        const card = cards[id];
        drawPlaceholder(ctx, x, cellY, card ? card.name : `#${id}`);
      }
    });

    y += rowsFor(section.items.length) * (CARD_H + GAP) + SECTION_GAP;
  }

  return canvas.toBuffer('image/png');
}

module.exports = { renderDecklistImage, groupCounts };
