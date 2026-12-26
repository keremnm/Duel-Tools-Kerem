// /pairings — posts the link to the KDT site's live events page. User
// request 2026-12-26: "/pairings should send the link to the live events
// page on KDT". The "Live" tab was merged into Events (see index.html's
// eventsShowList()/liveEventsInit()), so that page now shows whichever
// events are live at the very top with their pairings, which is the actual
// thing this command is for — not a bot-rendered pairings list.
'use strict';

const { SlashCommandBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');

// kdt.base is KDT_API_BASE (e.g. ".../api" — see README's env var docs).
// Deriving the site root from that instead of hardcoding the Railway URL a
// second time in bot code means this never goes stale if the URL changes —
// only the one env var needs updating.
const SITE_BASE = (kdt.base || '').replace(/\/api\/?$/, '');
const EVENTS_URL = SITE_BASE ? `${SITE_BASE}/events` : null;

const data = new SlashCommandBuilder()
  .setName('pairings')
  .setDescription('Get the link to the live events page on the KDT site.');

async function execute(interaction) {
  if (!EVENTS_URL) {
    return interaction.reply({
      content: "KDT_API_BASE isn't set for this bot (or doesn't end in /api), so I can't build the site link — check Railway's env vars.",
      ephemeral: true,
    });
  }
  await interaction.reply(`🔴 Live events & pairings: ${EVENTS_URL}`);
}

module.exports = { data, execute };
