// DEPRECATED 2026-12-26 — /submit was merged into /register (user request:
// "/submit / register should be the same function... make them /register
// and if you are already registered if you do /register again it lets you
// send a new decklist"). See commands/register.js for the merged logic.
//
// This file is intentionally left without {data, execute} exports so
// bot.js's command loader skips it (it logs a one-line warning on boot and
// moves on) and /submit is no longer registered with Discord on the next
// restart. Safe to delete this file entirely whenever convenient — nothing
// else references it.
'use strict';

module.exports = {};
