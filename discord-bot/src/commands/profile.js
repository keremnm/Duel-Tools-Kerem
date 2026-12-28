// /profile — post a player's profile link (and a quick all-time record).
// Optional "name" option; omitted defaults to the caller's own linked
// profile via /username (see lib/playerIdentity.js's resolvePlayer).
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { resolvePlayer } = require('../lib/playerIdentity');
const { tally } = require('../lib/statsLookup');

const SITE_BASE = (kdt.base || '').replace(/\/api\/?$/, '');

const data = new SlashCommandBuilder()
  .setName('profile')
  .setDescription("Post a player's profile.")
  .addStringOption(o => o.setName('name').setDescription('Player name (defaults to you, if you ran /username)'));

async function execute(interaction) {
  await interaction.deferReply();
  const nameOption = interaction.options.getString('name');
  const { player, error } = await resolvePlayer(nameOption, interaction.user.id);
  if (error) return interaction.editReply(error);

  let record = '';
  try {
    const batches = await kdt.findBatchesByPlayerNames([player.name]);
    const replays = (batches || []).flatMap(b => b.replays || []);
    const t = tally(replays);
    if (t.total) record = ` — ${t.wins}-${t.losses} all-time`;
  } catch (e) { /* non-fatal, just omit the record line */ }

  const link = SITE_BASE ? `${SITE_BASE}/profile/${encodeURIComponent(player.name)}` : null;
  const lines = [`**${player.name}**${record}`];
  if (link) lines.push(link);
  await interaction.editReply(lines.join('\n'));
}

module.exports = { data, execute };
