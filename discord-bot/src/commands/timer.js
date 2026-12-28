// /timer — reports time remaining in the current round, in hours and
// minutes. Reads event.roundEndsAt (set by eventstart.js/roundstart.js
// whenever a timed round starts — see server.js's patchable-fields comment)
// rather than the bot's own in-memory setTimeout, which has no way to
// answer "how much is left" and wouldn't survive a bot restart anyway.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('timer')
  .setDescription('Check the time remaining in the current round.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') return interaction.editReply(`\`${eventId}\` isn't live right now.`);
  if (!event.roundEndsAt) {
    return interaction.editReply(`Round ${event.currentRound} of \`${eventId}\` isn't timed (or is a top cut bracket round — those never are).`);
  }

  const remainingMs = event.roundEndsAt - Date.now();
  if (remainingMs <= 0) {
    return interaction.editReply(`⏰ Time's already up for Round ${event.currentRound} of \`${eventId}\`.`);
  }
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const label = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  await interaction.editReply(`⏳ Round ${event.currentRound} of \`${eventId}\`: **${label}** remaining.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
