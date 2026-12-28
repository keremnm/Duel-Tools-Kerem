// Shared win/loss tallying for /stats, /h2h, /records. Reads the SAME
// per-replay fields index.html's own buildMatchRecord() treats as ground
// truth (server.js ~2232: an override always wins; otherwise the natural
// parsed result) rather than re-deriving anything from raw play logs —
// deliberately NOT porting parseMatch()/classifyFromCards() here, same
// "too risky to re-implement blind" call made for decklist classification
// and replay importing elsewhere in this bot (see replayImport.js's own
// header comment).
//
// Known limitation, worth stating plainly: a replay the BOT itself imported
// (via /roundstart or /coverage) is saved with `parsed: null` — the website
// backfills real parsed data for these in the background the next time an
// admin's browser is open (index.html's own "legacy allPlays" migration).
// Until that backfill runs, a very recently-finished tournament match won't
// have a `parsed.result` yet and this tally will simply skip it — same as
// how the website's own profile page would show it as "unresolved" in that
// window. Not a permanent gap, just an eventually-consistent one.
'use strict';

function effectiveResult(r) {
  if (!r || (r.omitted || (r.parsed && r.parsed.omitted))) return null;
  const override = r.resultOverride || (r.parsed && r.parsed.resultOverride) || null;
  const natural = r.parsed && r.parsed.result;
  const result = override || natural;
  return (result === 'w' || result === 'l') ? result : null;
}

function replayOppName(r) {
  return (r.parsed && r.parsed.oppName) || r.oppName || '';
}

function replayTimestamp(r) {
  // server.js stamps every replay with savedAt at write time (POST
  // /batches/:id/replay) -- the actual-match-played time isn't tracked
  // separately, but savedAt is a reasonable proxy since replays are almost
  // always saved same-day or within a round or two of being played.
  return r.savedAt || 0;
}

/** All-time win/loss across every batch replay, with per-opponent detail
 * available for /h2h. opponentFilter may be a single name or an array of
 * names/aliases (pass every alias the opponent is known by — a replay's
 * saved oppName can be any of them, not necessarily their canonical name). */
function tally(replays, opponentFilter) {
  let wins = 0, losses = 0, winsVsOpp = 0, lossesVsOpp = 0;
  const oppNames = !opponentFilter ? null
    : (Array.isArray(opponentFilter) ? opponentFilter : [opponentFilter]).filter(Boolean).map(n => n.toLowerCase());
  for (const r of replays || []) {
    const res = effectiveResult(r);
    if (!res) continue;
    if (res === 'w') wins++; else losses++;
    if (oppNames && oppNames.includes(replayOppName(r).toLowerCase())) {
      if (res === 'w') winsVsOpp++; else lossesVsOpp++;
    }
  }
  return { wins, losses, total: wins + losses, winsVsOpp, lossesVsOpp, totalVsOpp: winsVsOpp + lossesVsOpp };
}

/** Last N decided matches, most recent first, each with enough to post a
 * one-line record + replay link. */
function recentMatches(replays, n) {
  const decided = (replays || [])
    .map(r => ({ r, res: effectiveResult(r) }))
    .filter(x => x.res)
    .sort((a, b) => replayTimestamp(b.r) - replayTimestamp(a.r))
    .slice(0, n);
  return decided.map(({ r, res }) => ({
    result: res,
    oppName: replayOppName(r) || 'Unknown',
    eventLabel: r.eventLabel || '',
    round: r.round || '',
    replayId: r.replayId || null,
  }));
}

module.exports = { effectiveResult, replayOppName, tally, recentMatches };
