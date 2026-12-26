// /manualdrop — admin-only equivalent of /drop user:<someone> (user request
// 2026-12-26, alongside /manualwon /manualloss /manualadd). /drop already
// supported an admin dropping someone else via its optional `user` option,
// but this gives admins an explicit, clearly-labeled command of its own,
// consistent with the other three manual commands. Shares the exact same
// drop+auto-forfeit logic as /drop via lib/matchLookup.js.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { dropParticipantAndForfeit } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('manualdrop')
  .setDescription('(Admin) Drop a player from a live event.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('player').setDescription('The player to drop').setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const player = interaction.options.getUser('player');

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  const participant = event.participants[player.id];
  if (!participant) return interaction.editReply(`<@${player.id}> isn't registered for \`${eventId}\`.`);
  if (participant.dropped) return interaction.editReply(`<@${player.id}> is already dropped.`);

  let forfeitNote;
  try {
    forfeitNote = await dropParticipantAndForfeit(eventId, event, player.id);
  } catch (e) {
    return interaction.editReply(`Couldn't update that: ${e.message}`);
  }

  await interaction.editReply(`<@${player.id}> has been dropped from \`${eventId}\`.${forfeitNote}`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
