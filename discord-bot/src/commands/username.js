// /username — self-service: link your Discord account to your KDT player
// profile by DuelingBook username (the "simulator name" the RetroBot-parity
// guide asks for). This is what lets /stats, /profile, /h2h, /records
// resolve "me" with no name argument. Mirrors the exact name/alias matching
// dmFlow.js already uses for /register, and the exact auto-create-a-profile
// behavior it uses when no existing KDT profile matches (user instruction
// 2026-12-26, quoted there: "if someone registers that doesn't have a kdt
// profile the bot will create one with their discordusername and their
// dbusername as an alias").
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { findByNameOrAlias } = require('../lib/playerIdentity');

const data = new SlashCommandBuilder()
  .setName('username')
  .setDescription('Set your simulator (DuelingBook) name, so KDT commands can find your profile.')
  .addStringOption(o => o.setName('dbusername').setDescription('Your DuelingBook username').setRequired(true));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const dbUsername = interaction.options.getString('dbusername').trim();
  if (!dbUsername) return interaction.editReply('Send your actual DuelingBook username.');

  let players;
  try {
    players = await kdt.listPlayers();
  } catch (e) {
    return interaction.editReply(`Couldn't reach the KDT database: ${e.message}`);
  }

  const existing = findByNameOrAlias(players, dbUsername);
  try {
    if (existing) {
      const aliases = Array.isArray(existing.aliases) ? existing.aliases.slice() : [];
      if (!aliases.some(a => (a || '').toLowerCase() === dbUsername.toLowerCase())) aliases.push(dbUsername);
      await kdt.updatePlayerAliases(existing.name, { aliases, discordId: interaction.user.id });
      return interaction.editReply(`Linked your Discord account to your existing KDT profile: **${existing.name}**.`);
    } else {
      // No existing registry entry for this name/alias — PATCH .../aliases
      // auto-creates one (server.js's own fallback vivification on that
      // route), so there's no separate "create" call needed. A batch (for
      // replay storage) gets created lazily later, the same way it already
      // does for brand-new tournament registrants (replayImport.js's
      // getOrCreateBatchId) — nothing here needs one yet.
      await kdt.updatePlayerAliases(dbUsername, { aliases: [dbUsername], discordId: interaction.user.id });
      return interaction.editReply(`No existing KDT profile for \`${dbUsername}\` — created one and linked it to your Discord account.`);
    }
  } catch (e) {
    return interaction.editReply(`Couldn't save that: ${e.message}`);
  }
}

module.exports = { data, execute };
