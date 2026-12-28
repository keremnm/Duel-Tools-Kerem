// /mod — the admin/judge/tournament-team command guide. Gated the exact
// same way every other admin-only command in this bot already is
// (PermissionFlagsBits.ManageGuild on the command itself) — Discord hides
// and refuses this command for anyone without that permission, so there's
// no separate in-command check needed the way /help's footer does.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('mod')
  .setDescription('(Admin) View the KDT bot moderator command guide.')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

const GUIDE = `**KDT Bot — Moderator Guide**
*Only usable by admins, judges, and the tournament team.*

**Tournament Creation**
\`/create\` — Create a new live tournament.
\`/destroy\` — Permanently delete a live event and its Discord channels/role.
\`/eventstart\` — Lock registration and start round 1.
\`/roundstart\` — Import the previous round's replays and start the next round.
\`/continuetopcut\` — Seed a top cut bracket from current standings.
\`/coverage\` — Close out a finished event: import final replays, post results, save it to the Event Database.

**Tournament Registration**
\`/manualadd\` — Manually register a player.
\`/manualdrop\` — Manually drop a player.
\`/close\` — Close tournament registration.
\`/open\` — Open tournament registration.

**Tournament Hosting**
\`/pastereplay\` — Attach a replay to a match that was finalized with no replay available.
\`/doublematchloss\` — Both players failed to play their match — loss for both.

**Match Reporting (on a player's behalf)**
\`/manualwon\` — Confirm a win on a player's behalf.
\`/manualloss\` — Report a loss on a player's behalf.

Channel cleanup after \`/coverage\` is automatic — the bot checks every 15 minutes for events whose decklists have finished publishing on the website, then deletes that event's Discord channels on its own.`;

async function execute(interaction) {
  await interaction.reply({ content: GUIDE, ephemeral: true });
}

module.exports = { data, execute };
