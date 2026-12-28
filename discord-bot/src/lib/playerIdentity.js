// Shared Discord-user <-> KDT-player-registry resolution. Extracted from the
// matching logic dmFlow.js already used for /register (name/alias text
// search against kdt.listPlayers()), plus a NEW discordId field this session
// added (2026-12-28) so self-referencing commands (/stats, /profile, /h2h,
// /records with no name given) can resolve "me" without asking every time.
// discordId is set by /username and is just another field on db.players[key]
// — see server.js's PATCH /players/:name/aliases allowlist.
'use strict';

const kdt = require('./kdtApi');

function findByNameOrAlias(players, text) {
  if (!text) return null;
  const lower = text.toLowerCase().trim();
  return players.find(p =>
    (p.name || '').toLowerCase() === lower ||
    (Array.isArray(p.aliases) && p.aliases.some(a => (a || '').toLowerCase() === lower))
  ) || null;
}

function findByDiscordId(players, discordId) {
  if (!discordId) return null;
  return players.find(p => p.discordId === discordId) || null;
}

/** Resolves a command's optional "name" text option against the full player
 * list, falling back to the calling user's own linked profile (via
 * discordId) when no name was given. Returns { player, error } — error is a
 * short user-facing string when resolution fails, player is null then. */
async function resolvePlayer(nameOption, callerDiscordId) {
  let players;
  try {
    players = await kdt.listPlayers();
  } catch (e) {
    return { player: null, error: `Couldn't reach the KDT database: ${e.message}` };
  }
  if (nameOption) {
    const match = findByNameOrAlias(players, nameOption);
    if (!match) return { player: null, error: `No KDT profile found for \`${nameOption}\`.` };
    return { player: match, error: null };
  }
  const own = findByDiscordId(players, callerDiscordId);
  if (!own) {
    return { player: null, error: "You haven't linked a KDT profile yet — run `/username` first, or give a name to look someone else up." };
  }
  return { player: own, error: null };
}

module.exports = { findByNameOrAlias, findByDiscordId, resolvePlayer };
