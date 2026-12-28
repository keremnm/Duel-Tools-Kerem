// DEPRECATED 2026-12-28 — /register was renamed to /join (user request,
// RetroBot-parity guide: "/join - Register for an upcoming tournament.
// (replaces Register)"). See commands/join.js for the live logic.
//
// This file is intentionally left without {data, execute} exports so
// bot.js's command loader skips it (it logs a one-line warning on boot and
// moves on) and /register is no longer registered with Discord on the next
// restart. Safe to delete this file entirely whenever convenient — nothing
// else references it. (Same pattern as the already-deprecated
// commands/submit.js from the earlier /register merge.)
'use strict';

module.exports = {};
