// /create — admin-only. Creates a live tournament: the KDT-side record (via
// server.js's /api/live-events), then this event's own Discord category +
// MainChat/JudgeCall/botcommands channels + an EventIdPlayer role, writing
// those ids back onto the KDT record so later commands (/roundstart,
// /coverage, etc.) know where to post.
//
// Flow, across 3 steps (Discord has no single "big form with dropdowns"
// component — a modal can't hold select menus on the discord.js/Discord API
// version this bot runs against, and there's no calendar/date-picker
// component anywhere in Discord's API at all):
//   1. /create itself asks type/format/timed_rounds — Discord already
//      renders a required choice as a native dropdown right in the command,
//      so these never need a popup at all.
//   2. Submitting the command pops a modal for the only two fields that
//      truly have to be typed: Event Name and EventID.
//   3. Submitting that modal replies with a dropdown picker: Start Date
//      (the next 24 real days by name, e.g. "Sat, Dec 27, 2026", plus a
//      "Different date…" escape hatch for anything further out), Start
//      Hour, Start Minute, and — only when timed_rounds is true — Round
//      Length (15 minutes up through 7 days, as named presets, so a
//      48/72/96-hour round is just another dropdown entry, not something
//      anyone computes or types). No separate "multi-day?" question is
//      needed — picking a multi-day round length already says that.
// The event is created automatically the instant every dropdown in step 3
// has a value; there's no separate "confirm" button to click.
'use strict';

const crypto = require('crypto');
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder,
  StringSelectMenuBuilder, GuildScheduledEventEntityType, GuildScheduledEventPrivacyLevel,
} = require('discord.js');
const kdt = require('../lib/kdtApi');
const { FORMATS } = require('../lib/deckLegality');
const {
  parseEasternDateOnly, formatEasternDateLabel, upcomingEasternDates,
  formatTimeLabel, combineEasternDateTime, ROUND_LENGTH_OPTIONS,
} = require('../lib/time');

const TOURNAMENT_TYPES = [
  { name: 'Swiss', value: 'swiss' },
  { name: 'Single Elimination', value: 'se' },
  { name: 'Double Elimination', value: 'de' },
  { name: 'Round Robin', value: 'round_robin' },
];

const UPCOMING_DAYS = 24; // + 1 "Different date…" entry = 25, the select-menu option cap.
const DRAFT_TTL_MS = 20 * 60 * 1000; // abandoned drafts self-clean after 20 min.

// In-memory "fill out these dropdowns" state while an admin works through
// step 3. Keyed by a random draftId carried in each dropdown/modal's
// customId. Nothing here needs to survive a bot restart — an abandoned
// draft just means re-running /create.
const drafts = new Map();
function scheduleDraftCleanup(draftId) {
  const t = setTimeout(() => drafts.delete(draftId), DRAFT_TTL_MS);
  if (t.unref) t.unref();
}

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

  const modal = new ModalBuilder()
    .setCustomId(`create:main:${tournamentType}:${format}:${timedRounds}`)
    .setTitle('Create Live Tournament');

  const nameInput = new TextInputBuilder()
    .setCustomId('name').setLabel('Event Name')
    .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
  const eventIdInput = new TextInputBuilder()
    .setCustomId('eventid').setLabel('EventID (e.g. S10-PLAYOFFS)')
    .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(32);

  modal.addComponents(
    new ActionRowBuilder().addComponents(nameInput),
    new ActionRowBuilder().addComponents(eventIdInput),
  );
  await interaction.showModal(modal);
}

function buildPickerRows(draftId, draft) {
  const dates = upcomingEasternDates(UPCOMING_DAYS);
  const dateOptions = dates.map(d => ({ label: d.label, value: d.value, default: draft.date === d.value }));
  dateOptions.push({
    label: '📅 Different date… (type it in)',
    value: 'custom',
    default: !!draft.date && !dates.some(d => d.value === draft.date),
  });

  const hourOptions = [];
  for (let h = 0; h < 24; h++) {
    hourOptions.push({ label: formatTimeLabel(h, 0), value: String(h), default: draft.hour === h });
  }

  const minuteOptions = [0, 15, 30, 45].map(m => ({
    label: `:${String(m).padStart(2, '0')}`, value: String(m), default: draft.minute === m,
  }));

  const rows = [
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`create:select:${draftId}:date`).setPlaceholder('Start date').addOptions(dateOptions)
    ),
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`create:select:${draftId}:hour`).setPlaceholder('Start hour').addOptions(hourOptions)
    ),
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`create:select:${draftId}:minute`).setPlaceholder('Start minute').addOptions(minuteOptions)
    ),
  ];

  if (draft.timedRounds) {
    const roundOptions = ROUND_LENGTH_OPTIONS.map(o => ({ ...o, default: String(draft.roundMinutes) === o.value }));
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId(`create:select:${draftId}:roundlen`).setPlaceholder('Round length').addOptions(roundOptions)
    ));
  }
  return rows;
}

function renderDraftContent(draft) {
  const dateStr = draft.dateLabel || '—';
  const timeStr = (draft.hour !== null && draft.minute !== null) ? formatTimeLabel(draft.hour, draft.minute) : '—';
  const lines = [
    `**${draft.name}** (\`${draft.eventId}\`)`,
    `Start date: **${dateStr}**`,
    `Start time: **${timeStr}** (US Eastern)`,
  ];
  if (draft.timedRounds) {
    const opt = ROUND_LENGTH_OPTIONS.find(o => o.value === String(draft.roundMinutes));
    lines.push(`Round length: **${opt ? opt.label : '—'}**`);
  }
  lines.push('', 'Pick any remaining dropdowns below — the event is created automatically once everything above is set.');
  return lines.join('\n');
}

function draftIsComplete(draft) {
  return !!draft.date && draft.hour !== null && draft.minute !== null && (!draft.timedRounds || !!draft.roundMinutes);
}

async function handleModalSubmit(interaction) {
  if (!interaction.customId.startsWith('create:')) return;
  const parts = interaction.customId.split(':');
  const kind = parts[1];

  if (kind === 'main') {
    const [, , tournamentType, format, timedRoundsRaw] = parts;
    const timedRounds = timedRoundsRaw === 'true';
    const name = interaction.fields.getTextInputValue('name').trim();
    const eventId = interaction.fields.getTextInputValue('eventid').trim().toUpperCase();

    const draftId = crypto.randomUUID();
    const draft = {
      tournamentType, format, timedRounds, name, eventId,
      date: null, dateLabel: null, hour: null, minute: null, roundMinutes: null,
    };
    drafts.set(draftId, draft);
    scheduleDraftCleanup(draftId);

    await interaction.reply({
      ephemeral: true,
      content: renderDraftContent(draft),
      components: buildPickerRows(draftId, draft),
    });
    return;
  }

  if (kind === 'customdate') {
    const draftId = parts[2];
    const draft = drafts.get(draftId);
    if (!draft) {
      const payload = { content: "This form expired — run `/create` again.", components: [] };
      if (interaction.isFromMessage && interaction.isFromMessage()) return interaction.update(payload);
      return interaction.reply({ ephemeral: true, ...payload });
    }

    const raw = interaction.fields.getTextInputValue('customdate').trim();
    const iso = parseEasternDateOnly(raw);
    if (!iso) {
      const payload = {
        content: `Couldn't parse "${raw}" as a date — try e.g. "2027-02-14", then pick "Different date…" again from the dropdown below.`,
        components: buildPickerRows(draftId, draft),
      };
      if (interaction.isFromMessage && interaction.isFromMessage()) return interaction.update(payload);
      return interaction.reply({ ephemeral: true, ...payload });
    }

    draft.date = iso;
    draft.dateLabel = formatEasternDateLabel(iso);
    await advanceDraft(interaction, draftId, draft);
  }
}

async function handleSelectMenu(interaction) {
  if (!interaction.customId.startsWith('create:select:')) return;
  const [, , draftId, field] = interaction.customId.split(':');
  const draft = drafts.get(draftId);
  if (!draft) {
    return interaction.update({ content: "This form expired — run `/create` again.", components: [] }).catch(() => {});
  }

  const value = interaction.values[0];

  if (field === 'date') {
    if (value === 'custom') {
      const modal = new ModalBuilder().setCustomId(`create:customdate:${draftId}`).setTitle('Enter Start Date');
      const dateInput = new TextInputBuilder()
        .setCustomId('customdate').setLabel('Start Date (US Eastern)')
        .setPlaceholder('2027-02-14').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(16);
      modal.addComponents(new ActionRowBuilder().addComponents(dateInput));
      await interaction.showModal(modal);
      return;
    }
    draft.date = value;
    draft.dateLabel = formatEasternDateLabel(value);
  } else if (field === 'hour') {
    draft.hour = parseInt(value, 10);
  } else if (field === 'minute') {
    draft.minute = parseInt(value, 10);
  } else if (field === 'roundlen') {
    draft.roundMinutes = parseInt(value, 10);
  }

  await advanceDraft(interaction, draftId, draft);
}

// Shared by both the dropdown handler and the "custom date" modal handler:
// re-render the picker if something's still missing, or finalize (create
// the KDT event + Discord channels/role) the instant everything is set.
async function advanceDraft(interaction, draftId, draft) {
  // A select-menu interaction always edits its own message in place. A
  // modal submit only does (via isFromMessage()) when that modal was shown
  // in response to a message component — true here for the "custom date"
  // modal (always opened from the date dropdown), false for the top-level
  // /create modal (opened from the slash command itself, handled above
  // before this function is ever called for that case).
  const fromMessage = interaction.isStringSelectMenu() || (interaction.isFromMessage && interaction.isFromMessage());

  if (!draftIsComplete(draft)) {
    const payload = { content: renderDraftContent(draft), components: buildPickerRows(draftId, draft) };
    if (fromMessage) return interaction.update(payload);
    return interaction.reply({ ephemeral: true, ...payload });
  }

  // Complete — defer (KDT + Discord channel/role creation can take a few
  // seconds, longer than Discord's 3-second initial-ack window) then finalize.
  if (fromMessage) await interaction.deferUpdate();
  else await interaction.deferReply({ ephemeral: true });

  drafts.delete(draftId);
  await finalizeCreate(interaction, draft);
}

async function finalizeCreate(interaction, draft) {
  const startAtDate = combineEasternDateTime(draft.date, draft.hour, draft.minute);
  if (!startAtDate) {
    return interaction.editReply({ content: "Something went wrong combining the date/time — run `/create` again.", components: [] });
  }

  // 1. KDT-side record first — if this fails (duplicate EventID, auth, etc.)
  // we haven't touched Discord at all yet, nothing to clean up.
  let liveEvent;
  try {
    liveEvent = await kdt.createLiveEvent({
      eventId: draft.eventId, name: draft.name, tournamentType: draft.tournamentType, format: draft.format,
      timedRounds: draft.timedRounds, roundMinutes: draft.timedRounds ? draft.roundMinutes : null,
      startAt: startAtDate.toISOString(),
    });
  } catch (e) {
    return interaction.editReply({ content: `Couldn't create the event in KDT: ${e.message}`, components: [] });
  }

  // 2. Discord side: category + 3 channels + role.
  const guild = interaction.guild;
  let category, mainChat, judgeCall, botCommands, role;
  try {
    role = await guild.roles.create({
      name: `${draft.eventId}Player`, mentionable: true,
      reason: `Live event ${draft.eventId} created by ${interaction.user.tag}`,
    });
    category = await guild.channels.create({ name: `${draft.name} (${draft.eventId})`, type: ChannelType.GuildCategory });
    mainChat = await guild.channels.create({ name: `mainchat-${draft.eventId}`, type: ChannelType.GuildText, parent: category.id });
    judgeCall = await guild.channels.create({ name: `judgecall-${draft.eventId}`, type: ChannelType.GuildText, parent: category.id });
    botCommands = await guild.channels.create({ name: 'botcommands', type: ChannelType.GuildText, parent: category.id });
  } catch (e) {
    // Discord side partially failed — the KDT record still exists so an
    // admin can retry channel setup rather than losing the event entirely.
    return interaction.editReply({
      content: `Created the KDT event record, but setting up Discord channels/role failed: ${e.message}\n` +
        `The event (${draft.eventId}) still exists in KDT — you may need to finish channel setup by hand, or \`/destroy\` and retry.`,
      components: [],
    });
  }

  // 3. Write the Discord ids back onto the KDT record.
  try {
    await kdt.updateLiveEvent(draft.eventId, {
      categoryChannelId: category.id, mainChatChannelId: mainChat.id,
      judgeCallChannelId: judgeCall.id, botCommandsChannelId: botCommands.id, playerRoleId: role.id,
    });
  } catch (e) {
    return interaction.editReply({
      content: `Discord channels are set up, but saving their ids back to KDT failed: ${e.message}\n` +
        `The event will still work, but the site's live page may not show the right channels yet — try again or let me know.`,
      components: [],
    });
  }

  // 4. Discord's own native Scheduled Event (the server's "Events" tab) —
  // user request 2026-12-26: "an event in the server event tab should be
  // made for this event when created with the start time etc." An EXTERNAL
  // scheduled event (not tied to a voice/stage channel — this tournament
  // runs in text channels + the KDT site) requires BOTH a start and an end
  // time; there's no real known end time at creation (round count isn't
  // fixed until /eventstart, and timed-round length varies per event), so
  // this defaults to a 24h window as a placeholder — admins can drag the end
  // time out in Discord's own Events UI if the event runs longer. Best-
  // effort: a failure here shouldn't undo the event/channels/role already
  // created above.
  try {
    const scheduledEndTime = new Date(startAtDate.getTime() + 24 * 60 * 60 * 1000);
    const scheduledEvent = await guild.scheduledEvents.create({
      name: draft.name,
      description: `EventID: ${draft.eventId} — ${FORMATS[draft.format].label}. Registration/pairings in #${mainChat.name}.`,
      scheduledStartTime: startAtDate,
      scheduledEndTime,
      privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
      entityType: GuildScheduledEventEntityType.External,
      entityMetadata: { location: `#${mainChat.name}` },
    });
    // Saved so /eventstart can flip this from Scheduled to Active the moment
    // the tournament actually begins (user request 2026-12-26: "when an
    // event is started by the command of the admin, the event should start
    // as well") — without this id there'd be no way to find the scheduled
    // event back again later.
    await kdt.updateLiveEvent(draft.eventId, { discordScheduledEventId: scheduledEvent.id });
  } catch (e) {
    console.error('[create] Discord scheduled event creation/save failed (continuing — event/channels/role are already set up fine):', e.message);
  }

  const roundOpt = ROUND_LENGTH_OPTIONS.find(o => o.value === String(draft.roundMinutes));
  const embed = new EmbedBuilder()
    .setTitle(`🏆 ${draft.name}`)
    .setDescription(`EventID: \`${draft.eventId}\`\nFormat: ${FORMATS[draft.format].label}\nType: ${TOURNAMENT_TYPES.find(t => t.value === draft.tournamentType).name}`)
    .addFields(
      { name: 'Starts', value: `<t:${Math.floor(startAtDate.getTime() / 1000)}:F>`, inline: true },
      { name: 'Timed rounds', value: draft.timedRounds ? (roundOpt ? roundOpt.label : `${draft.roundMinutes} min`) : 'No', inline: true },
    )
    .setColor(0xffc24d);

  await interaction.editReply({
    content: `Event created. Registration channel: ${botCommands}`,
    embeds: [embed],
    components: [],
  });
}

module.exports = { data, execute, handleModalSubmit, handleSelectMenu };
