// /submit — for a player who's already registered and wants to (re)submit
// their decklist (e.g. they changed their build before the event starts).
// Skips straight to the decklist step in dmFlow.js — no username/"is this
// you" step, since that was already settled at /register time.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const dmFlow = require('../lib/dmFlow');

const data = new SlashCommandBuilder()
  .setName('submit')
  .setDescription('Submit or update your decklist for an event you\'re registered for.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID (e.g. S10-PLAYOFFS)').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event;
  try {
    event = await kdt.getLiveEvent(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }

  const participant = event.participants && event.participants[interaction.user.id];
  if (!participant) {
    return interaction.editReply(`You're not registered for \`${eventId}\` yet — use \`/register eventid:${eventId}\` first.`);
  }
  if (event.status !== 'registration' && event.status !== 'live') {
    return interaction.editReply(`\`${eventId}\` isn't accepting decklist updates right now (status: ${event.status}).`);
  }
  if (dmFlow.hasActiveSession(interaction.user.id)) {
    return interaction.editReply("You've already got a registration/decklist conversation in progress in your DMs — finish or let that one time out first.");
  }

  let dmChannel;
  try {
    dmChannel = await interaction.user.createDM();
    await dmChannel.send(`Send your updated decklist for **${event.name}** (\`${event.format}\`) — a YDKe code, .ydk file contents, or a duelingbook.com/deck?id=... link.`);
  } catch (e) {
    return interaction.editReply("I couldn't DM you — check that you allow direct messages from server members, then try again.");
  }

  dmFlow.startSession(interaction.user.id, dmChannel, {
    mode: 'submit', eventId, event, step: 'await_decklist',
    dbUsername: participant.dbUsername, kdtPlayerName: participant.kdtPlayerName,
  });

  await interaction.editReply('Check your DMs!');
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
