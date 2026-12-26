// Shared autocomplete handler for every command's `eventid` string option --
// user request 2026-12-26: "this should have a dropdown of live events to
// submit for, same for /drop same for any that ask for an eventID" (shown a
// screenshot of /submit's plain free-typed eventid box). One shared function
// so every command gets the exact same live-events dropdown rather than
// re-implementing this per command; the chosen VALUE is still just the plain
// EventID string either way, so nothing downstream in any command's
// execute() needs to change -- interaction.options.getString('eventid')
// behaves identically whether the user picked a suggestion or typed it by
// hand (Discord string-option autocomplete never forces the choice; a
// manually-typed EventID not in the list still submits fine).
//
// Discord autocomplete has a hard ~3s response budget and the interaction
// MUST get a .respond() call no matter what (even an empty array) -- there's
// no "ephemeral error reply" fallback like a real slash command has, so
// every failure path here swallows its own error and responds empty rather
// than letting the interaction time out.
'use strict';

const kdt = require('./kdtApi');

// Same "most actionable first" ordering the site's own Live Events list uses
// (index.html's liveRenderList()) -- events you'd actually act on right now
// surface above ones still in registration or already wrapped up.
const STATUS_ORDER = { live: 0, registration: 1, awaiting_coverage: 2, finished: 3 };

async function eventIdAutocomplete(interaction) {
  const focused = (interaction.options.getFocused() || '').trim().toLowerCase();

  let events;
  try {
    events = await kdt.listLiveEvents();
  } catch (e) {
    return interaction.respond([]).catch(() => {});
  }
  const list = Array.isArray(events) ? events : [];

  const matches = list.filter((ev) => {
    if (!focused) return true;
    const hay = `${ev.eventId || ''} ${ev.name || ''}`.toLowerCase();
    return hay.includes(focused);
  });
  matches.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9));

  // Discord caps autocomplete at 25 choices and 100 chars per label.
  const choices = matches.slice(0, 25).map((ev) => {
    const roundLabel = ev.currentRound ? `R${ev.currentRound}${ev.totalRounds ? '/' + ev.totalRounds : ''}` : '';
    const statusLabel = ev.status === 'awaiting_coverage' ? 'awaiting coverage' : (ev.status || '');
    const tail = [statusLabel, roundLabel].filter(Boolean).join(' ');
    let name = [ev.eventId, ev.name, tail].filter(Boolean).join(' — ');
    if (name.length > 100) name = name.slice(0, 97) + '...';
    return { name, value: ev.eventId };
  });

  return interaction.respond(choices).catch(() => {});
}

module.exports = { eventIdAutocomplete };
