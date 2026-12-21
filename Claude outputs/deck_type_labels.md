# Deck Type Labels — Live Production Snapshot (2026-12-20)

Pulled from `_globalRecords` on the live site (41,238 total decided-match records). This is every distinct `myDeck` value currently in use, most-played first. Classifications come from the YDK-based classifier where a decklist is saved, and a keyword/card-based classifier otherwise.

## Full list (44 distinct labels)

| Deck Type | Count | % of total |
|---|---|---|
| Chaos Turbo | 14,251 | 34.6% |
| Warrior | 9,397 | 22.8% |
| Chaos Control | 4,213 | 10.2% |
| Panda Burn | 1,623 | 3.9% |
| Goat Control | 1,522 | 3.7% |
| Chaos Warrior | 1,481 | 3.6% |
| Chaos Return | 906 | 2.2% |
| Earth Aggro | 904 | 2.2% |
| Stein OTK | 885 | 2.1% |
| Chaos Relinquished | 846 | 2.1% |
| Reasoning Gate Turbo | 778 | 1.9% |
| Zombie | 445 | 1.1% |
| Monarch | 434 | 1.1% |
| Rescue Cat OTK | 406 | 1.0% |
| Other | 401 | 1.0% |
| Chaos Recruiter | 373 | 0.9% |
| Gumo Sumo | 365 | 0.9% |
| Unknown | 319 | 0.8% |
| Gearfried Warriors | 266 | 0.6% |
| Bazoo Return | 244 | 0.6% |
| Drain Burn | 211 | 0.5% |
| Rescue Cat Burn | 201 | 0.5% |
| Strike Ninja Return | 186 | 0.5% |
| Aggro Lockdown | 102 | 0.2% |
| Ben Kai OTK | 100 | 0.2% |
| Reasoning Gate Machine | 96 | 0.2% |
| Last Turn | 69 | 0.2% |
| Empty Jar | 56 | 0.1% |
| Gravekeeper | 43 | 0.1% |
| Chaos Fairy | 35 | 0.1% |
| Thunder Clap | 20 | <0.1% |
| Pacman | 16 | <0.1% |
| Library FTK | 14 | <0.1% |
| Rescue Cat Earth Aggro | 12 | <0.1% |
| Gumo Warrior | 3 | <0.1% |
| Speed Burn | 3 | <0.1% |
| Rescue Cat | 3 | <0.1% |
| Relinquished Chaos | 2 | <0.1% |
| Exodia | 2 | <0.1% |
| Burn | 1 | <0.1% |
| Unclassified | 1 | <0.1% |
| Machine OTK | 1 | <0.1% |
| Chaos Aggro | 1 | <0.1% |
| Cyber-Stein OTK | 1 | <0.1% |

## Groups that look like likely near-duplicates/fragments (my read only — not changed, just flagged for your call)

- **Rescue Cat family**: `Rescue Cat` (3), `Rescue Cat OTK` (406), `Rescue Cat Burn` (201), `Rescue Cat Earth Aggro` (12) — four separate buckets for what may be one archetype with sub-variants, or genuinely distinct builds worth keeping separate. Worth deciding whether the 3+12 tiny ones should fold into the two bigger ones.
- **Chaos Relinquished / Relinquished Chaos**: 846 vs 2 — almost certainly the same archetype, likely just a word-order inconsistency from two different classification paths (YDK-based vs keyword-based, or a manual override typed in the other order).
- **Stein OTK / Cyber-Stein OTK**: 885 vs 1 — probably the same deck, "Cyber-Stein OTK" likely a one-off manual typo/variant naming.
- **Burn family**: `Panda Burn` (1,623), `Drain Burn` (211), `Rescue Cat Burn` (201), `Speed Burn` (3), `Burn` (1, bare/generic) — the bare "Burn" entry especially looks like a fallback/placeholder that should probably resolve to one of the named variants instead.
- **Machine OTK (1)**: singleton — possibly a typo/variant of `Reasoning Gate Machine` (96) or `Stein OTK`/another machine-based OTK, or genuinely its own thing with only one recorded match.
- **Chaos Aggro (1)**: singleton — could be a mislabel of `Chaos Turbo`, `Chaos Control`, `Chaos Warrior`, or `Chaos Relinquished`, or a real distinct build that's just rare.
- **Other / Unknown / Unclassified**: 401 / 319 / 1 — three different "couldn't classify" buckets. Worth deciding if these should be one unified fallback label instead of three.
- **Gumo Warrior (3) / Gumo Sumo (365)**: possibly unrelated archetypes that happen to share "Gumo" — flagging only because of the naming overlap, not because I think they're the same deck.

Let me know which of these you want merged, renamed, or left alone, and I'll make the change(s) — including whether existing replays should be reclassified/relabeled retroactively or just the classifier's naming going forward.
