// /leaderboard — top players by all-time Elo, minimum 100 matches, top 16.
// Known, deliberate limitation: the Elo engine (eloComputeAllSeasons etc.,
// K-factor tiers, provisional multipliers, season carryover blending) is
// real, sizeable, and lives entirely client-side in index.html — there is
// no bot-side or server-side way to trigger a recompute, only to read
// whatever an admin last computed via the website's own "🏆 Compute ELO
// Ratings" button. This command surfaces that plainly rather than silently
// showing stale numbers as if they were live.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');

const SITE_BASE = (kdt.base || '').replace(/\/api\/?$/, '');
const MIN_MATCHES = 100;
const TOP_N = 16;

const data = new SlashCommandBuilder()
  .setName('leaderboard')
  .setDescription(`Post the top ${TOP_N} rated players (min ${MIN_MATCHES} matches).`);

async function execute(interaction) {
  await interaction.deferReply();

  let result;
  try {
    result = await kdt.getEloAllTime();
  } catch (e) {
    return interaction.editReply(`Couldn't load Elo ratings: ${e.message}`);
  }

  const players = Object.values(result.players || {});
  const qualified = players.filter(p => (p.matches || 0) >= MIN_MATCHES).sort((a, b) => b.rating - a.rating).slice(0, TOP_N);

  if (!qualified.length) {
    return interaction.editReply(`No players have ${MIN_MATCHES}+ all-time matches with a computed Elo rating yet.`);
  }

  const lines = qualified.map((p, i) => `**${i + 1}.** ${p.name} — ${Math.round(p.rating)} (${p.matches} matches)`);
  const link = SITE_BASE ? `\n\n${SITE_BASE}/leaderboard` : '';
  await interaction.editReply(
    `🏆 **All-Time Leaderboard** (min ${MIN_MATCHES} matches)\n${lines.join('\n')}${link}\n\n` +
    `*Ratings reflect the last time an admin ran a recompute on the site — there's no way to trigger one from here.*`
  );
}

module.exports = { data, execute };
