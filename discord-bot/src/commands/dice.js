// /dice — roll a 6-sided die. Misc utility, no KDT API dependency.
// User request 2026-12-28 (RetroBot parity guide).
'use strict';

const { SlashCommandBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('dice')
  .setDescription('Roll a 6-sided die.');

async function execute(interaction) {
  const roll = 1 + Math.floor(Math.random() * 6);
  await interaction.reply(`🎲 **${interaction.user.username}** rolled: **${roll}**`);
}

module.exports = { data, execute };
