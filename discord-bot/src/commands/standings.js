// /standings — posts the current Swiss/round-robin standings (score, OWP,
// OOWP, record), as computed by server.js's own computeLiveEventStandings
// (the same math the site's Live Standings tab will use — see task #212).
// Dropped players are shown with a tag rather than removed, since their
// results still count for everyone else's OWP/OOWP.
'use strict';

const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const kdt = require('../lib/kdtApi');
const { eventIdAutocomplete } = require('../lib/eventAutocomplete');

const data = new SlashCommandBuilder()
  .setName('standings')
  .setDescription('Show the current standings for a live event.')
  .addStringOption(o => o.setName('eventid').setDescription('The EventID').setAutocomplete(true).setRequired(true));

async function execute(interaction) {
  await interaction.deferReply();
  const eventId = interaction.options.getString('eventid').trim().toUpperCase();

  let event, rows;
  try {
    event = await kdt.getLiveEvent(eventId);
    rows = await kdt.getStandings(eventId);
  } catch (e) {
    return interaction.editReply(`Couldn't load standings for \`${eventId}\`: ${e.message}`);
  }

  if (!rows.length) return interaction.editReply(`No participants yet in \`${eventId}\`.`);

  const lines = rows.map((r) => {
    const tag = r.dropped ? ' — **DROPPED**' : '';
    const record = `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ''}`;
    return `**${r.rank}.** ${r.name} — ${record} (${r.score} pts, OWP ${(r.owp * 100).toFixed(1)}%, OOWP ${(r.oowp * 100).toFixed(1)}%)${tag}`;
  });

  // Discord embed descriptions cap at 4096 chars — chunk into multiple
  // embeds for a big field rather than silently truncating standings.
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const line of lines) {
    if (curLen + line.length + 1 > 3800) { chunks.push(cur); cur = []; curLen = 0; }
    cur.push(line);
    curLen += line.length + 1;
  }
  if (cur.length) chunks.push(cur);

  const embeds = chunks.map((chunk, i) => new EmbedBuilder()
    .setTitle(i === 0 ? `Standings — ${event.name}${event.currentRound ? ` (Round ${event.currentRound}${event.totalRounds ? `/${event.totalRounds}` : ''})` : ''}` : undefined)
    .setDescription(chunk.join('\n'))
    .setColor(0x4da6ff));

  await interaction.editReply({ embeds });
}

module.exports = { data, execute, autocomplete: eventIdAutocomplete };
