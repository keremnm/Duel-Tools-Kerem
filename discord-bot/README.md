# KDT Discord Tournament Bot

Runs as its own Railway service inside the same project as the main Duel Tools
site. Keeps live tournament state (registrations, pairings, standings, round
timers) in its own Postgres database (the `DATABASE_URL` Railway injects once
the Postgres plugin is added to the project); the KDT site itself reads live
event data through new `server.js` endpoints the bot calls. Deck legality and
DuelingBook deck-URL lookups reuse the main site's existing GOAT banlist logic
and its existing `/api/proxy/deck-ydk` endpoint — no duplicate card data, and
no new server.js surface needed for that part.

## Setup (Railway)

1. New service in the same Railway project as the main site. Root directory:
   `discord-bot` (this folder, inside the `Duel Tools` repo).
2. Add the Postgres plugin to the project if not already added — Railway
   auto-injects `DATABASE_URL` into every service in the project.
3. Service Variables:
   - `DISCORD_BOT_TOKEN` — from the Discord Developer Portal, Bot tab. Never
     commit this; Railway env var only.
   - `DISCORD_GUILD_ID` — the GFWL Discord server's id (slash commands are
     registered guild-scoped for instant updates while this is in active
     development; can move to global registration later once stable).
   - `KDT_API_BASE` — the main site's API base, e.g.
     `https://duel-tools-kerem-production.up.railway.app/api`.
   - `KDT_ADMIN_TOKEN` — an admin-level KDT auth token the bot uses to call
     KDT's existing replay-import/decklist endpoints at `/coverage` time.

## Local dev

```
npm install
npm run deploy-commands   # registers slash commands to DISCORD_GUILD_ID
npm start
```

## Status

Early scaffold — see `claude/` project docs (or ask) for the full feature
spec this is being built against. Building in phases:

1. Deck legality/parsing (`src/lib/deckLegality.js`) — done, not yet wired to
   a command.
2. `/create` + registration DM flow (format select, DB username, decklist
   submission + legality check + decklist image).
3. Tournament engine: Swiss/SE/DE/RR pairing generation, round-count-by-
   attendance table, OWP/OOWP standings.
4. `/eventstart`, `/roundstart` (DM pairings, fast parallel replay import of
   the prior round), round timer, `/won` / `/loss` / `/drop`.
5. `/standings` (live, strikethrough for dropped), `/continueTOPcut`,
   `/coverage` (finalize — push replays/decklists into KDT, event goes from
   LIVE to a normal KDT event), `/destroy`.
6. KDT site side: Events tab LIVE badge, bracket/pairings page, live
   standings tab, click-through player page (decklist + per-round table).
