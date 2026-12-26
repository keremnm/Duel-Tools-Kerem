// /drop — self-drop (any participant) or admin-drop (name someone else,
// requires Manage Server). If the dropped player has an open match this
// round, the opponent is auto-awarded the win as a forfeit (so the round
// can still close out normally at the next /roundstart) rather than
// leaving a dangling unreported match that would block `/roundstart`
// without `force`.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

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

  try {
    await kdt.updateParticipant(eventId, targetId, { dropped: true });
  } catch (e) {
    return interaction.editReply(`Couldn't update that: ${e.message}`);
  }

  // Auto-forfeit any open match this round so /roundstart isn't blocked.
  let forfeitNote = '';
  if (event.status === 'live') {
    const openMatch = (event.matches || []).find(m =>
      m.round === event.currentRound && !m.winnerDiscordId &&
      (m.player1DiscordId === targetId || m.player2DiscordId === targetId)
    );
    if (openMatch && openMatch.player1DiscordId && openMatch.player2DiscordId) {
      const winnerId = openMatch.player1DiscordId === targetId ? openMatch.player2DiscordId : openMatch.player1DiscordId;
      try {
        // Satisfy the server's own /loss-before-/won ordering using the
        // dropping player as the (forfeiting) loser, then the opponent as
        // winner — no replay, since there was no game.
        await kdt.updateMatch(eventId, openMatch.id, { loserDiscordId: targetId, reportedLoss: true });
        await kdt.updateMatch(eventId, openMatch.id, { winnerDiscordId: winnerId, reportedWin: true });
        forfeitNote = ` <@${winnerId}> has been awarded a forfeit win this round.`;
      } catch (e) {
        forfeitNote = ` (Couldn't auto-forfeit the current match: ${e.message} — an admin may need to resolve it manually.)`;
      }
    }
  }

  await interaction.editReply(`<@${targetId}> has been dropped from \`${eventId}\`.${forfeitNote}`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
