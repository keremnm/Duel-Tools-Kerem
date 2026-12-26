// /drop — self-drop (any participant) or admin-drop (name someone else,
// requires Manage Server). If the dropped player has an open match this
// round, the opponent is auto-awarded the win as a forfeit (so the round
// can still close out normally at the next /roundstart) rather than
// leaving a dangling unreported match that would block `/roundstart`
// without `force`. The actual drop+forfeit logic is shared with
// /manualdrop via lib/matchLookup.js's dropParticipantAndForfeit().
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { dropParticipantAndForfeit } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('drop')
  .setDescription('Drop from a live event.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('user').setDescription('(Admin only) drop someone else instead of yourself'));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const targetUser = interaction.options.getUser('user');

  if (targetUser && targetUser.id !== interaction.user.id) {
    if (!interaction.memberPermissions || !interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.editReply('Only an admin can drop someone else.');
    }
  }
  const targetId = targetUser ? targetUser.id : interaction.user.id;

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  const participant = event.participants[targetId];
  if (!participant) return interaction.editReply(`<@${targetId}> isn't registered for \`${eventId}\`.`);
  if (participant.dropped) return interaction.editReply(`<@${targetId}> is already dropped.`);

  let forfeitNote;
  try {
    forfeitNote = await dropParticipantAndForfeit(eventId, event, targetId);
  } catch (e) {
    return interaction.editReply(`Couldn't update that: ${e.message}`);
  }

  await interaction.editReply(`<@${targetId}> has been dropped from \`${eventId}\`.${forfeitNote}`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
