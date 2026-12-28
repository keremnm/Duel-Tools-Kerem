// /roundstart — admin-only. Advances a live event to its next round:
// 1. Generates the next round's pairings (Swiss re-pairing by current
//    standings/tiebreaks, SE/DE bracket advancement, or the next
//    precomputed Round Robin round).
// 2. DMs each participant their opponent + DB username (explicit spec).
// 3. Starts the round timer if timed_rounds.
//
// User correction 2026-12-26 ("It should save here and not on a players
// profile UNTIL /coverage is done"): this used to ALSO import every reported
// match's replay straight into the winner's permanent profile batch here,
// every single round (src/lib/replayImport.js, still used by /coverage for
// its own end-of-event import — see that file's own comments). That
// directly conflicted with the live event's own data staying separate from
// permanent player history until /coverage runs, so that call was removed
// from here. Replays are still fully visible live — the site's Live Events
// page scrapes+displays them on demand (index.html: liveGetMatchParsed) and
// persists the parsed summary onto the match record itself, not onto any
// player's profile.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const pairing = require('../lib/pairing');

const data = new SlashCommandBuilder()
  .setName('roundstart')
  .setDescription('Import the previous round\'s replays and start the next round.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID (e.g. S10-PLAYOFFS)').setAutocomplete(true).setRequired(true))
  .addBooleanOption(o => o.setName('force').setDescription('Advance even if not every match from this round has been reported yet'));

function nameOf(participants, id) {
  if (!id) return null;
  const p = participants[id];
  return (p && (p.kdtPlayerName || p.dbUsername)) || `<@${id}>`;
}

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const force = interaction.options.getBoolean('force') || false;

  let event;
  try {
    event = await kdt.getLiveEvent(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') {
    return interaction.editReply(`\`${eventId}\` isn't live right now (status: ${event.status}).`);
  }

  const currentRound = event.currentRound;
  // `round` is a real stored field on every match (server.js: `round: m.round`
  // in the create-matches handler) — /eventstart and this command's own
  // next-round creation both tag every match with the round it belongs to,
  // so this round's matches are exactly the ones matching currentRound.
  // Round Robin is the one format where ALL rounds' matches already exist
  // (created in bulk upfront by /eventstart, since the schedule doesn't
  // depend on results) — filtering by round still picks out just this one.
  const allMatches = event.matches || [];
  const matches = allMatches.filter(m => m.round === currentRound);
  // A /doublematchloss match has no winner (both players lost) but IS
  // resolved — it shouldn't still block /roundstart as "unreported".
  const unreported = matches.filter(m => m.player2DiscordId !== null && !m.winnerDiscordId && !m.doubleLoss);

  if (unreported.length && !force) {
    return interaction.editReply(
      `${unreported.length} match(es) from this round haven't been reported yet. Re-run with \`force: true\` to advance anyway, ` +
      `or wait for: ${unreported.map(m => `${nameOf(event.participants, m.player1DiscordId)} vs ${nameOf(event.participants, m.player2DiscordId)}`).join(', ')}`
    );
  }

  // 1. Generate next round.
  const activeParticipantIds = Object.keys(event.participants).filter(id => !event.participants[id].dropped);
  let nextMatches = [];
  let eventFinished = false;

  if (event.tournamentType === 'swiss') {
    if (currentRound >= event.totalRounds) {
      eventFinished = true;
    } else {
      let standings;
      try { standings = (await kdt.getStandings(eventId)); } catch (e) { standings = null; }
      if (!standings) return interaction.editReply('Could not fetch current standings to build the next round — try again.');
      const priorOpponents = new Map();
      const priorByes = new Set();
      matches.forEach((m) => {
        if (!m.player2DiscordId) { priorByes.add(m.player1DiscordId); return; }
        if (!priorOpponents.has(m.player1DiscordId)) priorOpponents.set(m.player1DiscordId, new Set());
        if (!priorOpponents.has(m.player2DiscordId)) priorOpponents.set(m.player2DiscordId, new Set());
        priorOpponents.get(m.player1DiscordId).add(m.player2DiscordId);
        priorOpponents.get(m.player2DiscordId).add(m.player1DiscordId);
      });
      const standingsFiltered = standings.filter(s => activeParticipantIds.includes(s.discordId)).map(s => ({ id: s.discordId, score: s.score }));
      const { matches: m, bye } = pairing.swissPairings(standingsFiltered, priorOpponents, priorByes);
      nextMatches = m.map(x => ({ player1DiscordId: x.player1, player2DiscordId: x.player2 }));
      if (bye) nextMatches.push({ player1DiscordId: bye, player2DiscordId: null });
    }
  } else if (event.tournamentType === 'se' || event.tournamentType === 'de') {
    const prevForBracket = matches.map(m => ({
      bracketSlot: m.bracketSlot, player1: m.player1DiscordId, player2: m.player2DiscordId, winner: m.winnerDiscordId,
    }));
    const advanced = pairing.advanceSeBracket(prevForBracket);
    // A bracket winner who has since been /dropped can't be paired into the
    // next round either — same rule as Swiss/Round Robin below, per explicit
    // instruction ("once they are dropped they cannot be paired with anyone
    // after that point"). advanceSeBracket itself stays a pure function with
    // no concept of "dropped" (see pairing.js's own header comment), so this
    // is filtered here in the command layer instead. A dropped winner's slot
    // becomes an automatic bye for whoever they'd have faced; if both sides
    // of a match have since dropped, that match vanishes from the bracket.
    const liveAdvanced = advanced
      .map(m => {
        const p1Dropped = m.player1 && event.participants[m.player1] && event.participants[m.player1].dropped;
        const p2Dropped = m.player2 && event.participants[m.player2] && event.participants[m.player2].dropped;
        if (p1Dropped && p2Dropped) return { ...m, player1: null, player2: null };
        if (p1Dropped) return { ...m, player1: m.player2, player2: null };
        if (p2Dropped) return { ...m, player2: null };
        return m;
      })
      .filter(m => m.player1 !== null);
    if (liveAdvanced.length === 1 && liveAdvanced[0].player2 === null) {
      eventFinished = true; // single remaining player with no opponent = champion
    } else {
      nextMatches = liveAdvanced.map(m => ({ player1DiscordId: m.player1, player2DiscordId: m.player2, bracketSlot: m.bracketSlot }));
      if (liveAdvanced.length === 1) eventFinished = false; // final round — still a real match to play
    }
  } else if (event.tournamentType === 'round_robin') {
    if (currentRound >= event.totalRounds) {
      eventFinished = true;
    } else {
      // /eventstart created every round's matches upfront (tagged with
      // their real round numbers) since Round Robin's schedule doesn't
      // depend on results — so the next round's pairings already exist in
      // event.matches; no need to compute or create anything new here.
      const already = allMatches.filter(m => m.round === currentRound + 1);
      if (!already.length) {
        return interaction.editReply(`Couldn't find round ${currentRound + 1}'s pairings on this event — they should have been created by /eventstart. This needs a look.`);
      }
      // That upfront schedule was fixed before anyone could have dropped
      // yet — a player /dropped mid-event still has their remaining
      // scheduled matches sitting in event.matches untouched. Per explicit
      // instruction, a dropped player can never appear in a pairing again:
      // a match where one side has since dropped becomes an automatic bye
      // for whichever side hasn't; if both have dropped, the match is
      // simply omitted.
      nextMatches = already.reduce((out, m) => {
        const p1Dropped = event.participants[m.player1DiscordId] && event.participants[m.player1DiscordId].dropped;
        const p2Dropped = m.player2DiscordId && event.participants[m.player2DiscordId] && event.participants[m.player2DiscordId].dropped;
        if (p1Dropped && p2Dropped) return out;
        if (p1Dropped) { out.push({ player1DiscordId: m.player2DiscordId, player2DiscordId: null }); return out; }
        if (p2Dropped) { out.push({ player1DiscordId: m.player1DiscordId, player2DiscordId: null }); return out; }
        out.push({ player1DiscordId: m.player1DiscordId, player2DiscordId: m.player2DiscordId });
        return out;
      }, []);
    }
  }

  if (eventFinished) {
    try { await kdt.updateLiveEvent(eventId, { status: 'awaiting_coverage' }); } catch (e) { /* non-fatal */ }
    const finishNote = (event.tournamentType === 'se' || event.tournamentType === 'de')
      ? `the bracket is complete — a champion has been decided. Run \`/coverage\` to post final results.`
      : `run \`/continueTOPcut\` to seed a top cut from standings, or \`/coverage\` if this event doesn't cut.`;
    return interaction.editReply(`**${eventId}** has no more rounds to play — ${finishNote}`);
  }

  const nextRound = currentRound + 1;
  try {
    // Round Robin's next-round matches already exist (created in bulk by
    // /eventstart) — only Swiss/SE/DE need their freshly-computed pairings
    // saved as new match records here.
    if (event.tournamentType !== 'round_robin') {
      await kdt.createMatches(eventId, nextMatches.map(m => ({ ...m, round: nextRound })));
    }
    await kdt.updateLiveEvent(eventId, { currentRound: nextRound });
  } catch (e) {
    return interaction.editReply(`Failed to save round ${nextRound}'s pairings: ${e.message}`);
  }

  // 3. DM each participant their opponent + DB username.
  const guild = interaction.guild;
  let dmFailures = 0;
  await Promise.allSettled(nextMatches.map(async (m) => {
    for (const [selfId, oppId] of [[m.player1DiscordId, m.player2DiscordId], [m.player2DiscordId, m.player1DiscordId]]) {
      if (!selfId || !oppId) continue; // bye side has no DM to send
      const oppP = event.participants[oppId];
      try {
        const user = await guild.members.fetch(selfId).then(mem => mem.user);
        await user.send(`Round ${nextRound} of **${event.name}**: your opponent is **${nameOf(event.participants, oppId)}** (DuelingBook: \`${oppP ? oppP.dbUsername : '?'}\`).`);
      } catch (e) {
        dmFailures++;
      }
    }
  }));

  // 4. Post pairings + start timer.
  const embed = new EmbedBuilder()
    .setTitle(`Round ${nextRound}${event.totalRounds ? ` of ${event.totalRounds}` : ''} — ${event.name}`)
    .setDescription(nextMatches.map((m) => {
      const p1 = nameOf(event.participants, m.player1DiscordId);
      const p2 = nameOf(event.participants, m.player2DiscordId);
      return p2 ? `${p1} vs ${p2}` : `${p1} — **BYE**`;
    }).join('\n'))
    .setColor(0xffc24d);

  if (event.mainChatChannelId) {
    try {
      const mainChat = await guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send({
        content: event.playerRoleId ? `<@&${event.playerRoleId}> Round ${nextRound} pairings are up!` : `Round ${nextRound} pairings are up!`,
        embeds: [embed],
      });
      // User correction 2026-12-27: "top cut is not timed rounds" — a
      // single-elimination bracket round (native SE/DE from round 1, or a
      // Swiss event that's since been cut via /continuetopcut — both show up
      // here as tournamentType 'se'/'de') never gets a timer, regardless of
      // what timedRounds/roundMinutes was set to when the event (or its
      // Swiss portion) started. Swiss/Round Robin rounds are unaffected.
      const isBracketRound = event.tournamentType === 'se' || event.tournamentType === 'de';
      if (!isBracketRound && event.timedRounds && event.roundMinutes) {
        const ms = event.roundMinutes * 60 * 1000;
        const t = setTimeout(() => {
          mainChat.send((event.playerRoleId ? `<@&${event.playerRoleId}> ` : '') + `⏰ Time has been called for Round ${nextRound} of **${event.name}**!`).catch(() => {});
        }, ms);
        if (t.unref) t.unref();
        // roundEndsAt (2026-12-28) -- see eventstart.js's matching comment.
        // /timer reads this persisted deadline instead of asking the bot's
        // in-memory setTimeout (which doesn't survive a restart anyway).
        try { await kdt.updateLiveEvent(eventId, { roundEndsAt: Date.now() + ms }); } catch (e) { /* non-fatal */ }
      } else {
        // Not timed this round (untimed event, or just cut to a bracket) --
        // clear any stale deadline from an earlier timed round so /timer
        // correctly reports "no timer" instead of showing old data.
        try { await kdt.updateLiveEvent(eventId, { roundEndsAt: null }); } catch (e) { /* non-fatal */ }
      }
    } catch (e) { /* non-fatal — summarized below */ }
  }

  await interaction.editReply(
    `Round ${nextRound} is live${dmFailures ? ` — couldn't DM ${dmFailures} player(s) (DMs closed?)` : ''}.`
  );
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
