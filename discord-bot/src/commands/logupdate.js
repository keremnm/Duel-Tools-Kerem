// /logupdate — admin-only. Appends one short line to the pending batch of
// KDT update notes (2026-12-29, explicit request: "keep things insanely
// simple"). /update later shows the batch, lets the admin rewrite any line,
// then posts it to #updates and clears the batch.
//
// Deliberately dumb: whatever text the admin types is exactly what gets
// posted as its own bullet — no auto-detection of "something changed" (there
// is no hook from a git push/deploy into this bot) and no rewriting here.
// Example of the kind of wording this is for: "Updates to the look of KDT
// have been implemented. New Look, Same Product!"
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const kdt = require('../lib/kdtApi');

const data = new SlashCommandBuilder()
  .setName('logupdate')
  .setDescription('(Admin) Add a line to the pending KDT update-notes batch.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('text').setDescription('The update, in plain patch-notes wording').setRequired(true).setMaxLength(300));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  const text = interaction.options.getString('text').trim();
  if (!text) return interaction.editReply('Give me some text to log.');

  let result;
  try { result = await kdt.addPendingUpdate(text, interaction.user.username); }
  catch (e) { return interaction.editReply(`Couldn't save that: ${e.message}`); }

  const count = (result.updates || []).length;
  await interaction.editReply(
    `📝 Added to the pending batch (now ${count} line${count === 1 ? '' : 's'}).\n` +
    `Run \`/update\` whenever you're ready to review and post it.`
  );
}

module.exports = { data, execute };
