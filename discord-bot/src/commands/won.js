// /won — the WINNER confirms the result and attaches the replay (per the
// original spec: "the winner then does /Won pastes the replay and tags
// their opponent"). Server-side this requires the loser to have already
// reported via /loss on the same match — if they haven't, this surfaces
// that clearly instead of a raw 409.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { findOpenMatch, extractReplayId } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('won')
  .setDescription('Report that you won your match this round.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('opponent').setDescription('Who you played').setRequired(true))
  .addStringOption(o => o.setName('replay').setDescription('DuelingBook replay link or id'));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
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

  const patch = { winnerDiscordId: interaction.user.id, loserDiscordId: opponent.id, reportedWin: true };
  if (replayRaw) {
    const replayId = extractReplayId(replayRaw);
    if (!replayId) return interaction.editReply(`Couldn't read a replay id out of \`${replayRaw}\` — paste the full DuelingBook replay link or just its id.`);
    patch.replayId = replayId;
    patch.replayUrl = replayRaw.trim();
  } else if (!match.replayId) {
    return interaction.editReply('Paste the replay link (or just its id) with this command — e.g. `/won opponent:@name replay:https://www.duelingbook.com/replay?id=...`');
  }

  try {
    await kdt.updateMatch(eventId, match.id, patch);
  } catch (e) {
    if (String(e.message).includes('must report with /loss')) {
      return interaction.editReply(`<@${opponent.id}> needs to report with \`/loss\` first before you can confirm the win.`);
    }
    return interaction.editReply(`Couldn't save that: ${e.message}`);
  }

  await interaction.editReply(`Win confirmed vs <@${opponent.id}>. Replay queued for import at the next \`/roundstart\`.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
