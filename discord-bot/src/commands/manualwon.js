// /manualwon — admin-only equivalent of /won, for when a player can't or
// won't confirm it themselves (user request 2026-12-26, alongside
// /manualloss /manualadd /manualdrop). Requires the loser to have already
// reported (via /loss or /manualloss) — same server-side rule /won follows.
// Posts the same public mainchat result announcement /won does once
// confirmed.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { findOpenMatch, extractReplayId, nameOf } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('manualwon')
  .setDescription('(Admin) Confirm a win on a player\'s behalf.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('winner').setDescription('The player who won').setRequired(true))
  .addUserOption(o => o.setName('loser').setDescription('Who they played').setRequired(true))
  .addStringOption(o => o.setName('replay').setDescription('DuelingBook replay link or id'))
  .addBooleanOption(o => o.setName('no_replay').setDescription('Admin override: finalize with no replay available at all'));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const winner = interaction.options.getUser('winner');
  const loser = interaction.options.getUser('loser');
  const replayRaw = interaction.options.getString('replay');
  const noReplay = interaction.options.getBoolean('no_replay') || false;

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') return interaction.editReply(`\`${eventId}\` isn't live right now.`);

  const match = findOpenMatch(event, winner.id, loser.id);
  if (!match) return interaction.editReply(`No open match between <@${winner.id}> and <@${loser.id}> this round.`);

  const patch = { winnerDiscordId: winner.id, loserDiscordId: loser.id, reportedWin: true };
  if (replayRaw) {
    const replayId = extractReplayId(replayRaw);
    if (!replayId) return interaction.editReply(`Couldn't read a replay id out of \`${replayRaw}\` — paste the full DuelingBook replay link or just its id.`);
    patch.replayId = replayId;
    patch.replayUrl = replayRaw.trim();
  } else if (!match.replayId && !noReplay) {
    // Per explicit instruction: "if no replay is available, (ONLY ADMINS CAN
    // SKIP THIS) then finalize match with this manual report if no replay."
    // Players' own /won never gets this bypass — only this admin command.
    return interaction.editReply(
      'Paste the replay link (or just its id) with this command, or have one of the players run `/loss`/`/won` with it first. ' +
      'If there genuinely is no replay available, re-run with `no_replay: true` to finalize it anyway — ' +
      'you can attach one later with `/pastereplay` if it turns up.'
    );
  }
  // noReplay with no replayRaw and no pre-existing match.replayId: patch
  // proceeds below with no replayId/replayUrl at all — a true manual, no-
  // evidence TO ruling.

  try {
    await kdt.updateMatch(eventId, match.id, patch);
  } catch (e) {
    if (String(e.message).includes('must report with /loss')) {
      return interaction.editReply(`<@${loser.id}> needs to report with \`/loss\` (or an admin via \`/manualloss\`) first before this win can be confirmed.`);
    }
    return interaction.editReply(`Couldn't save that: ${e.message}`);
  }

  const replayUrl = patch.replayUrl || match.replayUrl;
  await interaction.editReply(
    `Win confirmed: <@${winner.id}> beat <@${loser.id}>.` +
    (replayUrl ? ' Replay queued for import at the next `/roundstart`.' : ' No replay attached — add one later with `/pastereplay` if it turns up.')
  );

  // Same public mainchat announcement /won posts on a confirmed result —
  // still posted with no replay (per "make these public"), just without the
  // replay link.
  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.guild.channels.fetch(event.mainChatChannelId);
      const winnerName = nameOf(event.participants, winner.id);
      const loserName = nameOf(event.participants, loser.id);
      const tail = replayUrl ? ` Here is the Replay: ${replayUrl}` : ' (no replay available)';
      await mainChat.send(`**${winnerName}** beat **${loserName}** in Round ${match.round}!${tail}`);
    } catch (e) {
      console.error('[manualwon] mainchat announcement failed (continuing):', e);
    }
  }
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
