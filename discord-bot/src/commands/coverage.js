// /coverage — admin-only. Wraps up a finished event: imports EVERY round's
// replays into both players' permanent profiles (not just the final round —
// /roundstart no longer imports anything per-round at all, see that file's
// own header comment on the 2026-12-26 change that moved this here), posts
// a final-results embed, and marks the event finished.
//
// User correction 2026-12-26 ("once coverage is done, the event should move
// from live to event database... decklists should be posted publicly...
// ydk saved to that users profile"): this REPLACES the old design
// philosophy (quoted in a prior version of this comment) that the event's
// EventID tag on each imported replay was enough on its own, with no real
// Event Database entry or public decklist. That part — building each
// player's merged decklist from their replays, classifying it, and
// publishing it to db.events[eventId] — needs classifyFromCards(), which
// only exists client-side (index.html); porting it here blind was already
// judged too risky for replay parsing in general (see replayImport.js's own
// header comment) and doubly so for KDT's whole deck-classification engine.
// So this command does everything it safely can from the bot side (replay
// import, event-finished), and index.html's liveFinishCoverage() does the
// rest — it runs automatically the next time an admin opens this event in
// the Live Events page, since that's the one place the classifier already
// lives and is already tested.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { importAllEventReplays } = require('../lib/replayImport');

const data = new SlashCommandBuilder()
  .setName('coverage')
  .setDescription('Import final replays, post results, and close out a live event.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

function nameOf(participants, id) {
  const p = participants[id];
  return (p && (p.kdtPlayerName || p.dbUsername)) || `<@${id}>`;
}

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event, standings;
  try {
    event = await kdt.getLiveEvent(eventId);
    standings = await kdt.getStandings(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't load \`${eventId}\`: ${e.message}`);
  }
  if (event.status === 'finished') return interaction.editReply(`\`${eventId}\` is already marked finished.`);

  // Every round now, not just the final one — a /doublematchloss match has
  // no winnerDiscordId but IS resolved (same fix already applied to
  // /roundstart's own unreported check; this command never got it before).
  const allMatches = event.matches || [];
  const unreported = allMatches.filter(m => m.player2DiscordId !== null && !m.winnerDiscordId && !m.doubleLoss);
  if (unreported.length) {
    return interaction.editReply(
      `${unreported.length} match(es) aren't reported yet: ` +
      unreported.map(m => `Round ${m.round}: ${nameOf(event.participants, m.player1DiscordId)} vs ${nameOf(event.participants, m.player2DiscordId)}`).join(', ')
    );
  }

  const importResults = await importAllEventReplays(eventId, allMatches, event.participants);
  const okCount = importResults.filter(r => r.status === 'ok').length;
  const errCount = importResults.filter(r => r.status === 'error').length;

  let championLine = '';
  if (event.tournamentType === 'se' || event.tournamentType === 'de') {
    // The true final: the bracket match with the HIGHEST round number that
    // isn't a bye (works whether the event was native SE/DE from round 1 or
    // converted mid-way via /continueTOPcut, since bracket round numbers
    // only ever go up).
    const bracketMatches = allMatches.filter(m => m.bracketSlot !== undefined && m.bracketSlot !== null && m.player2DiscordId !== null);
    const final = bracketMatches.reduce((best, m) => (!best || m.round > best.round) ? m : best, null);
    if (final && final.winnerDiscordId) {
      championLine = `🏆 **Champion: ${nameOf(event.participants, final.winnerDiscordId)}**\n\n`;
    }
  }

  const eligible = standings.filter(r => !r.dropped);
  const standingsLines = eligible.slice(0, 16).map(r => `**${r.rank}.** ${r.name} (${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ''})`);

  try {
    await kdt.updateLiveEvent(eventId, { status: 'finished' });
  } catch (e) {
    return interaction.editReply(`Replays imported, but failed to mark the event finished: ${e.message}`);
  }

  const embed = new EmbedBuilder()
    .setTitle(`${event.name} — Final Results`)
    .setDescription(championLine + standingsLines.join('\n'))
    .setColor(0x5bd16f);

  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send({ embeds: [embed] });
    } catch (e) { /* non-fatal */ }
  }

  await interaction.editReply(
    `\`${eventId}\` closed out — ${okCount} replay(s) imported to player profiles${errCount ? ` (${errCount} failed)` : ''}. Results posted. ` +
    `Open the event once in the Live Events page on the site to publish its decklists to the Event Database — that happens automatically the first time an admin views it.`
  );
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
