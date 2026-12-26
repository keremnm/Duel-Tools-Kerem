'use strict';

const kdt = require('./kdtApi');

// Shared by /drop and /manualdrop — marks a participant dropped and, if they
// have an open match this round, auto-forfeits it to their opponent so
// /roundstart isn't blocked on a dangling unreported match. Returns a short
// note to append to the caller's own reply (empty string if there was no
// open match to forfeit).
async function dropParticipantAndForfeit(eventId, event, targetId) {
  await kdt.updateParticipant(eventId, targetId, { dropped: true });

  if (event.status !== 'live') return '';
  const openMatch = (event.matches || []).find(m =>
    m.round === event.currentRound && !m.winnerDiscordId &&
    (m.player1DiscordId === targetId || m.player2DiscordId === targetId)
  );
  if (!openMatch || !openMatch.player1DiscordId || !openMatch.player2DiscordId) return '';

  const winnerId = openMatch.player1DiscordId === targetId ? openMatch.player2DiscordId : openMatch.player1DiscordId;
  try {
    // Satisfy the server's own /loss-before-/won ordering using the dropping
    // player as the (forfeiting) loser, then the opponent as winner — no
    // replay, since there was no game.
    await kdt.updateMatch(eventId, openMatch.id, { loserDiscordId: targetId, reportedLoss: true });
    await kdt.updateMatch(eventId, openMatch.id, { winnerDiscordId: winnerId, reportedWin: true });
    return ` <@${winnerId}> has been awarded a forfeit win this round.`;
  } catch (e) {
    return ` (Couldn't auto-forfeit the current match: ${e.message} — an admin may need to resolve it manually.)`;
  }
}

// Shared by /won, /loss, /drop — finds the current round's open (unreported)
// match between two participants.
function findOpenMatch(event, callerId, opponentId) {
  const matches = (event.matches || []).filter(m => m.round === event.currentRound);
  return matches.find((m) => !m.winnerDiscordId && (
    (m.player1DiscordId === callerId && m.player2DiscordId === opponentId) ||
    (m.player2DiscordId === callerId && m.player1DiscordId === opponentId)
  )) || null;
}

// Mirrors index.html's own existing convention for pulling a replay id out
// of a pasted DuelingBook link (index.html: `(r.replayUrl||'').match(/[?&]id=([^&]+)/)`),
// with a bare-id fallback for someone who pastes just the id itself.
function extractReplayId(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const urlMatch = trimmed.match(/[?&]id=([^&]+)/);
  if (urlMatch) return decodeURIComponent(urlMatch[1]);
  if (/^[A-Za-z0-9_-]+$/.test(trimmed)) return trimmed; // bare id, no URL
  return null;
}

// Shared player-display-name helper — same fallback convention already used
// (duplicated inline) in eventstart.js/roundstart.js/continueTOPcut.js:
// prefer the KDT name, then the raw DuelingBook username, then a Discord
// mention as a last resort for a participant record with neither.
function nameOf(participants, id) {
  if (!id) return null;
  const p = participants && participants[id];
  return (p && (p.kdtPlayerName || p.dbUsername)) || `<@${id}>`;
}

module.exports = { findOpenMatch, extractReplayId, nameOf, dropParticipantAndForfeit };
