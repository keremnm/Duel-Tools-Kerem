// /register — any player, run in the event's own channels. Opens a DM
// conversation (DuelingBook username -> "is this you?" check against KDT's
// existing player registry -> decklist submission + legality check + image)
// handled by src/lib/dmFlow.js. Slash commands can't run inside an actual
// DM with this bot (it's only registered as a guild command), which is why
// this hands off to plain messages the moment the DM opens.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const dmFlow = require('../lib/dmFlow');

const data = new SlashCommandBuilder()
  .setName('register')
  .setDescription('Register for a live tournament.')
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

  if (event.status !== 'registration') {
    return interaction.editReply(`\`${eventId}\` isn't open for registration right now (status: ${event.status}).`);
  }
  if (event.participants && event.participants[interaction.user.id]) {
    return interaction.editReply(`You're already registered for \`${eventId}\` — use \`/submit eventid:${eventId}\` if you want to update your decklist.`);
  }
  if (dmFlow.hasActiveSession(interaction.user.id)) {
    return interaction.editReply("You've already got a registration/decklist conversation in progress in your DMs — finish or let that one time out first.");
  }

  let dmChannel;
  try {
    dmChannel = await interaction.user.createDM();
    await dmChannel.send(`Registering you for **${event.name}** (\`${eventId}\`). What's your DuelingBook username?`);
  } catch (e) {
    return interaction.editReply("I couldn't DM you — check that you allow direct messages from server members, then try again.");
  }

  dmFlow.startSession(interaction.user.id, dmChannel, {
    mode: 'register', eventId, event, step: 'await_username',
  });

  await interaction.editReply('Check your DMs to finish registering!');
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
