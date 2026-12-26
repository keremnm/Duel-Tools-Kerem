// /coverage — admin-only. Wraps up a finished event: imports the final
// round's replays (the one round that never gets swept by a subsequent
// /roundstart, since there's no "next round" to advance into), posts a
// final-results embed, and marks the event finished. Deliberately does NOT
// create or export anything else — the event's EventID is already the
// exact tag every imported replay this whole event was saved under
// (eventLabel), so the finished tournament's history already lives in KDT's
// normal batch/replay data with no separate migration step.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { importRoundReplays } = require('../lib/replayImport');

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

  const finalRoundMatches = (event.matches || []).filter(m => m.round === event.currentRound);
  const unreported = finalRoundMatches.filter(m => m.player2DiscordId !== null && !m.winnerDiscordId);
  if (unreported.length) {
    return interaction.editReply(
      `${unreported.length} match(es) in the final round aren't reported yet: ` +
      unreported.map(m => `${nameOf(event.participants, m.player1DiscordId)} vs ${nameOf(event.participants, m.player2DiscordId)}`).join(', ')
    );
  }

  const importResults = await importRoundReplays(eventId, event.currentRound, finalRoundMatches, event.participants);
  const okCount = importResults.filter(r => r.status === 'ok').length;
  const errCount = importResults.filter(r => r.status === 'error').length;

  let championLine = '';
  if (event.tournamentType === 'se' || event.tournamentType === 'de') {
    const final = finalRoundMatches.find(m => m.player2DiscordId !== null) || finalRoundMatches[0];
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
    `\`${eventId}\` closed out — final round imported (${okCount} replay(s) ok${errCount ? `, ${errCount} failed` : ''}). Results posted.`
  );
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
