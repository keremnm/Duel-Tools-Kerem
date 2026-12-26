# KDT Discord Tournament Bot

Runs as its own Railway service inside the same project as the main Duel
Tools site. It has **no database of its own** — live tournament state
(registrations, pairings, match results, round timers) lives in the main
site's own `server.js` store (`db.liveEvents`, same pattern as the GFWL
data), reached through a set of `/api/live-events/...` endpoints built for
this bot. That was a deliberate choice: once an event finishes (`/coverage`),
its EventID is already a normal KDT event tag with real imported replays
under it — nothing needs to be migrated or exported from a separate
database. Deck legality and DuelingBook deck-URL lookups reuse the main
site's existing GOAT banlist logic and its `/api/proxy/deck-ydk` endpoint —
no duplicate card data here either.

Because of this, the bot has exactly one real dependency on the main site
being configured correctly: **`JWT_SECRET` must be a fixed value set as an
explicit Railway variable on the main site service.** If it's left unset,
`server.js` falls back to generating a random one on every boot/redeploy,
silently invalidating every previously-issued token (`KDT_ADMIN_TOKEN`
included) and producing a confusing "Sign in required" error from commands
that otherwise look fine. Set it once, and don't change it again — changing
it invalidates every token issued under the old value, including this
bot's.

## Setup (Railway)

1. New service in the same Railway project as the main site. Root directory:
   `discord-bot` (this folder, inside the `Duel Tools` repo).
2. Service Variables:
   - `DISCORD_BOT_TOKEN` — from the Discord Developer Portal, Bot tab. Never
     commit this; Railway env var only.
   - `DISCORD_GUILD_ID` — the GFWL Discord server's id (slash commands are
     registered guild-scoped for instant updates while this is in active
     development; can move to global registration later once stable).
   - `KDT_API_BASE` — the main site's API base, e.g.
     `https://duel-tools-kerem-production.up.railway.app/api`.
   - `KDT_ADMIN_TOKEN` — an admin-level KDT auth token (a JWT minted by
     logging into an admin account on the main site — `localStorage.getItem('dt_token')`
     in the browser console after logging in). Admin accounts are exempt from
     KDT's single-active-session check, so this token keeps working even
     while that admin account is also logged in (or logs out) elsewhere.
     **Only needs replacing if `JWT_SECRET` on the main site ever changes.**
3. No Postgres plugin, no `DATABASE_URL` — don't add one.

## Local dev

```
npm install
npm run deploy-commands   # registers slash commands to DISCORD_GUILD_ID
npm start
```

## Commands

- `/create` — admin. Asks type/format/timed-rounds as native dropdowns, a
  tiny modal for Event Name + EventID, then an all-dropdown picker (Eastern
  date/hour/minute, plus round length when timed) that creates the event the
  instant every field has a value. Also creates the Discord category, 3
  channels (mainchat/judgecall/botcommands), and a player role.
- `/register` / `/submit` — player-facing. Opens a DM conversation
  (`src/lib/dmFlow.js`): confirms/collects a DuelingBook username, then a
  decklist (DuelingBook URL, YDKe code, or raw `.ydk` text — all three
  supported and cross-checked to decode identically), checks GOAT legality,
  and renders a decklist image.
- `/eventstart` — admin. Shuffles (3x) and pairs round 1 via the right
  engine for the event's format (`src/lib/pairing.js`: Swiss, SE/DE bracket
  seeding, or a full Round Robin schedule generated and saved upfront), DMs
  pairings, assigns the player role.
- `/won`, `/loss` — players report their own match. The KDT API enforces
  loser-reports-first (`/loss`) before a winner's `/won` is accepted — the
  commands surface that ordering with a friendly message rather than a raw
  error. `/won` takes the DuelingBook replay link (or bare id).
- `/drop` — self-drop, or admin-drop of someone else. Auto-forfeits any open
  match for the dropped player so the round isn't left dangling.
- `/roundstart` — admin. Imports the just-finished round's replays **in
  parallel** (`src/lib/replayImport.js` — the slow part is DuelingBook/
  CapSolver solving an uncached replay, 40-90s, so every match in the round
  fires at once, independently) into the right player's KDT batch (looked
  up/created via the existing alias-aware `/api/batches/by-player` route,
  cross-linked to the opponent automatically by `server.js`'s own replay-save
  logic), then generates and DMs the next round's pairings and (re)starts the
  round timer if timed. **Known scope cut:** imported replays are saved with
  `parsed: null` — the raw play-by-play is kept, but the rich per-game
  win/score/deck-type summary the site's manual import computes
  (`parseMatch()` in `index.html`, plus ~12 helper functions) was not ported
  this round; it's a large, separate piece of work that needs real replay
  data to validate against, which wasn't available while building this.
- `/standings` — current rank/record/OWP/OOWP, dropped players tagged.
- `/continuetopcut` — admin. Seeds a top-cut SE bracket from current
  standings once Swiss/RR rounds are done; the event switches to SE-style
  bracket advancement for `/roundstart` from then on.
- `/coverage` — admin. Imports the final round's replays (the one round a
  later `/roundstart` never gets to sweep, since there's no next round),
  posts final standings (and the champion, for SE/DE/top-cut events), marks
  the event finished.
- `/destroy` — admin, destructive, requires `confirm:true`. Deletes the
  event's Discord category/channels/role and its KDT record. Already-
  imported replays are untouched (they're normal KDT batch data by then).

## Known gaps / follow-ups

- `/roundstart`'s replay import doesn't compute the rich per-game `parsed`
  summary (see above) — site UI viewing one of these replays should degrade
  to showing raw data rather than the usual summary until that's ported.
- DE (double elimination) only advances the winners' bracket — no losers-
  bracket progression is built yet; treated the same as SE beyond round 1.
- A timed round's "time has been called" announcement is an in-memory
  `setTimeout` — it's lost if the bot restarts mid-round.
- Site side (KDT's own UI): Events tab LIVE badge, pairings/bracket page,
  live Standings tab, dropped-player tag, click-through player page — not
  built yet.
