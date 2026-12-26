// GOAT-format deck legality checker + deck-list parsing (YDK text, YDKe code,
// DuelingBook deck URL/id). Ported from the client's own banlist and YDK/YDKe
// handling (index.html: FORBIDDEN/LIMITED/SEMILIM/banLimit around line 4298,
// parseYDK ~31627, igtDecodeYdke ~39656) so the bot enforces the exact same
// rules the rest of Duel Tools already uses — one banlist, one source of
// truth, not a second copy that can drift out of sync.
//
// Formats: only GOAT exists as a real banlist today. This module is written
// so a second format can be added later as another entry in FORMATS without
// touching the parsing/legality-checking logic at all.

'use strict';

const FORBIDDEN = new Set([
  'chaos emperor dragon - envoy of the end','fiber jar','magical scientist',
  'makyura the destructor','witch of the black forest','yata-garasu',
  'butterfly dagger - elma','change of heart','confiscation','dark hole',
  "harpie's feather duster",'mirage of nightmare','monster reborn',
  'painful choice','raigeki','the forceful sentry','imperial order',
]);

const LIMITED = new Set([
  'black luster soldier - envoy of the beginning','breaker the magical warrior',
  'cyber jar','dark magician of chaos','d.d. warrior lady',
  'exodia the forbidden one','exiled force','injection fairy lily','jinzo',
  'left arm of the forbidden one','left leg of the forbidden one',
  'morphing jar','protector of the sanctuary','reflect bounder',
  'right arm of the forbidden one','right leg of the forbidden one',
  'sacred phoenix of nephthys','sangan','sinister serpent',
  'tribe-infecting virus','twin-headed behemoth','card destruction',
  'delinquent duo','graceful charity','heavy storm','lightning vortex',
  'mage power','mystical space typhoon','pot of greed','premature burial',
  'snatch steal','swords of revealing light','united we stand',
  'call of the haunted','ceasefire','deck devastation virus','magic cylinder',
  'mirror force','reckless greed','ring of destruction','torrential tribute',
]);

const SEMILIM = new Set([
  'abyss soldier','dark scorpion - chick the yellow','manticore of darkness',
  'marauding captain','night assailant','vampire lord','creature swap',
  'emergency provisions','level limit - area b','nobleman of crossout',
  'reinforcement of the army','upstart goblin','good goblin housekeeping',
  'gravity bind','last turn',
]);

function banLimit(name) {
  const n = (name || '').toLowerCase().trim();
  if (FORBIDDEN.has(n)) return 0;
  if (LIMITED.has(n)) return 1;
  if (SEMILIM.has(n)) return 2;
  return 3;
}

const FORMATS = {
  GOAT: {
    label: 'GOAT Format',
    banLimit,
    mainMin: 40, mainMax: 60,
    extraMax: 15,
    sideMax: 15,
  },
};

// ── YDK text parsing (main/extra/side passcodes) ────────────────────────────
// Extends the client's parseYDK (which only kept main, for classification)
// to keep all three sections, since legality needs extra+side counts too.
function parseYdkText(text) {
  const out = { main: [], extra: [], side: [] };
  let sec = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const t = rawLine.trim();
    if (t === '#main') { sec = 'main'; continue; }
    if (t === '#extra') { sec = 'extra'; continue; }
    if (t === '!side') { sec = 'side'; continue; }
    if (t.startsWith('#') || t.startsWith('!')) { sec = null; continue; }
    if (sec && /^\d+$/.test(t)) out[sec].push(parseInt(t, 10));
  }
  return out;
}

// ── YDKe code decoding ───────────────────────────────────────────────────────
// Format: ydke:///<main_b64>!<extra_b64>!<side_b64>!  (each section is a
// contiguous run of little-endian uint32 passcodes). Node has no atob/btoa,
// so base64 goes through Buffer instead of the browser's atob() the client
// version uses.
function decodeYdke(code) {
  try {
    const trimmed = String(code || '').trim();
    // The scheme is "ydke://" (two slashes, like any other URI) — NOT a
    // fixed "ydke:///" (three). A YDKe code often LOOKS like it has three
    // slashes because the main section's own base64 data frequently
    // happens to start with "/" (a valid base64 character) right after the
    // two real scheme slashes. Treating that third "/" as part of a fixed
    // prefix (confirmed broken against a real test deck: "ydke:///7pZB...")
    // silently eats one real data character whenever a deck's encoding
    // starts that way, shifting every subsequent 4-byte group and
    // corrupting the entire decode into unrelated garbage ids — with no
    // error thrown, since any 4-byte-aligned garbage still "decodes" to
    // *some* number. Stripping exactly "ydke://" (7 chars) handles both
    // cases correctly, whether or not the data itself starts with "/".
    if (!trimmed.startsWith('ydke://')) return null;
    const inner = trimmed.slice('ydke://'.length);
    const parts = inner.split('!');
    if (parts.length < 3) return null;
    const decodeSection = (b64) => {
      if (!b64 || !b64.trim()) return [];
      // YDKe uses URL-safe base64 (- and _ instead of + and /)
      const s = b64.trim().replace(/-/g, '+').replace(/_/g, '/');
      const buf = Buffer.from(s, 'base64');
      const ids = [];
      for (let i = 0; i + 3 < buf.length; i += 4) {
        const id = buf.readUInt32LE(i);
        if (id > 0) ids.push(id >>> 0);
      }
      return ids;
    };
    return {
      main: decodeSection(parts[0]),
      extra: decodeSection(parts[1]),
      side: decodeSection(parts[2]),
    };
  } catch (e) {
    return null;
  }
}

// ── DuelingBook deck URL/id → deck id ────────────────────────────────────────
// Accepts a full https://www.duelingbook.com/deck?id=NNNN URL, or a bare id.
function extractDuelingBookDeckId(input) {
  const s = String(input || '').trim();
  const m = s.match(/deck\?id=(\d+)/);
  if (m) return m[1];
  const digitsOnly = s.replace(/\D/g, '');
  return digitsOnly || null;
}

// Fetches a DuelingBook deck's YDK text through KDT's OWN existing proxy
// endpoint (server.js already exposes GET /api/proxy/deck-ydk?id=<id> for
// exactly this — see index.html's Event Decklists admin panel, which already
// calls it the same way). Reusing this means the bot needs zero new
// server.js surface for DB-URL deck submissions.
async function fetchDuelingBookDeckYdk(kdtApiBase, deckId) {
  const res = await fetch(`${kdtApiBase}/proxy/deck-ydk?id=${encodeURIComponent(deckId)}`);
  if (!res.ok) throw new Error(`KDT deck proxy returned HTTP ${res.status}`);
  return res.text();
}

// ── Card name/type resolution ───────────────────────────────────────────────
// Same ygoprodeck batched-by-id lookup the client's igtFetchCardsByIds uses
// (In-Game Tools deck builder), so card names/types/frameType line up with
// what the rest of Duel Tools already shows.
async function fetchCardsByIds(ids) {
  const unique = [...new Set(ids)];
  const map = {};
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50);
    try {
      const res = await fetch('https://db.ygoprodeck.com/api/v7/cardinfo.php?id=' + batch.join(','));
      if (!res.ok) continue;
      const data = await res.json();
      (data.data || []).forEach((c) => { map[c.id] = c; });
    } catch (e) {
      // best-effort — a card we can't resolve just can't be named in the
      // legality report below; counts (section sizes, per-copy limits by
      // passcode) still work without it.
    }
  }
  return map;
}

// ── The actual legality check ───────────────────────────────────────────────
// `passcodes` is {main:[ids], extra:[ids], side:[ids]} (from parseYdkText or
// decodeYdke). Returns {legal, errors: [string], warnings: [string], cards}.
// `cards` is the resolved id -> card-info map (handy for later formatting,
// e.g. showing the registrant their decklist back).
async function checkLegality(passcodes, formatKey) {
  const format = FORMATS[(formatKey || 'GOAT').toUpperCase()];
  if (!format) {
    return { legal: false, errors: [`Unknown format "${formatKey}".`], warnings: [], cards: {} };
  }

  const errors = [];
  const warnings = [];

  const mainCount = passcodes.main.length;
  const extraCount = passcodes.extra.length;
  const sideCount = passcodes.side.length;

  if (mainCount < format.mainMin || mainCount > format.mainMax) {
    errors.push(`Main deck has ${mainCount} cards — must be ${format.mainMin}-${format.mainMax}.`);
  }
  if (extraCount > format.extraMax) {
    errors.push(`Extra deck has ${extraCount} cards — max is ${format.extraMax}.`);
  }
  if (sideCount > format.sideMax) {
    errors.push(`Side deck has ${sideCount} cards — max is ${format.sideMax}.`);
  }

  const allIds = [...passcodes.main, ...passcodes.extra, ...passcodes.side];
  const cards = await fetchCardsByIds(allIds);

  // Per-card copy limits apply across the WHOLE deck (main+extra+side
  // combined) — same convention the real banlist enforces in paper/DB play.
  const counts = {};
  allIds.forEach((id) => { counts[id] = (counts[id] || 0) + 1; });

  for (const [idStr, count] of Object.entries(counts)) {
    const id = Number(idStr);
    const card = cards[id];
    const name = card ? card.name : null;
    if (!name) {
      warnings.push(`Couldn't resolve card id ${id} against ygoprodeck — skipped its copy-limit check.`);
      continue;
    }
    const limit = format.banLimit(name);
    if (count > limit) {
      const limitLabel = limit === 0 ? 'forbidden' : `limited to ${limit}`;
      errors.push(`${name} is ${limitLabel} in ${format.label} — deck has ${count}.`);
    }
  }

  return { legal: errors.length === 0, errors, warnings, cards, mainCount, extraCount, sideCount };
}

// ── Top-level entry point used by the registration DM flow ─────────────────
// `input` is whatever the player pasted: a YDKe code, raw YDK text, or a
// DuelingBook deck URL/id. kdtApiBase is only needed for the DB-URL case.
async function checkSubmittedDecklist(input, formatKey, kdtApiBase) {
  const raw = String(input || '').trim();
  let passcodes = null;
  let source = null;

  if (raw.startsWith('ydke://')) {
    // Two slashes, not three -- see decodeYdke()'s own comment above for why
    // requiring "ydke:///" here would silently reject/misroute any valid
    // code whose main-section data doesn't happen to start with "/".
    passcodes = decodeYdke(raw);
    source = 'ydke';
    if (!passcodes) {
      return { legal: false, errors: ['That YDKe code could not be decoded — check it was copied in full.'], warnings: [], cards: {} };
    }
  } else if (/duelingbook\.com\/deck/i.test(raw) || /^\d+$/.test(raw)) {
    const deckId = extractDuelingBookDeckId(raw);
    if (!deckId) {
      return { legal: false, errors: ['Could not find a deck id in that DuelingBook link.'], warnings: [], cards: {} };
    }
    source = 'duelingbook:' + deckId;
    const ydkText = await fetchDuelingBookDeckYdk(kdtApiBase, deckId);
    passcodes = parseYdkText(ydkText);
  } else if (/#main/.test(raw)) {
    passcodes = parseYdkText(raw);
    source = 'ydk';
  } else {
    return { legal: false, errors: ['Unrecognized format — send a YDKe code (ydke:///...), a .ydk file\'s contents, or a duelingbook.com/deck?id=... link.'], warnings: [], cards: {} };
  }

  const result = await checkLegality(passcodes, formatKey);
  result.source = source;
  result.passcodes = passcodes;
  return result;
}

module.exports = {
  FORMATS,
  banLimit,
  parseYdkText,
  decodeYdke,
  extractDuelingBookDeckId,
  fetchDuelingBookDeckYdk,
  fetchCardsByIds,
  checkLegality,
  checkSubmittedDecklist,
};
