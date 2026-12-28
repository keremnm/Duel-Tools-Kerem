// /h2h — head-to-head record between two players. "player1" is optional and
// defaults to the caller's own linked profile (via /username); "player2" is
// required.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { resolvePlayer } = require('../lib/playerIdentity');
const { tally } = require('../lib/statsLookup');

const data = new SlashCommandBuilder()
  .setName('h2h')
  .setDescription('Post the head-to-head record between 2 players.')
  .addStringOption(o => o.setName('opponent').setDescription('The other player').setRequired(true))
  .addStringOption(o => o.setName('player').setDescription('Defaults to you, if you ran /username'));

async function execute(interaction) {
  await interaction.deferReply();
  const opponentName = interaction.options.getString('opponent');
  const playerOption = interaction.options.getString('player');

  const { player: me, error: meErr } = await resolvePlayer(playerOption, interaction.user.id);
  if (meErr) return interaction.editReply(meErr);
  const { player: opp, error: oppErr } = await resolvePlayer(opponentName, null);
  if (oppErr) return interaction.editReply(oppErr);

  if (me.name.toLowerCase() === opp.name.toLowerCase()) {
    return interaction.editReply("Those are the same player — pick two different people.");
  }

  let replays;
  try {
    const batches = await kdt.findBatchesByPlayerNames([me.name]);
    replays = (batches || []).flatMap(b => b.replays || []);
  } catch (e) {
    return interaction.editReply(`Couldn't load match history: ${e.message}`);
  }

  const oppNames = [opp.name, ...(Array.isArray(opp.aliases) ? opp.aliases : [])];
  const t = tally(replays, oppNames);
  if (!t.totalVsOpp) return interaction.editReply(`**${me.name}** and **${opp.name}** have no decided matches on record against each other.`);
  await interaction.editReply(`**${me.name}** vs **${opp.name}**: ${t.winsVsOpp}-${t.lossesVsOpp} (from ${me.name}'s side)`);
}

module.exports = { data, execute };
