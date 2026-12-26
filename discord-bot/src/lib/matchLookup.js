'use strict';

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

module.exports = { findOpenMatch, extractReplayId };
