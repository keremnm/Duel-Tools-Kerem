// /doublematchloss — admin-only. Two paired players failed to schedule/play
// their match at all; rather than forcing an admin to pick an arbitrary
// "winner" neither side earned, this marks the match resolved with BOTH
// sides taking a loss and nobody taking a win. User request 2026-12-26:
// "2 players paired against eachother failed to schedule their match the
// admin can decide to give both players losses."
//
// Swiss/Round Robin only — see computeLiveEventStandings (server.js), which
// now gives both sides a loss (and records them as each other's opponent
// for OWP/OOWP, same as any other decided match) when a match carries
// doubleLoss:true. Single/Double Elimination is refused outright: a bracket
// match needs exactly one side to advance to the next round, and "both
// players are simply eliminated with no replacement" isn't something
// advanceSeBracket (lib/pairing.js) has any representation for — that would
// need its own real design (does the bracket slot just stay empty forever?
// does the admin need to manually seed a replacement?) rather than a guess
// bolted on here. An admin running a bracket event with this problem should
// resolve it by hand (e.g. /manualwon with an arbitrary admin ruling, or
// /manualdrop on whichever side is actually at fault).
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const { findOpenMatch, nameOf } = require('../lib/matchLookup');

const data = new SlashCommandBuilder()
  .setName('doublematchloss')
  .setDescription('(Admin) Both players failed to play their match — give both a loss, nobody a win.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addUserOption(o => o.setName('player1').setDescription('One of the two paired players').setRequired(true))
  .addUserOption(o => o.setName('player2').setDescription('The other paired player').setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const player1 = interaction.options.getUser('player1');
  const player2 = interaction.options.getUser('player2');

  if (player1.id === player2.id) {
    return interaction.editReply("Those are the same player — pick the two people who were actually paired.");
  }

  let event;
  try { event = await kdt.getLiveEvent(eventId); } catch (e) {
    return interaction.editReply(`Couldn't find event \`${eventId}\`: ${e.message}`);
  }

  if (event.tournamentType === 'se' || event.tournamentType === 'de') {
    return interaction.editReply(
      `/doublematchloss isn't supported for Single/Double Elimination brackets — a bracket match needs exactly one side to advance, ` +
      `and there's no way to represent "both players are just out" there yet. Resolve this one by hand (e.g. \`/manualwon\` with a ruling, or \`/manualdrop\` on whichever side is at fault).`
    );
  }

  const match = findOpenMatch(event, player1.id, player2.id);
  if (!match) {
    return interaction.editReply(`Couldn't find an open (unreported) match this round between <@${player1.id}> and <@${player2.id}> in \`${eventId}\`.`);
  }

  try {
    await kdt.updateMatch(eventId, match.id, { doubleLoss: true });
  } catch (e) {
    return interaction.editReply(`Couldn't update that match: ${e.message}`);
  }

  const name1 = nameOf(event.participants, player1.id);
  const name2 = nameOf(event.participants, player2.id);
  await interaction.editReply(`Round ${match.round}: **${name1}** vs **${name2}** recorded as a double loss — both players take a loss, nobody advances a win.`);

  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.client.channels.fetch(event.mainChatChannelId);
      await mainChat.send(`⚠️ Round ${match.round}: **${name1}** vs **${name2}** — neither side played this match in time. Both players are recorded with a loss.`);
    } catch (e) {
      console.error('[doublematchloss] mainchat announcement failed (continuing):', e.message);
    }
  }
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
