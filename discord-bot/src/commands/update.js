// /update — admin-only. Reviews the pending batch of update-notes lines
// (built up via /logupdate), lets the admin rewrite any one of them before
// posting, then posts the whole batch as one message to the #updates
// channel and clears the batch. See server.js's "/api/updates/pending"
// comment and logupdate.js's header for the full feature description.
//
// UX, kept to the two interaction types this bot already dispatches
// centrally (bot.js routes isStringSelectMenu/isModalSubmit by a
// "update:..." customId prefix — no new dispatch wiring needed):
//   /update  ->  ephemeral numbered list + a select menu: pick a line to
//                rewrite, or pick "Post all now".
//   picking a line  ->  modal pre-filled with its current text; submitting
//                       saves the edit and re-shows the (updated) list so
//                       they can keep editing or post.
//   picking "Post all now"  ->  posts to #updates, clears the batch.
'use strict';

const {
  SlashCommandBuilder, PermissionFlagsBits,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ActionRowBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const kdt = require('../lib/kdtApi');

const data = new SlashCommandBuilder()
  .setName('update')
  .setDescription('(Admin) Review and post the pending KDT update notes to #updates.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

// Builds the ephemeral "here's the batch" message (list text + select menu)
// shared by /update itself and by the re-show after an edit.
function renderBatch(updates) {
  if (!updates.length) {
    return { content: '📝 Nothing in the pending batch — log a line with `/logupdate` first.', components: [] };
  }
  const lines = updates.map((u, i) => `**${i + 1}.** ${u.text}`).join('\n');
  const options = updates.slice(0, 24).map((u, i) => new StringSelectMenuOptionBuilder()
    .setLabel(`Rewrite #${i + 1}: ${u.text.slice(0, 80)}`.slice(0, 100))
    .setValue(`edit:${u.id}`)
  );
  options.push(new StringSelectMenuOptionBuilder().setLabel('✅ Post all now to #updates').setValue('post'));
  const menu = new StringSelectMenuBuilder().setCustomId('update:menu').setPlaceholder('Rewrite a line, or post the batch').addOptions(options);
  return {
    content: `📝 **Pending KDT updates** (${updates.length})\n${lines}\n\nPick a line below to rewrite it, or post the batch as-is.`,
    components: [new ActionRowBuilder().addComponents(menu)],
  };
}

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });
  let updates;
  try { ({ updates } = await kdt.listPendingUpdates()); }
  catch (e) { return interaction.editReply(`Couldn't load the pending batch: ${e.message}`); }
  await interaction.editReply(renderBatch(updates));
}

async function handleSelectMenu(interaction) {
  if (!interaction.customId.startsWith('update:menu')) return;
  const value = interaction.values[0];

  if (value === 'post') {
    let updates;
    try { ({ updates } = await kdt.listPendingUpdates()); }
    catch (e) { return interaction.update({ content: `Couldn't load the pending batch: ${e.message}`, components: [] }); }
    if (!updates.length) {
      return interaction.update({ content: '📝 Nothing to post — the batch is already empty.', components: [] });
    }
    const channelId = process.env.UPDATES_CHANNEL_ID;
    if (!channelId) {
      return interaction.update({ content: '⚠️ `UPDATES_CHANNEL_ID` isn\'t set in the bot\'s environment — ask whoever manages Railway to add it, then try again.', components: [] });
    }
    let channel;
    try { channel = await interaction.client.channels.fetch(channelId); }
    catch (e) { return interaction.update({ content: `⚠️ Couldn't reach the updates channel (checked \`UPDATES_CHANNEL_ID\`): ${e.message}`, components: [] }); }

    const body = `📝 **KDT Updates**\n${updates.map(u => `• ${u.text}`).join('\n')}`;
    try { await channel.send(body); }
    catch (e) { return interaction.update({ content: `⚠️ Couldn't post to the updates channel: ${e.message}`, components: [] }); }

    try { await kdt.clearPendingUpdates(); }
    catch (e) { return interaction.update({ content: `Posted it, but couldn't clear the batch afterward (${e.message}) — it may post again next time.`, components: [] }); }

    return interaction.update({ content: `✅ Posted ${updates.length} line${updates.length === 1 ? '' : 's'} to <#${channelId}> and cleared the batch.`, components: [] });
  }

  if (value.startsWith('edit:')) {
    const id = value.slice('edit:'.length);
    let updates;
    try { ({ updates } = await kdt.listPendingUpdates()); }
    catch (e) { return interaction.reply({ content: `Couldn't load that line: ${e.message}`, ephemeral: true }); }
    const entry = updates.find(u => u.id === id);
    if (!entry) return interaction.reply({ content: "That line isn't in the batch anymore — run `/update` again.", ephemeral: true });

    const modal = new ModalBuilder().setCustomId(`update:edit:${id}`).setTitle('Rewrite this update line');
    const textInput = new TextInputBuilder()
      .setCustomId('text').setLabel('Update text').setStyle(TextInputStyle.Paragraph)
      .setRequired(true).setMaxLength(300).setValue(entry.text);
    modal.addComponents(new ActionRowBuilder().addComponents(textInput));
    await interaction.showModal(modal);
  }
}

async function handleModalSubmit(interaction) {
  if (!interaction.customId.startsWith('update:edit:')) return;
  const id = interaction.customId.slice('update:edit:'.length);
  const text = interaction.fields.getTextInputValue('text').trim();
  if (!text) return interaction.reply({ content: 'Text cannot be empty.', ephemeral: true });

  try { await kdt.editPendingUpdate(id, text); }
  catch (e) { return interaction.reply({ content: `Couldn't save that: ${e.message}`, ephemeral: true }); }

  let updates;
  try { ({ updates } = await kdt.listPendingUpdates()); }
  catch (e) { return interaction.reply({ content: `Saved, but couldn't refresh the list: ${e.message}`, ephemeral: true }); }

  await interaction.update(renderBatch(updates));
}

module.exports = { data, execute, handleSelectMenu, handleModalSubmit };
