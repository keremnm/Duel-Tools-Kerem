// Registers every command in src/commands/ to DISCORD_GUILD_ID (guild-scoped
// = shows up instantly, vs up to an hour for global commands) — run this
// once after adding/changing a command's definition, not on every boot.
'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { REST, Routes } = require('discord.js');

for (const name of ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_CLIENT_ID']) {
  if (!process.env[name]) {
    console.error(`[deployCommands] Missing ${name}`);
    process.exit(1);
  }
}

const commandsDir = path.join(__dirname, 'commands');
const commands = [];
for (const file of fs.readdirSync(commandsDir).filter(f => f.endsWith('.js'))) {
  const command = require(path.join(commandsDir, file));
  if (command && command.data) commands.push(command.data.toJSON());
}

const rest = new REST().setToken(process.env.DISCORD_BOT_TOKEN);

(async () => {
  try {
    // DISCORD_CLIENT_ID is the same Application id the site's Discord LOGIN
    // already uses (1585088542928015542) — one Discord Application can have
    // both an OAuth login and a bot attached, which is what we did here, so
    // this is the same id, not a second one to go create.
    const appId = process.env.DISCORD_CLIENT_ID;
    console.log(`Registering ${commands.length} command(s) to guild ${process.env.DISCORD_GUILD_ID}:`, commands.map(c => c.name).join(', '));
    await rest.put(Routes.applicationGuildCommands(appId, process.env.DISCORD_GUILD_ID), { body: commands });
    console.log('Done.');
  } catch (e) {
    console.error('Command registration failed:', e);
    process.exit(1);
  }
})();
