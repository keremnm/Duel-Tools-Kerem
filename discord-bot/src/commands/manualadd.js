// /manualadd — admin-only. Registers a player for a live event directly,
// bypassing the normal DM flow (user request 2026-12-26: "we also need
// /manualwon /manualloss /manualadd /manualdrop where admins can use the
// manual function for these operations"). Useful for a walk-in or a player
// who can't/won't DM the bot themselves. No decklist is collected here —
// the player is added with just a DuelingBook username, and can submit
// their decklist afterward by running /register themselves (which will see
// they're already a participant and skip straight to the decklist step,
// same as any other resubmit).
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('manualadd')
  .setDescription('(Admin) Manually register a player for a live event.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('player').setDescription('The player to register').setRequired(true))
  .addStringOption(o => o.setName('dbusername').setDescription("Their DuelingBook username").setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const player = interaction.options.getUser('player');
  const dbUsername = interaction.options.getString('dbusername').trim();

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'registration') {
    return interaction.editReply(`\`${eventId}\` isn't open for registration right now (status: ${event.status}).`);
  }
  if (event.participants && event.participants[player.id]) {
    return interaction.editReply(`<@${player.id}> is already registered for \`${eventId}\`.`);
  }

  try {
    await kdt.addParticipant(eventId, {
      discordId: player.id, dbUsername, kdtPlayerName: null,
      formatConfirmed: true, decklistSource: null, decklistPasscodes: null, decklistLegal: null,
    });
  } catch (e) {
    return interaction.editReply(`Couldn't register them: ${e.message}`);
  }

  await interaction.editReply(
    `<@${player.id}> has been manually registered for **${event.name}** (DuelingBook: \`${dbUsername}\`). ` +
    `They still need to submit a decklist — they can run \`/register eventid:${eventId}\` themselves to do that.`
  );

  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send(`<@${player.id}> is now registered for **${event.name}**!`);
    } catch (e) {
      console.error('[manualadd] mainchat announcement failed (continuing):', e);
    }
  }
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
