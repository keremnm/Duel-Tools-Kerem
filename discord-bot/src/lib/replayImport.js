// Bulk replay import, shared by /roundstart (previous round) and /coverage
// (any stragglers at event end). Explicit requirement: "the replays of that
// previous round get imported automatically into KDT ... needs to BE DONE
// AS FAST AS FUCK" — so every match's replay is fetched in PARALLEL
// (Promise.allSettled, not a sequential loop), since the fetch itself is the
// slow part (server.js: CapSolver-solving an uncached replay takes
// 40-90s), and one match's failure never blocks or fails the others.
//
// Known, deliberate scope cut: this saves the replay with `parsed: null`
// (full raw `allPlays` is still saved — server.js already treats `parsed`
// as fully optional: `const parsedData = data.parsed || null`). It does NOT
// compute the same rich per-game result/score/deck-type summary the site's
// own manual import does — that summary comes from `parseMatch()` in
// index.html (~380 lines) plus roughly a dozen helper functions it calls
// (registerCard, extractCardName, calcDeckChange, buildGameCards, etc.).
// Porting that whole dependency closure blind, with no way to validate it
// against a real DuelingBook replay from this environment, was judged too
// likely to silently produce wrong stats for real tournament history —
// safer to import the real data now and compute/port the summary as a
// focused follow-up than to guess at something that corrupts records
// quietly. Flagged clearly here and in the status report back to the user.
'use strict';

const kdt = require('./kdtApi');

async function getOrCreateBatchId(playerName) {
  const existing = await kdt.findBatchesByPlayerNames([playerName]);
  if (existing && existing.length) return existing[0].id;
  const created = await kdt.createBatch(playerName);
  return created.id;
}

/**
 * @param {Object} match - {matchId, winnerDiscordId, loserDiscordId, replayId}
 * @param {Object} participants - event.participants (discordId -> {kdtPlayerName, dbUsername})
 * @param {string} eventId
 * @param {number|string} round
 */
async function importMatchReplay(match, participants, eventId, round) {
  if (!match.replayId) return { matchId: match.matchId, status: 'skipped', reason: 'no replayId on this match' };

  const winner = participants[match.winnerDiscordId];
  if (!winner) return { matchId: match.matchId, status: 'error', reason: 'winner not found among event participants' };
  const loser = participants[match.loserDiscordId];
  const winnerName = winner.kdtPlayerName || winner.dbUsername;
  const loserName = loser ? (loser.kdtPlayerName || loser.dbUsername) : '';

  try {
    const replay = await kdt.fetchReplay(match.replayId);
    const batchId = await getOrCreateBatchId(winnerName);
    await kdt.saveReplayToBatch(batchId, {
      replayId: match.replayId,
      plays: replay.plays || [],
      allPlays: replay.allPlays || [],
      timedOut: !!replay.timedOut,
      eventLabel: eventId,
      round: String(round),
      oppName: loserName,
      player1: replay.player1 || null,
      player2: replay.player2 || null,
      parsed: null,
    });
    return { matchId: match.matchId, status: 'ok', timedOut: !!replay.timedOut };
  } catch (e) {
    return { matchId: match.matchId, status: 'error', reason: e.message };
  }
}

/** Imports every match in `matches` that has a replayId set, in parallel.
 * Returns one result object per attempted match (skipped ones aren't
 * included) — callers summarize ok/error counts for the admin. */
async function importRoundReplays(eventId, round, matches, participants) {
  const withReplay = matches.filter(m => m.replayId);
  const settled = await Promise.allSettled(
    withReplay.map(m => importMatchReplay(m, participants, eventId, round))
  );
  return settled.map(r => (r.status === 'fulfilled' ? r.value : { status: 'error', reason: String(r.reason && r.reason.message || r.reason) }));
}

/**
 * Saves a single match's replay into BOTH players' permanent batches (not
 * just the winner's — unlike importMatchReplay above, which only exists for
 * the winner because that's all /coverage used to need before the full
 * event-finish migration below existed). Same `parsed: null` scope cut as
 * importMatchReplay: full raw allPlays is saved, no per-game summary is
 * computed bot-side.
 */
async function importMatchReplayBothSides(match, participants, eventId, round) {
  if (!match.replayId) return { matchId: match.id, status: 'skipped', reason: 'no replayId on this match' };
  const p1 = participants[match.player1DiscordId];
  const p2 = match.player2DiscordId ? participants[match.player2DiscordId] : null;
  if (!p1) return { matchId: match.id, status: 'error', reason: 'player1 not found among event participants' };

  try {
    const replay = await kdt.fetchReplay(match.replayId);
    const sides = [{ self: p1, opp: p2 }];
    if (p2) sides.push({ self: p2, opp: p1 });
    for (const { self, opp } of sides) {
      const selfName = self.kdtPlayerName || self.dbUsername;
      const oppName = opp ? (opp.kdtPlayerName || opp.dbUsername) : '';
      const batchId = await getOrCreateBatchId(selfName);
      await kdt.saveReplayToBatch(batchId, {
        replayId: match.replayId,
        plays: replay.plays || [],
        allPlays: replay.allPlays || [],
        timedOut: !!replay.timedOut,
        eventLabel: eventId,
        round: String(round),
        oppName,
        player1: replay.player1 || null,
        player2: replay.player2 || null,
        parsed: null,
      });
    }
    return { matchId: match.id, status: 'ok', timedOut: !!replay.timedOut };
  } catch (e) {
    return { matchId: match.id, status: 'error', reason: e.message };
  }
}

/**
 * The /coverage-time replay migration: every match across EVERY round of the
 * event (not just the final one — /roundstart no longer imports anything
 * per-round, see that file's own header comment), for BOTH players on each
 * match. Used once, when an event is closed out, to move its replays into
 * permanent player history. Parallelized the same way importRoundReplays is,
 * for the same "needs to be done fast" reason.
 */
async function importAllEventReplays(eventId, matches, participants) {
  const withReplay = matches.filter(m => m.replayId);
  const settled = await Promise.allSettled(
    withReplay.map(m => importMatchReplayBothSides(m, participants, eventId, m.round))
  );
  return settled.map(r => (r.status === 'fulfilled' ? r.value : { status: 'error', reason: String(r.reason && r.reason.message || r.reason) }));
}

module.exports = { importRoundReplays, importMatchReplay, importAllEventReplays, importMatchReplayBothSides, getOrCreateBatchId };
