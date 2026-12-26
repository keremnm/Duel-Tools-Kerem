// /create — admin-only. Creates a live tournament: the KDT-side record (via
// server.js's /api/live-events), then this event's own Discord category +
// MainChat/JudgeCall/botcommands channels + an EventIdPlayer role, writing
// those ids back onto the KDT record so later commands (/roundstart,
// /coverage, etc.) know where to post.
//
// UI split, on purpose: /create itself only asks for the 3 fixed-choice
// fields (type, format, timed_rounds) — Discord already renders a
// required string/boolean choice as a native "type to filter, click to
// pick" dropdown right in the command itself, so there's no UI win from
// moving those into a modal, and since all three are required there's no
// ordering pitfall either. Submitting the command immediately pops up a
// real Discord modal (popup form) for the remaining free-text fields —
// Name, EventID, Start, and (only when timed_rounds is true) Round
// Minutes — which is the part that's actually awkward to fill in one
// option at a time. Asking for round_minutes only inside the modal, and
// only when it's relevant, also means it's never "an optional field stuck
// after a required one," which is exactly what broke before (Discord's
// "every required option must precede every optional option" rule only
// applies to command options, not modal fields).
'use strict';

const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
} = require('discord.js');
const kdt = require('../lib/kdtApi');
const { FORMATS } = require('../lib/deckLegality');
const { parseStartInput } = require('../lib/time');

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
  .addStringOption(o => o.setName('type').setDescription('Tournament type').setRequired(true).addChoices(...TOURNAMENT_TYPES))
  .addStringOption(o => o.setName('format').setDescription('Format').setRequired(true).addChoices(...Object.keys(FORMATS).map(k => ({ name: FORMATS[k].label, value: k }))))
  .addBooleanOption(o => o.setName('timed_rounds').setDescription('Are rounds timed?').setRequired(true));

async function execute(interaction) {
  const tournamentType = interaction.options.getString('type');
  const format = interaction.options.getString('format');
  const timedRounds = interaction.options.getBoolean('timed_rounds');

  // showModal() must be the FIRST response to this interaction (can't
  // deferReply first) — so everything decided from the command's own
  // options gets packed into the modal's customId, ":"-delimited, and
  // unpacked again in handleModalSubmit below once the admin submits the
  // form. (EventID/Name are free text and could contain ":", so they stay
  // out of the customId and come from the modal fields themselves.)
  const modal = new ModalBuilder()
    .setCustomId(`create:${tournamentType}:${format}:${timedRounds}`)
    .setTitle('Create Live Tournament');

  const nameInput = new TextInputBuilder()
    .setCustomId('name')
    .setLabel('Event Name')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(100);

  const eventIdInput = new TextInputBuilder()
    .setCustomId('eventid')
    .setLabel('EventID (e.g. S10-PLAYOFFS)')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(32);

  const startInput = new TextInputBuilder()
    .setCustomId('start')
    .setLabel('Start date/time (US Eastern)')
    .setPlaceholder('2027-01-05 18:00  (assumed EST/EDT — add "UTC" to override)')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(64);

  const rows = [
    new ActionRowBuilder().addComponents(nameInput),
    new ActionRowBuilder().addComponents(eventIdInput),
    new ActionRowBuilder().addComponents(startInput),
  ];

  if (timedRounds) {
    const roundMinutesInput = new TextInputBuilder()
      .setCustomId('round_minutes')
      .setLabel('Minutes per round')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(4);
    rows.push(new ActionRowBuilder().addComponents(roundMinutesInput));
  }

  modal.addComponents(...rows);
  await interaction.showModal(modal);
}

async function handleModalSubmit(interaction) {
  if (!interaction.customId.startsWith('create:')) return;
  await interaction.deferReply({ ephemeral: true });

  const [, tournamentType, format, timedRoundsRaw] = interaction.customId.split(':');
  const timedRounds = timedRoundsRaw === 'true';

  const name = interaction.fields.getTextInputValue('name').trim();
  const eventId = interaction.fields.getTextInputValue('eventid').trim().toUpperCase();
  const startAtRaw = interaction.fields.getTextInputValue('start').trim();

  let roundMinutes = null;
  if (timedRounds) {
    const roundMinutesRaw = interaction.fields.getTextInputValue('round_minutes').trim();
    roundMinutes = parseInt(roundMinutesRaw, 10);
    if (!Number.isFinite(roundMinutes) || roundMinutes < 1) {
      return interaction.editReply(`"${roundMinutesRaw}" isn't a valid number of minutes — enter a whole number of 1 or more.`);
    }
  }

  const startAtDate = parseStartInput(startAtRaw);
  if (!startAtDate) {
    return interaction.editReply(`Couldn't parse "${startAtRaw}" as a date/time. Try something like "2027-01-05 18:00" (assumed US Eastern).`);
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

module.exports = { data, execute, handleModalSubmit };
