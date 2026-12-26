// /destroy — admin-only, destructive. Tears down everything /create built
// for an event: the category, its 3 channels, the player role, and the KDT
// live-event record itself (including every match/participant on it — the
// already-imported replays/batches are NOT touched, since those live in
// KDT's normal batch data under the EventID tag, same as any other event).
// Requires `confirm:true` so a stray /destroy without it can't nuke
// anything — mirrors the standing "no silent destructive action" rule for
// this bot's own admin-facing surface, not just my own actions.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('destroy')
  .setDescription('Permanently delete a live event and its Discord channels/role.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addBooleanOption(o => o.setName('confirm').setDescription('Must be true — this cannot be undone').setRequired(true));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const confirm = interaction.options.getBoolean('confirm');

  if (!confirm) {
    return interaction.editReply(
      `This permanently deletes \`${eventId}\` — its KDT record, participants, matches, and the Discord category/channels/role \`/create\` made for it. ` +
      `Already-imported replays are kept (they live in KDT's normal batch data, untouched). Re-run with \`confirm: true\` to actually do this.`
    );
  }

  let event;
  try {
    event = await kdt.getLiveEvent(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }

  const guild = interaction.guild;
  const failures = [];
  const discordTargets = [
    ['mainchat channel', event.mainChatChannelId],
    ['judge-call channel', event.judgeCallChannelId],
    ['bot-commands channel', event.botCommandsChannelId],
    ['category', event.categoryChannelId],
  ];
  for (const [label, id] of discordTargets) {
    if (!id) continue;
    try {
      const ch = await guild.channels.fetch(id);
      if (ch) await ch.delete(`/destroy ${eventId} by ${interaction.user.tag}`);
    } catch (e) {
      failures.push(`${label} (${e.message})`);
    }
  }
  if (event.playerRoleId) {
    try {
      const role = await guild.roles.fetch(event.playerRoleId);
      if (role) await role.delete(`/destroy ${eventId} by ${interaction.user.tag}`);
    } catch (e) {
      failures.push(`player role (${e.message})`);
    }
  }

  try {
    await kdt.deleteLiveEvent(eventId);
  } catch (e) {
    return interaction.editReply(`Discord side torn down${failures.length ? ` (with ${failures.length} failure(s): ${failures.join(', ')})` : ''}, but deleting the KDT record failed: ${e.message}`);
  }

  await interaction.editReply(
    `\`${eventId}\` destroyed.` + (failures.length ? ` Couldn't remove: ${failures.join(', ')} — you may need to delete those by hand.` : '')
  );
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
