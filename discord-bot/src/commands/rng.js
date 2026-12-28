// /rng — random number from 1 to X (inclusive). Misc utility, no KDT API
// dependency. User request 2026-12-28 (RetroBot parity guide).
'use strict';

const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('rng')
  .setDescription('Random number from 1 to X.')
  .addIntegerOption(o => o.setName('max').setDescription('Upper bound (inclusive)').setRequired(true).setMinValue(1));

async function execute(interaction) {
  const max = interaction.options.getInteger('max');
  const roll = 1 + Math.floor(Math.random() * max);
  await interaction.reply(`🎲 **${interaction.user.username}** rolled a number from 1-${max}: **${roll}**`);
}

module.exports = { data, execute };
