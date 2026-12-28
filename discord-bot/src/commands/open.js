// /open — admin-only. Reopens signups on a live event that /close paused.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('open')
  .setDescription('(Admin) Open tournament registration.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (!event.registrationClosed) return interaction.editReply(`Registration for \`${eventId}\` is already open.`);
  if (event.status !== 'registration') {
    return interaction.editReply(`\`${eventId}\` is status \`${event.status}\` — reopening won't let anyone \`/join\` until it's back in registration.`);
  }

  try {
    await kdt.updateLiveEvent(eventId, { registrationClosed: false });
  } catch (e) {
    return interaction.editReply(`Couldn't reopen registration: ${e.message}`);
  }
  await interaction.editReply(`🔓 Registration reopened for \`${eventId}\`.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
