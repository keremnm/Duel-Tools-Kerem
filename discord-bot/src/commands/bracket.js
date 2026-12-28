// /bracket — posts the link to the KDT site's live events page, same
// destination as /pairings. Kept as a separate command (rather than just
// renaming /pairings) because the RetroBot-parity guide lists both names
// under different sections, and "bracket" reads more naturally for a top-cut
// event than "pairings" does for a Swiss one. Same SITE_BASE derivation
// pairings.js already uses.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');

const SITE_BASE = (kdt.base || '').replace(/\/api\/?$/, '');
const EVENTS_URL = SITE_BASE ? `${SITE_BASE}/events` : null;

const data = new SlashCommandBuilder()
  .setName('bracket')
  .setDescription('Post the brackets for the active tournaments.');

async function execute(interaction) {
  if (!EVENTS_URL) {
    return interaction.reply({
      content: "KDT_API_BASE isn't set for this bot (or doesn't end in /api), so I can't build the site link — check Railway's env vars.",
      ephemeral: true,
    });
  }
  await interaction.reply(`🏆 Live brackets: ${EVENTS_URL}`);
}

module.exports = { data, execute };
