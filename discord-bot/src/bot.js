// Entrypoint. Loads every command module in src/commands/, logs in,
// re-registers the command list with Discord (guild-scoped — cheap, shows up
// instantly, and safe to redo on every boot so you never need a separate
// manual "deploy commands" step after adding/changing one), and dispatches
// slash-command interactions to the matching command's execute().
'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Collection, REST, Routes } = require('discord.js');

for (const name of ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_CLIENT_ID', 'KDT_API_BASE', 'KDT_ADMIN_TOKEN']) {
  if (!process.env[name]) {
    console.error(`[boot] Missing required env var ${name} — set it in Railway's Variables tab (or .env locally) and restart.`);
    process.exit(1);
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.DirectMessages,
  ],
  // Needed to receive DM content from players submitting decklists — DMs
  // aren't covered by slash-command interactions, they're plain messages.
  partials: ['CHANNEL'],
});

client.commands = new Collection();
const commandsDir = path.join(__dirname, 'commands');
if (fs.existsSync(commandsDir)) {
  for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
    const command = require(path.join(commandsDir, file));
    if (command && command.data && command.execute) {
      client.commands.set(command.data.name, command);
    } else {
      console.warn(`[boot] ${file} doesn't export {data, execute} — skipped.`);
    }
  }
}
console.log('[boot] Loaded commands:', [...client.commands.keys()].join(', ') || '(none)');

async function registerCommands() {
  const rest = new REST().setToken(process.env.DISCORD_BOT_TOKEN);
  const body = [...client.commands.values()].map(c => c.data.toJSON());
  await rest.put(
    Routes.applicationGuildCommands(process.env.DISCORD_CLIENT_ID, process.env.DISCORD_GUILD_ID),
    { body }
  );
  console.log(`[boot] Registered ${body.length} command(s) to guild ${process.env.DISCORD_GUILD_ID}`);
}

client.once('ready', async () => {
  console.log(`[boot] Logged in as ${client.user.tag}, guild ${process.env.DISCORD_GUILD_ID}`);
  try {
    await registerCommands();
  } catch (e) {
    console.error('[boot] Command registration failed (bot is still running, but slash commands may be stale):', e.message);
  }
  // Background cleanup: deletes a finished event's Discord channels once
  // the website has finished publishing its decklists to the Event Database
  // (see lib/eventCleanup.js's own header for the full reasoning — this is
  // what /coverage's reply message refers to as "within about 15 minutes").
  require('./lib/eventCleanup').startEventCleanupPolling(client);
});

client.on('interactionCreate', async (interaction) => {
  // Live-events eventid dropdown (user request 2026-12-26) -- every command
  // with an eventid option now has .setAutocomplete(true) on it and exports
  // the shared eventIdAutocomplete handler (src/lib/eventAutocomplete.js) as
  // `autocomplete`. Unlike a real command, autocomplete has no ephemeral-
  // error-reply fallback and a ~3s budget, so a failure here just responds
  // empty rather than leaving the interaction to time out.
  if (interaction.isAutocomplete()) {
    const command = client.commands.get(interaction.commandName);
    if (!command || !command.autocomplete) return;
    try {
      await command.autocomplete(interaction, client);
    } catch (e) {
      console.error(`[autocomplete:${interaction.commandName}] failed:`, e);
      if (!interaction.responded) await interaction.respond([]).catch(() => {});
    }
    return;
  }

  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;
    try {
      await command.execute(interaction, client);
    } catch (e) {
      console.error(`[command:${interaction.commandName}] failed:`, e);
      const payload = { content: `Something went wrong running /${interaction.commandName}: ${e.message}`, ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
    return;
  }

  // Modal popups (e.g. /create's "fill in the rest" form). A modal's
  // customId is "<commandName>:<...anything the command needs to carry
  // over from its own options>" — the part before the first ":" says
  // which loaded command's handleModalSubmit() should handle it.
  if (interaction.isModalSubmit()) {
    const commandName = interaction.customId.split(':')[0];
    const command = client.commands.get(commandName);
    if (!command || !command.handleModalSubmit) return;
    try {
      await command.handleModalSubmit(interaction, client);
    } catch (e) {
      console.error(`[modal:${interaction.customId}] failed:`, e);
      const payload = { content: `Something went wrong: ${e.message}`, ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
    return;
  }

  // Dropdown picker steps (e.g. /create's date/time/round-length selects
  // after its modal). Same "<commandName>:..." customId convention as
  // modals above.
  if (interaction.isStringSelectMenu()) {
    const commandName = interaction.customId.split(':')[0];
    const command = client.commands.get(commandName);
    if (!command || !command.handleSelectMenu) return;
    try {
      await command.handleSelectMenu(interaction, client);
    } catch (e) {
      console.error(`[select:${interaction.customId}] failed:`, e);
      const payload = { content: `Something went wrong: ${e.message}`, ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  }
});

// Plain DMs — the registration/decklist-submission conversation, which runs
// as a back-and-forth message exchange, not slash commands (see
// lib/dmFlow.js once that's built).
client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (message.guild) return; // only care about DMs here
  try {
    const dmFlow = require('./lib/dmFlow');
    await dmFlow.handleDirectMessage(message, client);
  } catch (e) {
    console.error('[dm] handler failed:', e);
  }
});

client.login(process.env.DISCORD_BOT_TOKEN);
