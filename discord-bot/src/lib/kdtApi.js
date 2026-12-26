// Thin client over KDT's own API, using the dedicated bot admin account's
// token. Every live-tournament read/write goes through server.js's
// /api/live-events endpoints (see that file's own comment on why — this data
// lives in KDT's database, not a separate one the bot owns), and deck
// lookups go through the existing /api/proxy/deck-ydk endpoint.
'use strict';

const BASE = process.env.KDT_API_BASE;
const TOKEN = process.env.KDT_ADMIN_TOKEN;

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
};
