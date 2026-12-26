// /loss — the LOSER of a match reports first. This is enforced server-side
// (server.js's matches PATCH handler 409s a /won report with no prior
// /loss on the same match: "The loser must report with /loss before the
// winner can report with /won."), so this command exists specifically to
// satisfy that step, not just as an alternate way to report.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { findOpenMatch, extractReplayId } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('loss')
  .setDescription('Report that you lost your match this round.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('opponent').setDescription('Who you played').setRequired(true))
  .addStringOption(o => o.setName('replay').setDescription('DuelingBook replay link or id (optional)'));

async function execute(interaction) {
  // Public, not ephemeral (user request 2026-12-26: "these shouldnt only be
  // seen by the user of the bot. make them public.")
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const opponent = interaction.options.getUser('opponent');
  const replayRaw = interaction.options.getString('replay');

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') return interaction.editReply(`\`${eventId}\` isn't live right now.`);

  const match = findOpenMatch(event, interaction.user.id, opponent.id);
  if (!match) return interaction.editReply(`No open match between you and <@${opponent.id}> this round.`);
  if (match.reportedLossAt) return interaction.editReply('This match has already been reported.');

  const patch = { loserDiscordId: interaction.user.id, reportedLoss: true };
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

  await interaction.editReply(`Reported — <@${opponent.id}> can now run \`/won\` to confirm the win${patch.replayId ? ' (replay attached)' : ''}.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
