# Duel Tools — Ra / Obelisk / Academy / GLITCH / Uncle Mike's event tags

Pulled live from every replay across all 631 batches (41,465 replays, 679 distinct event labels total).

## Why these weren't in the Event Database list

The Admin "Events" tab (`GET /api/events`, the 120-item list sent earlier) is a **curated catalog scoped to Format Library-style decklist-bracket tournaments** — events explicitly registered via "Add Event Data CSV" (`POST /api/events/:code/ensure`). GFWL season/week matches, DB Ladder, FL Ladder, Uncle Mike's imports, and DuelingBook's own native rank-tier labels are never registered into that catalog — they exist purely as raw `eventLabel` strings tagged directly on individual replay records. The only system-wide way to see them today is the Admin "Bulk Relabel Replays by Event Label" search tool, or this pull.

## DuelingBook's own native rank-tier labels (Academy/Obelisk/Ra/Slifer)

Most of these have already been cleaned up by the "Clean Up Legacy Rank-Tier Labels" admin tool into `TIER-YEAR` form:

| Label | Replays |
|---|---|
| ACADEMY-2026 | 156 |
| ACADEMY-2025 | 29 |
| ACADEMY-2023 | 17 |
| ACADEMY-2024 | 14 |
| RA-2026 | 476 |
| RA-2023 | 171 |
| RA-2024 | 153 |
| RA-2025 | 104 |
| OBELISK-2026 | 116 |
| OBELISK-2024 | 46 |
| OBELISK-2025 | 32 |
| OBELISK-2023 | 16 |
| OBELISK-2022 | 9 |

**Not yet cleaned up / outliers** (worth a look with the tier-clean tool, or a manual check):
- `RA 394`, `RA 397`, `RA 398`, `RA 413`, `RA 427`, `RA 428`, `RA 431`, `RA 432`, `RA 441`, `RA 446`, `RA 454`, `RA 457`, `RA 460`, `RA 478`, `RA 487`, `RA 495`, `RA 515`, `RA 516` — 16 legacy "RA + room number" labels, 1-3 replays each, that the tier-cleanup tool hasn't converted yet.
- `ACAD2026` (2 replays) — no hyphen, doesn't match the cleaner's expected `ACADEMY-YYYY`/`ACAD-YYYY` pattern.
- `ACADEMY + GFF` (29 replays) — a compound label, won't be picked up by the tier cleaner either.
- **No "SLIFER" labels currently exist in the data at all.**

## GLITCH / GER-GLITCH

Only the `GER-GLITCH NN` form appears live (the server also has a bare `GLITCH NN` date table ready for it, but nothing is currently tagged that way):

GER-GLITCH 01 (8), 02 (12), 03 (16), 04 (11), 05 (12), 06 (16), 06,66 (1 — likely a typo/merge artifact), 07 (8), 08 (19), 09 (7), 10 (2), 11 (17), 12 (11), 13 (22), 14 (19), 15 (6), 16 (14).

## Uncle Mike's (goatworld.community) imports — `UM-*`

| Label | Replays | Category |
|---|---|---|
| UM-LADDER-2025 | 1013 | Ladder Matches |
| UM-LADDER-2026 | 4 | Ladder Matches |
| UM-ACAD-2026 | 102 | Slifer, Ra & Obelisk (Uncle Mike's own Academy category) |
| UM-3V3LGR-2026 | 226 | 3v3 League Matches |
| UM-3V3S1MVP | 2 | 3v3 League (season MVP tag) |
| UM-SNG-2025 | 9 | Sit-n-Go Matches |
| UM-GW05 | 63 | Tournament |
| UM-BF25 | 49 | Tournament |
| UM-XWSQ25 | 50 | Tournament |
| UM-GW04 | 37 | Tournament |
| UM-WFR02 | 18 | Tournament |
| UM-AUSVITA01 | 19 | Tournament |
| UM-WFR01 | 16 | Tournament |
| UM-BF2026 | 15 | Tournament |
| UM-GW5T8 | 9 | Tournament (Top 8) |
| UM-BF25T8 | 7 | Tournament (Top 8) |
| UM-GW04T8 | 7 | Tournament (Top 8) |
| UM-XWSQTOP8 | 6 | Tournament (Top 8) |
| UM-WFR02TP4 | 2 | Tournament (Top 4) |
| UM-WFR01TP8 | 1 | Tournament (Top 8) |

## For reference

- **DBLADDER-2026** — 2,390 replays (the DB Ladder lobby-watcher's own tag — not Uncle Mike's).
- **FL-LADDER-*** — 0 replays currently live under this prefix.
