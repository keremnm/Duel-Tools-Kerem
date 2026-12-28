// Background job, started once from bot.js's 'ready' handler: finds live
// events that have finished AND had their decklists/Event-Database record
// fully published by the website's liveFinishCoverage pipeline
// (migratedToEventDatabase === true — index.html, triggered the first time
// an admin opens a finished event), then deletes the Discord
// category/channels /create made for them. The live event's own KDT record
// is left alone — status stays 'finished', already hidden from the Live
// Events list by migratedToEventDatabase — only the explicit /destroy
// command deletes that outright. The player role is also left alone (not
// asked for); say the word if that should go too.
//
// User request 2026-12-27: "once /coverage is used... the discord channels
// made for the event will be deleted after all replays, data, etc is saved
// and uploaded as an event in server." Decklist classification only runs in
// the browser (classifyFromCards, index.html — see coverage.js's own header
// comment), so /coverage itself has no way to know when that part is
// actually finished. Rather than guess with a fixed timeout, this polls for
// the website's own completion signal and only then deletes anything —
// channel deletion is irreversible, so it should never fire on a guess.
'use strict';

const kdt = require('./kdtApi');

const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
let _running = false; // reentrancy guard — a slow run should never overlap the next tick

// Mirrors /destroy's own channel-teardown logic exactly (mainchat/judge-call/
// bot-commands BEFORE the category — Discord doesn't auto-delete a
// category's children when the category itself is deleted, so children must
// go first). Does not touch the player role or the KDT record itself.
async function cleanupOneEvent(guild, event) {
  const failures = [];
  const discordTargets = [
    ['mainchat channel', event.mainChatChannelId],
    ['judge-call channel', event.judgeCallChannelId],
    ['bot-commands channel', event.botCommandsChannelId],
    ['category', event.categoryChannelId],
  ];
  for (const [label, id] of discordTargets) {
    if (!id) continue;
    try {
      const ch = await guild.channels.fetch(id);
      if (ch) await ch.delete(`Auto-cleanup: ${event.eventId} fully migrated to the Event Database`);
    } catch (e) {
      // "Unknown Channel" (10003) means it's already gone — a previous
      // partial run, or someone deleted it by hand — not a real failure.
      if (e.code !== 10003) failures.push(`${label} (${e.message})`);
    }
  }
  return failures;
}

async function checkAndCleanupMigratedEvents(client) {
  if (_running) return;
  _running = true;
  try {
    const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
    const events = await kdt.listLiveEvents();
    const targets = (events || []).filter(e => e.status === 'finished' && e.migratedToEventDatabase && !e.channelsCleanedUp);
    for (const event of targets) {
      const failures = await cleanupOneEvent(guild, event);
      try {
        await kdt.updateLiveEvent(event.eventId, {
          channelsCleanedUp: true,
          channelsCleanupFailures: failures.length ? failures : null,
        });
      } catch (e) {
        // Couldn't record completion — leave channelsCleanedUp unset so the
        // next poll retries rather than silently losing track of this event
        // (channels already deleted this pass will just no-op as "Unknown
        // Channel" next time, which is handled above).
        console.error(`[eventCleanup] ${event.eventId}: cleaned up Discord-side but failed to record it (will retry next poll):`, e.message);
        continue;
      }
      if (failures.length) {
        console.warn(`[eventCleanup] ${event.eventId}: channels removed with ${failures.length} failure(s): ${failures.join(', ')}`);
      } else {
        console.log(`[eventCleanup] ${event.eventId}: Discord channels removed (fully migrated to the Event Database).`);
      }
    }
  } catch (e) {
    console.error('[eventCleanup] poll failed:', e.message);
  } finally {
    _running = false;
  }
}

function startEventCleanupPolling(client) {
  checkAndCleanupMigratedEvents(client).catch(() => {}); // also run once immediately on boot, not just after the first interval
  const t = setInterval(() => checkAndCleanupMigratedEvents(client).catch(() => {}), POLL_INTERVAL_MS);
  if (t.unref) t.unref();
}

module.exports = { startEventCleanupPolling, checkAndCleanupMigratedEvents, cleanupOneEvent };
