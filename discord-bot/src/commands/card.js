// /card — look up a card: posts its image and effect text. Hits the public
// YGOPRODeck API directly (no auth needed) — the exact same source
// index.html already uses client-side for every card lookup/image in this
// app (fetch('https://db.ygoprodeck.com/api/v7/cardinfo.php?name=...'),
// reading data.data[0].{name,desc,card_images[0].image_url}), so this is
// one more caller of an existing, already-trusted source, not a new one.
//
// Known, deliberate scope cut: YGOPRODeck's `desc` field is the CURRENT/
// errata'd wording, not original GOAT-format-era print text. There is no
// period-accurate card text source anywhere in this codebase (checked
// deckLegality.js, server.js, index.html — nothing). Building a real
// GOAT-era text override table is a separate, hand-curated content project
// (Yu-Gi-Oh! print-history knowledge, not something to guess at here) —
// flagged clearly to the user rather than silently shipping possibly-wrong
// "vintage" wording.
'use strict';

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('card')
  .setDescription('Look up a card.')
  .addStringOption(o => o.setName('name').setDescription('Card name').setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const name = interaction.options.getString('name');

  let json;
  try {
    const res = await fetch('https://db.ygoprodeck.com/api/v7/cardinfo.php?name=' + encodeURIComponent(name));
    if (!res.ok) {
      // YGOPRODeck returns 400 with a body for "no match" rather than an
      // empty 200 -- treat that as "not found" instead of a hard error.
      return interaction.editReply(`Couldn't find a card named \`${name}\`.`);
    }
    json = await res.json();
  } catch (e) {
    return interaction.editReply(`Couldn't reach the card database: ${e.message}`);
  }

  const card = json.data && json.data[0];
  if (!card) return interaction.editReply(`Couldn't find a card named \`${name}\`.`);

  const embed = new EmbedBuilder()
    .setTitle(card.name)
    .setDescription(card.desc || '(no effect text)')
    .setColor(0x5bd16f)
    .setFooter({ text: 'Current/errata wording (YGOPRODeck) — not GOAT-era print text.' });
  const imgUrl = card.card_images && card.card_images[0] && card.card_images[0].image_url;
  if (imgUrl) embed.setThumbnail(imgUrl);

  await interaction.editReply({ embeds: [embed] });
}

module.exports = { data, execute };
