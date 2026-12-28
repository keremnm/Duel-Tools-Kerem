// /records — last 10 matches, win/loss breakdown, with replay links.
// Explicit requirement: "remove embedded links" — Discord auto-unfurls a
// big preview card for every bare URL, which would turn a 10-line list into
// a huge wall; wrapping each link in <angle brackets> suppresses that.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { resolvePlayer } = require('../lib/playerIdentity');
const { recentMatches } = require('../lib/statsLookup');

const SITE_BASE = (kdt.base || '').replace(/\/api\/?$/, '');

const data = new SlashCommandBuilder()
  .setName('records')
  .setDescription("View a player's recent match records.")
  .addStringOption(o => o.setName('name').setDescription('Player name (defaults to you, if you ran /username)'));

function replayLink(replayId) {
  if (!replayId) return '(no replay)';
  return `<https://www.duelingbook.com/replay?id=${encodeURIComponent(replayId)}>`;
}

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

  const recent = recentMatches(replays, 10);
  if (!recent.length) return interaction.editReply(`**${player.name}** has no decided matches on record yet.`);

  const lines = recent.map(m => {
    const mark = m.result === 'w' ? '✅ W' : '❌ L';
    const evt = m.eventLabel ? ` (${m.eventLabel}${m.round ? ` R${m.round}` : ''})` : '';
    return `${mark} vs **${m.oppName}**${evt} — ${replayLink(m.replayId)}`;
  });
  await interaction.editReply(`**${player.name}** — last ${recent.length} matches:\n${lines.join('\n')}`);
}

module.exports = { data, execute };
