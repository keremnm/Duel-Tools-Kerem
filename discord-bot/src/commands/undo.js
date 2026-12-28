// /undo — undo your own last match report this round, if you made a
// mistake. Deliberately narrow in scope: it only reverts YOUR OWN most
// recent report, never the other side's —
//   - you /won, haven't been undone yet -> clears winnerDiscordId/replay/
//     reportedWinAt, but leaves the loser's earlier /loss report intact
//     (so they don't have to re-report; you can just /won again correctly).
//   - you /loss'd and the winner HASN'T yet confirmed with /won -> clears
//     loserDiscordId/replay/reportedLossAt, back to a clean unreported match.
//   - you /loss'd and the winner has ALREADY confirmed with /won -> refused.
//     Undoing the loss report out from under an already-confirmed win would
//     leave winnerDiscordId set with no corresponding loser report, which
//     server.js's own "/loss before /won" invariant assumes can't happen.
//     The winner should /undo their own /won first in that order.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { nameOf } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('undo')
  .setDescription('Undo your last match report this round, if you made a mistake.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const callerId = interaction.user.id;

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }
  if (event.status !== 'live') return interaction.editReply(`\`${eventId}\` isn't live right now.`);

  const match = (event.matches || []).find(m =>
    m.round === event.currentRound &&
    (m.player1DiscordId === callerId || m.player2DiscordId === callerId)
  );
  if (!match) return interaction.editReply("You don't have a match this round on that event.");

  if (match.winnerDiscordId === callerId && match.reportedWinAt) {
    try {
      await kdt.updateMatch(eventId, match.id, {
        winnerDiscordId: null, replayId: null, replayUrl: null, reportedWinAt: null,
      });
    } catch (e) {
      return interaction.editReply(`Couldn't undo that: ${e.message}`);
    }
    return interaction.editReply('Your `/won` report has been undone — run `/won` again when you have the right info.');
  }

  if (match.loserDiscordId === callerId && match.reportedLossAt) {
    if (match.winnerDiscordId) {
      const winnerName = nameOf(event.participants, match.winnerDiscordId);
      return interaction.editReply(`${winnerName} already confirmed this with \`/won\` — ask them to \`/undo\` their own report first, then you can redo yours.`);
    }
    try {
      await kdt.updateMatch(eventId, match.id, {
        loserDiscordId: null, replayId: null, replayUrl: null, reportedLossAt: null,
      });
    } catch (e) {
      return interaction.editReply(`Couldn't undo that: ${e.message}`);
    }
    return interaction.editReply('Your `/loss` report has been undone — run `/loss` again when you have the right info.');
  }

  return interaction.editReply("You haven't reported anything on this round's match yet.");
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
