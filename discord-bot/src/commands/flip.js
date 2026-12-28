// /flip — flip a coin. Misc utility, no KDT API dependency.
// User request 2026-12-28 (RetroBot parity guide).
'use strict';

const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('flip')
  .setDescription('Flip a coin.');

async function execute(interaction) {
  const result = Math.random() < 0.5 ? 'Heads' : 'Tails';
  const emoji = result === 'Heads' ? '🪙' : '🪙';
  await interaction.reply(`${emoji} **${interaction.user.username}** flipped: **${result}**`);
}

module.exports = { data, execute };
