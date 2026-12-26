// /manualloss — admin-only equivalent of /loss, for when a player can't or
// won't report it themselves (user request 2026-12-26, alongside /manualwon
// /manualadd /manualdrop). Same "loser reports first" server-side rule as
// /loss — this exists so an admin can satisfy that step on a player's
// behalf; the real winner (or an admin via /manualwon) still confirms after.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { findOpenMatch, extractReplayId } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('manualloss')
  .setDescription('(Admin) Report a loss on a player\'s behalf.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('loser').setDescription('The player who lost').setRequired(true))
  .addUserOption(o => o.setName('winner').setDescription('Who they played').setRequired(true))
  .addStringOption(o => o.setName('replay').setDescription('DuelingBook replay link or id (optional)'));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const loser = interaction.options.getUser('loser');
  const winner = interaction.options.getUser('winner');
  const replayRaw = interaction.options.getString('replay');

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') return interaction.editReply(`\`${eventId}\` isn't live right now.`);

  const match = findOpenMatch(event, loser.id, winner.id);
  if (!match) return interaction.editReply(`No open match between <@${loser.id}> and <@${winner.id}> this round.`);
  if (match.reportedLossAt) return interaction.editReply('This match has already been reported.');

  const patch = { loserDiscordId: loser.id, reportedLoss: true };
  if (replayRaw) {
    const replayId = extractReplayId(replayRaw);
    if (!replayId) return interaction.editReply(`Couldn't read a replay id out of \`${replayRaw}\` — paste the full DuelingBook replay link or just its id.`);
    patch.replayId = replayId;
    patch.replayUrl = replayRaw.trim();
  }

  try {
    await kdt.updateMatch(eventId, match.id, patch);
  } catch (e) {
    return interaction.editReply(`Couldn't save that: ${e.message}`);
  }

  await interaction.editReply(
    `Reported — <@${loser.id}> lost to <@${winner.id}>. <@${winner.id}> (or an admin via \`/manualwon\`) can now confirm the win${patch.replayId ? ' (replay attached)' : ''}.`
  );
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
