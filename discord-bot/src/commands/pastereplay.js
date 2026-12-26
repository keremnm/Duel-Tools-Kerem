// /pastereplay — admin-only. Backfills a replay onto a match that was
// finalized with no replay available at the time (via /manualwon's
// `no_replay: true` override). User request 2026-12-26: "a new commands
// /pastREPLAY where the bot loads matches with missing replays and you
// paste it there to add it." The `match` option's autocomplete does the
// "loads matches with missing replays" part — it lists every finalized,
// non-bye match on the chosen event that has no replayId yet, so the admin
// never has to track down which match by hand.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { extractReplayId, nameOf } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('pastereplay')
  .setDescription('(Admin) Attach a replay to a match that was finalized with no replay available.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addStringOption(o => o.setName('match').setDescription('Which match (only ones missing a replay are listed)').setAutocomplete(true).setRequired(true))
  .addStringOption(o => o.setName('replay').setDescription('DuelingBook replay link or id').setRequired(true));

// Matches eligible to show up here: decided (has a winner), not a bye
// (player2DiscordId set), and genuinely missing a replay right now.
function missingReplayMatches(event) {
  return (event.matches || []).filter(m => m.winnerDiscordId && m.player2DiscordId && !m.replayId);
}

async function autocomplete(interaction) {
  const focusedOpt = interaction.options.getFocused(true);
  if (focusedOpt.name === 'eventid') return eventIdAutocomplete(interaction);

  // focusedOpt.name === 'match' — scoped to whatever eventid is currently
  // typed/selected in this same (still-being-filled-out) command.
  const eventId = (interaction.options.getString('eventid') || '').trim().toUpperCase();
  if (!eventId) return interaction.respond([]).catch(() => {});

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.respond([]).catch(() => {});
  }

  const focused = (focusedOpt.value || '').toLowerCase();
  const choices = missingReplayMatches(event)
    .map(m => ({
      name: `R${m.round}: ${nameOf(event.participants, m.player1DiscordId)} vs ${nameOf(event.participants, m.player2DiscordId)}`.slice(0, 100),
      value: m.id,
    }))
    .filter(c => !focused || c.name.toLowerCase().includes(focused))
    .slice(0, 25);

  return interaction.respond(choices).catch(() => {});
}

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const matchId = interaction.options.getString('match');
  const replayRaw = interaction.options.getString('replay');

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }

  const match = (event.matches || []).find(m => m.id === matchId);
  if (!match) {
    return interaction.editReply(`Couldn't find that match on \`${eventId}\` anymore — it may have changed. Re-run \`/pastereplay\` and pick from the list again.`);
  }
  if (match.replayId) {
    return interaction.editReply(`That match already has a replay attached (\`${match.replayId}\`).`);
  }

  const replayId = extractReplayId(replayRaw);
  if (!replayId) {
    return interaction.editReply(`Couldn't read a replay id out of \`${replayRaw}\` — paste the full DuelingBook replay link or just its id.`);
  }

  try {
    await kdt.updateMatch(eventId, match.id, { replayId, replayUrl: replayRaw.trim() });
  } catch (e) {
    return interaction.editReply(`Couldn't save that: ${e.message}`);
  }

  const winnerName = nameOf(event.participants, match.winnerDiscordId);
  const loserName = nameOf(event.participants, match.loserDiscordId);
  await interaction.editReply(
    `Replay attached to Round ${match.round}: **${winnerName}** vs **${loserName}**. Queued for import at the next \`/roundstart\`.`
  );

  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send(`📼 Replay added for **${winnerName}** vs **${loserName}** (Round ${match.round}): ${replayRaw.trim()}`);
    } catch (e) {
      console.error('[pastereplay] mainchat announcement failed (continuing):', e);
    }
  }
}

module.exports = { data, execute, autocomplete };
