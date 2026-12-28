// /stats — a player's all-time win/loss record from the KDT database.
// Optional "name" option; omitted defaults to the caller's own linked
// profile via /username.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { resolvePlayer } = require('../lib/playerIdentity');
const { tally } = require('../lib/statsLookup');

const data = new SlashCommandBuilder()
  .setName('stats')
  .setDescription("Post a player's all-time stats.")
  .addStringOption(o => o.setName('name').setDescription('Player name (defaults to you, if you ran /username)'));

async function execute(interaction) {
  await interaction.deferReply();
  const nameOption = interaction.options.getString('name');
  const { player, error } = await resolvePlayer(nameOption, interaction.user.id);
  if (error) return interaction.editReply(error);

  let replays;
  try {
    const batches = await kdt.findBatchesByPlayerNames([player.name]);
    replays = (batches || []).flatMap(b => b.replays || []);
  } catch (e) {
    return interaction.editReply(`Couldn't load match history: ${e.message}`);
  }

  const t = tally(replays);
  if (!t.total) return interaction.editReply(`**${player.name}** has no decided matches on record yet.`);
  const winPct = ((t.wins / t.total) * 100).toFixed(1);
  await interaction.editReply(`**${player.name}** — ${t.wins}-${t.losses} (${winPct}% win rate, ${t.total} matches)`);
}

module.exports = { data, execute };
