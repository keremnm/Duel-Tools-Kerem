// /film — post a player's replays from one specific live event. Optional
// "player" option defaults to the caller. Pulled straight from the event's
// own matches array (already has each match's replay attached once
// reported) — no new server endpoint needed, event-scoped lookups don't
// need the player-registry/discordId resolution /stats and friends use.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { nameOf } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('film')
  .setDescription("Post a player's tournament replays from a live event.")
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('player').setDescription('Defaults to you'));

function replayLink(url, replayId) {
  if (url) return `<${url}>`;
  if (replayId) return `<https://www.duelingbook.com/replay?id=${encodeURIComponent(replayId)}>`;
  return '(no replay)';
}

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const targetUser = interaction.options.getUser('player') || interaction.user;

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }

  const theirMatches = (event.matches || []).filter(m =>
    (m.player1DiscordId === targetUser.id || m.player2DiscordId === targetUser.id) && m.replayId
  ).sort((a, b) => (a.round || 0) - (b.round || 0));

  if (!theirMatches.length) {
    return interaction.editReply(`No replays on file for <@${targetUser.id}> in \`${eventId}\` yet.`);
  }

  const lines = theirMatches.map(m => {
    const oppId = m.player1DiscordId === targetUser.id ? m.player2DiscordId : m.player1DiscordId;
    const oppName = nameOf(event.participants, oppId);
    const label = m.bracketSlot != null ? `Bracket R${m.round}` : `Round ${m.round}`;
    const result = m.winnerDiscordId ? (m.winnerDiscordId === targetUser.id ? 'W' : 'L') : '?';
    return `**${label}** vs ${oppName} (${result}) — ${replayLink(m.replayUrl, m.replayId)}`;
  });

  await interaction.editReply(`🎬 <@${targetUser.id}>'s replays from \`${eventId}\`:\n${lines.join('\n')}`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
