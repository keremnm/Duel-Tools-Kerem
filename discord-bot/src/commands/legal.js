// /legal — standalone, private deck legality check (no tournament
// registration needed). Wraps the exact same lib/deckLegality.js engine
// /register's DM flow already uses, so this is the one GOAT banlist, not a
// second copy that can drift. Only GOAT exists as a real format today
// (deckLegality.js's own header comment), so no format option is offered.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const deckLegality = require('../lib/deckLegality');
const kdt = require('../lib/kdtApi');

const data = new SlashCommandBuilder()
  .setName('legal')
  .setDescription('Privately check if your deck is legal.')
  .addStringOption(o => o.setName('decklist').setDescription('YDKe code, pasted YDK text, or a duelingbook.com/deck?id=... link'))
  .addAttachmentOption(o => o.setName('file').setDescription('A .ydk file (instead of pasting the decklist)'));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const decklistOption = interaction.options.getString('decklist');
  const file = interaction.options.getAttachment('file');

  let input = decklistOption;
  if (file) {
    try {
      const res = await fetch(file.url);
      input = await res.text();
    } catch (e) {
      return interaction.editReply(`Couldn't read that file: ${e.message}`);
    }
  }
  if (!input) return interaction.editReply('Give either a decklist (YDKe code, YDK text, or a DuelingBook link) or attach a .ydk file.');

  let result;
  try {
    result = await deckLegality.checkSubmittedDecklist(input, 'GOAT', kdt.base);
  } catch (e) {
    return interaction.editReply(`Couldn't check that: ${e.message}`);
  }

  if (result.errors && result.errors.length) {
    return interaction.editReply(`❌ Not legal:\n${result.errors.map(e => `• ${e}`).join('\n')}`);
  }
  const warnLines = (result.warnings && result.warnings.length) ? `\n${result.warnings.map(w => `⚠️ ${w}`).join('\n')}` : '';
  await interaction.editReply(`${result.legal ? '✅ Legal for GOAT Format.' : '❌ Not legal.'}${warnLines}`);
}

module.exports = { data, execute };
