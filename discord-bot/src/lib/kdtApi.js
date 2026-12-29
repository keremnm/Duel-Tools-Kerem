// Thin client over KDT's own API, using the dedicated bot admin account's
// token. Every live-tournament read/write goes through server.js's
// /api/live-events endpoints (see that file's own comment on why — this data
// lives in KDT's database, not a separate one the bot owns), and deck
// lookups go through the existing /api/proxy/deck-ydk endpoint.
'use strict';

const BASE = process.env.KDT_API_BASE;
const TOKEN = process.env.KDT_ADMIN_TOKEN;

// Never logs the real token — just enough (length + first/last few chars)
// to let you visually compare "what the bot has" against "what's in your
// browser's localStorage" without pasting a real secret into Railway's log
// viewer or into chat. Run the matching snippet in your browser console:
//   (t => `len=${t.length} starts="${t.slice(0,6)}" ends="${t.slice(-4)}"`)(localStorage.getItem('dt_token'))
// and compare the result against the "[kdtApi] KDT_ADMIN_TOKEN ..." line in
// this service's boot log. If they don't match, the bot is simply running
// with a different token than the one you last tested in the browser.
function tokenFingerprint(t) {
  if (!t) return '(not set)';
  return `len=${t.length} starts="${t.slice(0, 6)}" ends="${t.slice(-4)}"`;
}
console.log(`[kdtApi] KDT_ADMIN_TOKEN ${tokenFingerprint(TOKEN)}`);
console.log(`[kdtApi] KDT_API_BASE = ${BASE || '(not set)'}`);

function authHeaders() {
  return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN };
}

async function request(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: authHeaders(),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) {
    const msg = (data && data.error) || `KDT API ${method} ${path} returned HTTP ${res.status}`;
    // Logged here (not just thrown) because the command layer replies to
    // the admin with just the message, with nothing in Railway's own log —
    // this line is what actually shows up there for the next time.
    console.error(`[kdtApi] ${method} ${path} -> ${res.status} ${msg} (token ${tokenFingerprint(TOKEN)})`);
    throw new Error(msg);
  }
  return data;
}

module.exports = {
  base: BASE,
  listLiveEvents: () => request('GET', '/live-events'),
  getLiveEvent: (eventId) => request('GET', `/live-events/${encodeURIComponent(eventId)}`),
  createLiveEvent: (payload) => request('POST', '/live-events', payload),
  updateLiveEvent: (eventId, patch) => request('PATCH', `/live-events/${encodeURIComponent(eventId)}`, patch),
  deleteLiveEvent: (eventId) => request('DELETE', `/live-events/${encodeURIComponent(eventId)}`),
  addParticipant: (eventId, payload) => request('POST', `/live-events/${encodeURIComponent(eventId)}/participants`, payload),
  updateParticipant: (eventId, discordId, patch) => request('PATCH', `/live-events/${encodeURIComponent(eventId)}/participants/${encodeURIComponent(discordId)}`, patch),
  createMatches: (eventId, matches) => request('POST', `/live-events/${encodeURIComponent(eventId)}/matches`, { matches }),
  updateMatch: (eventId, matchId, patch) => request('PATCH', `/live-events/${encodeURIComponent(eventId)}/matches/${encodeURIComponent(matchId)}`, patch),
  getStandings: (eventId) => request('GET', `/live-events/${encodeURIComponent(eventId)}/standings`),
  // Existing KDT player registry — used during registration to check "have
  // you played here before" against a DuelingBook username/alias.
  listPlayers: () => request('GET', '/players'),
  // Create-or-update a player's aliases/discordId/etc (used by /username).
  updatePlayerAliases: (name, patch) => request('PATCH', `/players/${encodeURIComponent(name)}/aliases`, patch),
  // Cumulative all-time Elo ratings (used by /leaderboard). Recompute is
  // client-side only (index.html's "🏆 Compute ELO Ratings" admin button) —
  // this just reads whatever was last computed, there's no bot-side trigger.
  getEloAllTime: () => request('GET', '/elo/alltime'),

  // ── Replay import (used by /roundstart and /coverage) ───────────────────
  // Fetches+solves (CapSolver) a DuelingBook replay — this is the genuinely
  // slow call (server.js's own comment: 40-90s when not already cached),
  // which is exactly why callers of this must fire every replay in a round
  // via Promise.allSettled rather than one at a time.
  fetchReplay: (replayId) => request('GET', `/proxy/replay?id=${encodeURIComponent(replayId)}`),
  // Alias-aware existing-batch lookup for one or more player names — the
  // same route the client's own replay-import flows use to avoid creating
  // duplicate profiles for a name that already has one.
  findBatchesByPlayerNames: (names) => request('GET', `/batches/by-player?names=${encodeURIComponent(names.join(','))}`),
  // Accepts either a plain name string (back-compat with the existing
  // replayImport.js call site — becomes {player: name}, name/aliases default
  // server-side) or a full {name, player, aliases} payload (used by
  // dmFlow.js's /register auto-profile-creation, which needs to set the
  // dbUsername as an alias too).
  createBatch: (payload) => request('POST', '/batches', typeof payload === 'string' ? { player: payload } : payload),
  saveReplayToBatch: (batchId, payload) => request('POST', `/batches/${encodeURIComponent(batchId)}/replay`, payload),

  // ── Event Database (used by /coverage) ──────────────────────────────────
  // Create-or-update one permanent db.events[code] record — same endpoint
  // index.html's "Re-sync from CSV"/liveFinishCoverage flows already call.
  // isMiner-gated server-side; the bot's admin token already satisfies that
  // (it already passes the stricter isAdmin checks every other route here
  // requires), so no separate auth concern.
  ensureEvent: (code, payload) => request('POST', `/events/${encodeURIComponent(code)}/ensure`, payload),

  // ── Pending update-notes batch (used by /logupdate and /update) ─────────
  // See server.js's own comment on these routes — a flat admin-only batch
  // that /logupdate appends to and /update posts-then-clears.
  listPendingUpdates: () => request('GET', '/updates/pending'),
  addPendingUpdate: (text, author) => request('POST', '/updates/pending', { text, author }),
  editPendingUpdate: (id, text) => request('PATCH', `/updates/pending/${encodeURIComponent(id)}`, { text }),
  clearPendingUpdates: () => request('DELETE', '/updates/pending'),
};
