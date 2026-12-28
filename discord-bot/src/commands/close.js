// /close — admin-only. Pauses new signups on a live event without starting
// it (distinct from /eventstart, which both closes registration AND starts
// round 1). Checked by /join in addition to status==='registration'.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('close')
  .setDescription('(Admin) Close tournament registration.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.registrationClosed) return interaction.editReply(`Registration for \`${eventId}\` is already closed.`);

  try {
    await kdt.updateLiveEvent(eventId, { registrationClosed: true });
  } catch (e) {
    return interaction.editReply(`Couldn't close registration: ${e.message}`);
  }
  await interaction.editReply(`🔒 Registration closed for \`${eventId}\` — no new \`/join\` signups until \`/open\` is run.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
