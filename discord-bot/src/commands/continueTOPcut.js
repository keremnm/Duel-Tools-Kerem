// /continueTOPcut — admin-only. Seeds a single-elimination top cut from the
// current standings once an event's Swiss/Round Robin rounds are done
// (event status 'awaiting_coverage', set automatically by /roundstart when
// currentRound reaches totalRounds). From here on, /roundstart advances
// this event using the SAME SE bracket-advancement logic as a native SE/DE
// event — the event's tournamentType is switched to 'se' for the rest of
// its life, and round numbering continues from where Swiss left off rather
// than resetting to 1, so every match record still has a unique round
// number to filter by.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');
const pairing = require('../lib/pairing');

const data = new SlashCommandBuilder()
  .setName('continuetopcut')
  .setDescription('Seed a top cut bracket from current standings.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true))
  .addIntegerOption(o => o.setName('cutsize').setDescription('Override the automatic cut size (must be a power of 2)'));

function nameOf(participants, id) {
  const p = participants[id];
  return (p && (p.kdtPlayerName || p.dbUsername)) || `<@${id}>`;
}

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const cutsizeOverride = interaction.options.getInteger('cutsize');

  let event, standings;
  try {
    event = await kdt.getLiveEvent(eventId);
    standings = await kdt.getStandings(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't load \`${eventId}\`: ${e.message}`);
  }

  if (event.currentRound < event.totalRounds) {
    return interaction.editReply(`\`${eventId}\` still has ${event.totalRounds - event.currentRound} Swiss round(s) left — run \`/roundstart\` until rounds are done, then try this.`);
  }

  const eligible = standings.filter(r => !r.dropped);
  if (cutsizeOverride && (cutsizeOverride & (cutsizeOverride - 1)) !== 0) {
    return interaction.editReply('`cutsize` must be a power of 2 (4, 8, 16, ...).');
  }
  let cutSize = cutsizeOverride || pairing.topCutSize(eligible.length);
  if (cutsizeOverride && cutSize > eligible.length) {
    return interaction.editReply(`Only ${eligible.length} non-dropped player(s) remain — can't cut to top ${cutSize}.`);
  }
  if (!cutsizeOverride && cutSize > eligible.length) {
    // topCutSize() assumes a real-sized event (8 for anything up to 128
    // players) — for a small field, shrink to the largest power of 2 that
    // actually fits rather than erroring out.
    let shrunk = 2;
    while (shrunk * 2 <= eligible.length) shrunk *= 2;
    if (eligible.length < 2) return interaction.editReply(`Only ${eligible.length} non-dropped player(s) remain — need at least 2 for a top cut.`);
    cutSize = shrunk;
  }

  const cutPlayers = eligible.slice(0, cutSize).map(r => r.discordId);
  const bracket = pairing.buildSeBracket(cutPlayers);
  const topCutRound = event.currentRound + 1;
  const bracketRounds = Math.log2(pairing.nextPowerOfTwo(cutSize));

  const matches = bracket.map((m, i) => ({
    round: topCutRound, bracketSlot: i, player1DiscordId: m.player1, player2DiscordId: m.player2,
  }));

  try {
    await kdt.createMatches(eventId, matches);
    await kdt.updateLiveEvent(eventId, {
      status: 'live', tournamentType: 'se', currentRound: topCutRound, totalRounds: topCutRound + bracketRounds - 1,
    });
  } catch (e) {
    return interaction.editReply(`Couldn't save the top cut: ${e.message}`);
  }

  const embed = new EmbedBuilder()
    .setTitle(`Top ${cutSize} — ${event.name}`)
    .setDescription(matches.map((m, i) => {
      const p1 = nameOf(event.participants, m.player1DiscordId);
      const p2 = m.player2DiscordId ? nameOf(event.participants, m.player2DiscordId) : null;
      return p2 ? `**Table ${i + 1}:** (${bracket[i].seed1}) ${p1} vs (${bracket[i].seed2}) ${p2}` : `**Table ${i + 1}:** (${bracket[i].seed1}) ${p1} — **BYE**`;
    }).join('\n'))
    .setColor(0xffc24d);

  if (event.mainChatChannelId) {
    try {
      const mainChat = await interaction.guild.channels.fetch(event.mainChatChannelId);
      await mainChat.send({ content: event.playerRoleId ? `<@&${event.playerRoleId}> Top ${cutSize} is set!` : `Top ${cutSize} is set!`, embeds: [embed] });
    } catch (e) { /* non-fatal */ }
  }

  await interaction.editReply(`Top ${cutSize} seeded for \`${eventId}\` as Round ${topCutRound}. Players not in the cut can be wrapped up with \`/coverage\`.`);
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
