// /help — the player-facing command guide, shown to everyone. Admin/judge/
// tournament-team-only commands are deliberately left out (those live in
// /mod instead, gated the same way every other admin command already is —
// PermissionFlagsBits.ManageGuild) — someone with that permission gets one
// extra line pointing them to /mod, rather than this command growing a
// second copy of that list to keep in sync.
'use strict';

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('help')
  .setDescription('View the KDT bot command guide.');

const GUIDE = `**How to Use This Bot**

**Cards**
\`/card\` — Look up a card.

**Match Reporting**
\`/loss\` — Report that you lost your match this round.
\`/won\` — Report that you won your match this round (attach the replay).
\`/undo\` — Undo your last report this round, if you made a mistake.

**Tournaments**
\`/join\` — Register for a live tournament (or resubmit your decklist if you already are).
\`/drop\` — Drop from a tournament.
\`/bracket\` / \`/pairings\` — Link to the live events/brackets page on the KDT site.
\`/standings\` — Current standings for a live event (DMed to you, with tiebreakers).
\`/timer\` — Time remaining in the current round.
\`/film\` — A player's replays from one live event.

**Stats**
\`/stats\` — A player's all-time win/loss record.
\`/leaderboard\` — Top 16 rated players (min 100 matches).
\`/h2h\` — Head-to-head record between two players.
\`/records\` — Your (or someone's) last 10 matches with replay links.
\`/profile\` — A player's profile.

**Info**
\`/legal\` — Privately check if your deck is legal.
\`/username\` — Link your Discord account to your KDT/DuelingBook profile.

**Misc.**
\`/rng\` — Random number from 1 to X.
\`/flip\` — Flip a coin.
\`/dice\` — Roll a 6-sided die.
\`/help\` — This guide.`;

async function execute(interaction) {
  const isMod = !!(interaction.memberPermissions && interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild));
  const footer = isMod ? '\n\n*You have mod permissions — run `/mod` for the admin command guide.*' : '';
  await interaction.reply({ content: GUIDE + footer, ephemeral: true });
}

module.exports = { data, execute };
