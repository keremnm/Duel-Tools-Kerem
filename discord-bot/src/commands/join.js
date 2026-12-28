// /join — any player, run in the event's own channels. Opens a DM
// conversation (DuelingBook username -> "is this you?" check against KDT's
// existing player registry -> decklist submission + legality check + image)
// handled by src/lib/dmFlow.js. Slash commands can't run inside an actual
// DM with this bot (it's only registered as a guild command), which is why
// this hands off to plain messages the moment the DM opens.
//
// Renamed from /register (user request 2026-12-28, RetroBot-parity guide:
// "/join - Register for an upcoming tournament. (replaces Register)") —
// same exact logic, just a new command name. See DEPRECATED
// commands/register.js for why that file still exists on disk but no
// longer registers anything.
//
// Also doubles as the old /submit command (user request 2026-12-26: "/submit
// / register should be the same function... make them /register and if you
// are already registered if you do /register again it lets you send a new
// decklist"). Running /join when you're already registered for the event
// skips straight to the decklist step instead of the full username/"is this
// you" flow — exactly what /submit used to do on its own.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const dmFlow = require('../lib/dmFlow');

const data = new SlashCommandBuilder()
  .setName('join')
  .setDescription('Register for a live tournament (or resubmit your decklist if you already are).')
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

  if (dmFlow.hasActiveSession(interaction.user.id)) {
    return interaction.editReply("You've already got a registration/decklist conversation in progress in your DMs — finish or let that one time out first.");
  }

  const participant = event.participants && event.participants[interaction.user.id];

  if (participant) {
    // Already registered — go straight to the decklist step (formerly /submit).
    if (event.status !== 'registration' && event.status !== 'live') {
      return interaction.editReply(`\`${eventId}\` isn't accepting decklist updates right now (status: ${event.status}).`);
    }

    let dmChannel;
    try {
      dmChannel = await interaction.user.createDM();
      await dmChannel.send(dmFlow.decklistPrompt(event.name, event.format));
    } catch (e) {
      return interaction.editReply("I couldn't DM you — check that you allow direct messages from server members, then try again.");
    }

    dmFlow.startSession(interaction.user.id, dmChannel, {
      mode: 'submit', eventId, event, step: 'await_decklist',
      dbUsername: participant.dbUsername, kdtPlayerName: participant.kdtPlayerName,
    });

    return interaction.editReply('Check your DMs!');
  }

  // Not registered yet — full username -> decklist flow.
  if (event.status !== 'registration') {
    return interaction.editReply(`\`${eventId}\` isn't open for registration right now (status: ${event.status}).`);
  }
  if (event.registrationClosed) {
    return interaction.editReply(`Registration for \`${eventId}\` is currently closed.`);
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
