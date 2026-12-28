// /eventstart — admin-only. Locks registration, shuffles the registered
// field 3x (explicit spec: "shuffle the pairings randomly 3 times then the
// event will start"), generates round 1 (Swiss pairings / SE+DE bracket /
// Round Robin schedule via src/lib/pairing.js), assigns the EventIDPlayer
// role to everyone registered, posts pairings to the event's mainchat
// channel, and — if timed_rounds — starts the round timer.
//
// Double Elimination note: this generates round 1 identically to Single
// Elimination (everyone starts in the winners bracket — round 1 is the same
// either way). Losers-bracket progression once a player takes their first
// loss is NOT yet built — that's real additional work (tracking two
// brackets, not one) flagged separately rather than silently skipped.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, GuildScheduledEventStatus } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const pairing = require('../lib/pairing');

const data = new SlashCommandBuilder()
  .setName('eventstart')
  .setDescription('Lock registration and start round 1 of a live tournament.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID (e.g. S10-PLAYOFFS)').setAutocomplete(true).setRequired(true));

function pairingsToText(matches, participants) {
  const nameOf = (id) => id ? ((participants[id] && (participants[id].kdtPlayerName || participants[id].dbUsername)) || `<@${id}>`) : null;
  // Bug fixed 2026-12-26: this read m.player1/m.player2, which don't exist
  // on a match object (the real fields are player1DiscordId/
  // player2DiscordId — see server.js's live-events schema) -- so nameOf()
  // always got undefined and both names, including the bye player's own
  // name, rendered as the literal string "null". Also dropped "Table N:" per
  // user request: "no need to say anything about Tables or #s."
  return matches.map((m) => {
    const p1 = nameOf(m.player1DiscordId);
    const p2 = nameOf(m.player2DiscordId);
    return p2 ? `${p1} vs ${p2}` : `${p1} — **BYE**`;
  }).join('\n');
}

async function assignRoleToAll(guild, discordIds, roleId) {
  const failures = [];
  for (const id of discordIds) {
    try {
      const member = await guild.members.fetch(id);
      await member.roles.add(roleId);
    } catch (e) {
      failures.push(id);
    }
  }
  return failures;
}

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event;
  try {
    event = await kdt.getLiveEvent(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'registration') {
    return interaction.editReply(`\`${eventId}\` has already been started (status: ${event.status}).`);
  }

  // A player can be /dropped while an event is still in registration (rare,
  // but possible) — exclude them from round 1 entirely. Per explicit
  // instruction: "once they are dropped they cannot be paired with anyone
  // after that point." Their registration/decklist data is untouched, just
  // not pulled into the pairing pool.
  const allIds = Object.keys(event.participants || {});
  const discordIds = allIds.filter(id => !event.participants[id].dropped);
  const droppedIds = allIds.filter(id => event.participants[id].dropped);
  if (discordIds.length < 2) {
    return interaction.editReply(`\`${eventId}\` only has ${discordIds.length} active (non-dropped) registered player(s) — need at least 2 to start.`);
  }

  // "shuffle 3 times" — mathematically one good shuffle is as random as
  // three, but this is what the spec asked for and it costs nothing.
  let order = discordIds;
  order = pairing.shuffle(order);
  order = pairing.shuffle(order);
  order = pairing.shuffle(order);

  let matches = [];
  let totalRounds = 1;

  if (event.tournamentType === 'swiss') {
    totalRounds = pairing.roundCountForAttendance(order.length);
    const standings = order.map(id => ({ id, score: 0 }));
    const { matches: m, bye } = pairing.swissPairings(standings, new Map(), new Set());
    matches = m.map(x => ({ round: 1, player1DiscordId: x.player1, player2DiscordId: x.player2 }));
    if (bye) matches.push({ round: 1, player1DiscordId: bye, player2DiscordId: null });
  } else if (event.tournamentType === 'se' || event.tournamentType === 'de') {
    const bracket = pairing.buildSeBracket(order);
    totalRounds = Math.log2(pairing.nextPowerOfTwo(order.length));
    matches = bracket.map((m, i) => ({
      round: 1, player1DiscordId: m.player1, player2DiscordId: m.player2, bracketSlot: i,
    }));
  } else if (event.tournamentType === 'round_robin') {
    // Round Robin's full schedule is deterministic from the player list
    // alone (not from results, unlike Swiss/SE), so it's generated ONCE
    // here and every round's matches are created upfront, each tagged with
    // its real round number — /roundstart then just advances currentRound
    // and reads the already-existing matches for the next round, rather
    // than needing the schedule persisted anywhere separately.
    const schedule = pairing.buildRoundRobinSchedule(order);
    totalRounds = schedule.length;
    matches = schedule.flatMap((roundPairs, i) =>
      roundPairs.map(([a, b]) => ({ round: i + 1, player1DiscordId: a, player2DiscordId: b }))
    );
  } else {
    return interaction.editReply(`Unknown tournament type "${event.tournamentType}".`);
  }

  try {
    await kdt.createMatches(eventId, matches);
    // 'live' matches server.js's own documented status vocabulary
    // (registration | live | finished — see the live-events section header
    // comment) — the website's live-event UI will key its LIVE badge off
    // this exact string, so every bot command needs to agree on it.
    await kdt.updateLiveEvent(eventId, { status: 'live', currentRound: 1, totalRounds });
  } catch (e) {
    return interaction.editReply(`Failed to save round 1 to KDT: ${e.message}`);
  }

  const guild = interaction.guild;

  // Flip Discord's own native Scheduled Event (the server's Events tab) from
  // Scheduled to Active now that the tournament is actually starting — user
  // request 2026-12-26: "when an event is started by the command of the
  // admin, the event should start as well." Best-effort/non-fatal: /create
  // saves discordScheduledEventId when it makes the scheduled event, but an
  // event created before this existed, or one where that save silently
  // failed, just won't have one to flip — not worth blocking /eventstart over.
  if (event.discordScheduledEventId) {
    try {
      const scheduledEvent = await guild.scheduledEvents.fetch(event.discordScheduledEventId);
      if (scheduledEvent && scheduledEvent.isScheduled()) {
        await scheduledEvent.setStatus(GuildScheduledEventStatus.Active);
      }
    } catch (e) {
      console.error('[eventstart] failed to activate the Discord scheduled event (continuing):', e.message);
    }
  }

  let roleFailures = [];
  if (event.playerRoleId) {
    roleFailures = await assignRoleToAll(guild, discordIds, event.playerRoleId);
  }

  // User correction 2026-12-27: "top cut is not timed rounds" — a native
  // Single/Double Elimination event is bracket play from round 1, so it
  // never gets a timer either, same as a Swiss event's bracket rounds after
  // /continuetopcut (see roundstart.js's matching fix). Swiss/Round Robin
  // round 1 is unaffected.
  const isBracketRound = event.tournamentType === 'se' || event.tournamentType === 'de';

  const embed = new EmbedBuilder()
    .setTitle(`🏁 ${event.name} — Round 1`)
    .setDescription(pairingsToText(matches, event.participants))
    .setColor(0xffc24d);
  if (event.timedRounds && !isBracketRound) {
    embed.addFields({ name: 'Round length', value: `${event.roundMinutes} minutes`, inline: true });
  }

  let postedPairings = false;
  if (event.mainChatChannelId) {
    try {
      const mainChat = await guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send({
        content: event.playerRoleId ? `<@&${event.playerRoleId}> Round 1 pairings are up!` : 'Round 1 pairings are up!',
        embeds: [embed],
      });
      postedPairings = true;

      if (!isBracketRound && event.timedRounds && event.roundMinutes) {
        const ms = event.roundMinutes * 60 * 1000;
        const t = setTimeout(() => {
          mainChat.send(
            (event.playerRoleId ? `<@&${event.playerRoleId}> ` : '') + `⏰ Time has been called for Round 1 of **${event.name}**!`
          ).catch(() => {});
        }, ms);
        if (t.unref) t.unref();
        // roundEndsAt (2026-12-28): a persisted deadline, separate from the
        // in-process setTimeout above (which only the bot's own memory
        // knows about and loses on restart) — this is what /timer reads to
        // answer "how much time is left" without needing to ask the bot's
        // live process state at all.
        try { await kdt.updateLiveEvent(eventId, { roundEndsAt: Date.now() + ms }); } catch (e) { /* non-fatal */ }
      }
    } catch (e) {
      postedPairings = false;
    }
  }

  let reply = `**${eventId}** started — Round 1 of ${totalRounds} is live.`;
  if (!postedPairings) reply += '\n(Could not post pairings to the mainchat channel — post them manually.)';
  if (roleFailures.length) reply += `\nCouldn't assign the player role to: ${roleFailures.map(id => `<@${id}>`).join(', ')}`;
  if (droppedIds.length) reply += `\nExcluded ${droppedIds.length} already-dropped player(s) from round 1: ${droppedIds.map(id => `<@${id}>`).join(', ')}`;
  await interaction.editReply(reply);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
