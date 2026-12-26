// /create — admin-only. Creates a live tournament: the KDT-side record (via
// server.js's /api/live-events), then this event's own Discord category +
// MainChat/JudgeCall/botcommands channels + an EventIdPlayer role, writing
// those ids back onto the KDT record so later commands (/roundstart,
// /coverage, etc.) know where to post.
//
// Uses slash-command OPTIONS rather than a modal — a modal caps out at 5
// text inputs and can't offer real dropdowns, and this needs 7 fields
// including two "pick one of a fixed list" choices (format, tournament
// type), which options handle natively as an in-Discord picker. Functionally
// the same "fill in a form" experience the spec asked for.
'use strict';

const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder,
} = require('discord.js');
const kdt = require('../lib/kdtApi');
const { FORMATS } = require('../lib/deckLegality');

const TOURNAMENT_TYPES = [
  { name: 'Swiss', value: 'swiss' },
  { name: 'Single Elimination', value: 'se' },
  { name: 'Double Elimination', value: 'de' },
  { name: 'Round Robin', value: 'round_robin' },
];

const data = new SlashCommandBuilder()
  .setName('create')
  .setDescription('Create a new live tournament.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addStringOption(o => o.setName('name').setDescription('Event name (shown on the site and in Discord)').setRequired(true))
  .addStringOption(o => o.setName('eventid').setDescription('EventID — tags every replay/decklist from this event (e.g. S10-PLAYOFFS)').setRequired(true))
  .addStringOption(o => o.setName('type').setDescription('Tournament type').setRequired(true).addChoices(...TOURNAMENT_TYPES))
  .addStringOption(o => o.setName('format').setDescription('Format').setRequired(true).addChoices(...Object.keys(FORMATS).map(k => ({ name: FORMATS[k].label, value: k }))))
  .addBooleanOption(o => o.setName('timed_rounds').setDescription('Are rounds timed?').setRequired(true))
  .addStringOption(o => o.setName('start').setDescription('Start date/time, e.g. "2027-01-05 18:00 EST"').setRequired(true))
  // Optional options must come after every required one (Discord API rule) —
  // this is why round_minutes moved to last: it's the only optional field.
  .addIntegerOption(o => o.setName('round_minutes').setDescription('Minutes per round (required if timed_rounds is true)').setMinValue(1));

async function execute(interaction) {
  await interaction.deferReply({ ephemeral: true });

  const name = interaction.options.getString('name');
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();
  const tournamentType = interaction.options.getString('type');
  const format = interaction.options.getString('format');
  const timedRounds = interaction.options.getBoolean('timed_rounds');
  const roundMinutes = interaction.options.getInteger('round_minutes');
  const startAtRaw = interaction.options.getString('start');

  if (timedRounds && !roundMinutes) {
    return interaction.editReply('`round_minutes` is required when `timed_rounds` is true.');
  }

  const startAtDate = new Date(startAtRaw);
  if (Number.isNaN(startAtDate.getTime())) {
    return interaction.editReply(`Couldn't parse "${startAtRaw}" as a date/time. Try something like "2027-01-05 18:00 EST".`);
  }

  // 1. KDT-side record first — if this fails (duplicate EventID, etc.) we
  // haven't touched Discord at all yet, nothing to clean up.
  let liveEvent;
  try {
    liveEvent = await kdt.createLiveEvent({
      eventId, name, tournamentType, format,
      timedRounds, roundMinutes: timedRounds ? roundMinutes : null,
      startAt: startAtDate.toISOString(),
    });
  } catch (e) {
    return interaction.editReply(`Couldn't create the event in KDT: ${e.message}`);
  }

  // 2. Discord side: category + 3 channels + role.
  const guild = interaction.guild;
  let category, mainChat, judgeCall, botCommands, role;
  try {
    role = await guild.roles.create({
      name: `${eventId}Player`,
      mentionable: true,
      reason: `Live event ${eventId} created by ${interaction.user.tag}`,
    });

    category = await guild.channels.create({
      name: `${name} (${eventId})`,
      type: ChannelType.GuildCategory,
    });

    mainChat = await guild.channels.create({
      name: `mainchat-${eventId}`,
      type: ChannelType.GuildText,
      parent: category.id,
    });

    judgeCall = await guild.channels.create({
      name: `judgecall-${eventId}`,
      type: ChannelType.GuildText,
      parent: category.id,
    });

    botCommands = await guild.channels.create({
      name: 'botcommands',
      type: ChannelType.GuildText,
      parent: category.id,
    });
  } catch (e) {
    // Discord side partially failed — the KDT record still exists so an
    // admin can retry channel setup rather than losing the event entirely.
    // (Deliberately not auto-deleting the KDT record here: that could
    // discard a legitimate registration race. /destroy is the explicit,
    // deliberate way to remove an event.)
    return interaction.editReply(
      `Created the KDT event record, but setting up Discord channels/role failed: ${e.message}\n` +
      `The event (${eventId}) still exists in KDT — you may need to finish channel setup by hand, or \`/destroy\` and retry.`
    );
  }

  // 3. Write the Discord ids back onto the KDT record.
  try {
    await kdt.updateLiveEvent(eventId, {
      categoryChannelId: category.id,
      mainChatChannelId: mainChat.id,
      judgeCallChannelId: judgeCall.id,
      botCommandsChannelId: botCommands.id,
      playerRoleId: role.id,
    });
  } catch (e) {
    return interaction.editReply(
      `Discord channels are set up, but saving their ids back to KDT failed: ${e.message}\n` +
      `The event will still work, but the site's live page may not show the right channels yet — try again or let me know.`
    );
  }

  const embed = new EmbedBuilder()
    .setTitle(`🏆 ${name}`)
    .setDescription(`EventID: \`${eventId}\`\nFormat: ${FORMATS[format].label}\nType: ${TOURNAMENT_TYPES.find(t => t.value === tournamentType).name}`)
    .addFields(
      { name: 'Starts', value: `<t:${Math.floor(startAtDate.getTime() / 1000)}:F>`, inline: true },
      { name: 'Timed rounds', value: timedRounds ? `${roundMinutes} min` : 'No', inline: true },
    )
    .setColor(0xffc24d);

  await interaction.editReply({
    content: `Event created. Registration channel: ${botCommands}`,
    embeds: [embed],
  });
}

module.exports = { data, execute };
