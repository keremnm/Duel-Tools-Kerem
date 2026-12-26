// Pairing engine shared by /eventstart (round 1), /roundstart (later Swiss
// rounds), and /continueTOPcut (Swiss -> Single Elimination cut). Pure
// functions, no Discord/network dependency, so it's fully unit-testable with
// plain Node assertions (see the bottom of this file / pairing.test.js).
'use strict';

// ── Attendance → round count (explicit spec) ────────────────────────────────
// 4-8=3, 9-16=4, 17-32=5, 33-64=6, 65-128=7, 129-256=8 rounds.
// <=128 players = Top 8 cut, 129+ = Top 16.
const ATTENDANCE_TABLE = [
  { max: 8, rounds: 3 },
  { max: 16, rounds: 4 },
  { max: 32, rounds: 5 },
  { max: 64, rounds: 6 },
  { max: 128, rounds: 7 },
  { max: 256, rounds: 8 },
];

function roundCountForAttendance(n) {
  for (const row of ATTENDANCE_TABLE) {
    if (n <= row.max) return row.rounds;
  }
  // Beyond the documented table — extrapolate one more round per doubling
  // rather than erroring outright on an unusually large event.
  let rounds = 8, cap = 256;
  while (n > cap) { cap *= 2; rounds += 1; }
  return rounds;
}

function topCutSize(n) {
  return n <= 128 ? 8 : 16;
}

// ── Fisher-Yates shuffle (used for /eventstart's "shuffle 3x" requirement —
// called 3 times in a row by the caller; shuffling 3x isn't mathematically
// different from shuffling once, but it's what was asked for and it's
// harmless, so the command just calls this 3 times). ───────────────────────
function shuffle(arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ── Standard tournament bracket seeding ─────────────────────────────────────
// Returns seed NUMBERS (1-based) in bracket-slot order, e.g. for 8:
// [1,8,4,5,2,7,3,6] meaning round-1 matches are (slot0 vs slot1), (slot2 vs
// slot3), ... = 1v8, 4v5, 2v7, 3v6 — the standard "1 plays the lowest seed"
// bracket, strongest seeds kept apart as long as possible. `size` must be a
// power of 2 (round up with byes for anything else — see buildSeBracket).
function seedOrder(size) {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const m = seeds.length * 2 + 1;
    const next = [];
    for (const s of seeds) next.push(s, m - s);
    seeds = next;
  }
  return seeds;
}

function nextPowerOfTwo(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

// ── Single Elimination bracket builder ──────────────────────────────────────
// `seededPlayers` is an array already sorted best-seed-first (e.g. final
// Swiss standings, rank 1 first). Byes (seed slots beyond the real player
// count, when the field isn't a power of 2) go to the TOP seeds first, same
// as paper tournaments. Returns round-1 matches as
// [{seed1, seed2, player1, player2}] where player2 is null for a bye.
function buildSeBracket(seededPlayers) {
  const n = seededPlayers.length;
  const bracketSize = nextPowerOfTwo(n);
  const order = seedOrder(bracketSize);
  const bySeed = (seed) => (seed <= n ? seededPlayers[seed - 1] : null);

  const matches = [];
  for (let i = 0; i < order.length; i += 2) {
    const s1 = order[i], s2 = order[i + 1];
    matches.push({
      seed1: s1, seed2: s2,
      player1: bySeed(s1), player2: bySeed(s2), // player2 null = bye for player1
    });
  }
  return matches;
}

// ── Round Robin schedule (circle method) ────────────────────────────────────
// Returns an array of rounds, each an array of [playerA, playerB] pairs
// (null stands in for a bye when the field is odd). Every player faces
// every other player exactly once across (n-1) or n rounds.
function buildRoundRobinSchedule(players) {
  const list = players.length % 2 === 0 ? [...players] : [...players, null];
  const n = list.length;
  const rounds = [];
  const fixed = list[0];
  let rotating = list.slice(1);

  for (let r = 0; r < n - 1; r++) {
    const roundPlayers = [fixed, ...rotating];
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      pairs.push([roundPlayers[i], roundPlayers[n - 1 - i]]);
    }
    rounds.push(pairs);
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, rotating.length - 1)];
  }
  return rounds;
}

// ── Swiss pairing ────────────────────────────────────────────────────────────
// `standings` is an array of {id, score, ...} sorted best-first (same shape
// server.js's computeLiveEventStandings produces, or a fresh round-1 random
// order where every score is 0). `priorOpponents` is a Map id -> Set(id) of
// everyone each player has already faced (byes excluded, same convention as
// computeLiveEventStandings). `priorByes` is a Set of ids who have already
// received a bye this event (so the same player doesn't get two byes before
// everyone else has had one).
//
// Algorithm: standard "pair within score group, float down on repeat"
// greedy Swiss pairing — not a full backtracking solver, but handles the
// common case (including forced floats when a score group has an odd
// remainder) correctly, which is what every round of a GOAT-format FNM-style
// event actually needs.
function swissPairings(standings, priorOpponents, priorByes) {
  const opponents = priorOpponents || new Map();
  const byes = priorByes || new Set();
  const hasPlayed = (a, b) => (opponents.get(a) || new Set()).has(b);

  let pool = standings.map(s => s.id);
  const matches = [];
  const scoreOf = new Map(standings.map(s => [s.id, s.score]));

  // Bye handling for an odd field. Matched to Mantis (the legacy Upper Deck
  // tournament software this is meant to follow, per user request
  // 2026-12-26): the bye goes to a RANDOM player in the LOWEST point
  // bracket (score group) who hasn't had one yet -- not deterministically
  // whoever has the single worst tiebreak rank in the whole field (that was
  // the old behavior here, and it's wrong: Mantis picks randomly among
  // everyone tied at the bottom, not just the literal last-ranked person).
  // Falls back to the whole field if literally everyone already has a bye
  // (shouldn't normally happen -- more byes than rounds played).
  let byePlayer = null;
  if (pool.length % 2 === 1) {
    let eligible = pool.filter(id => !byes.has(id));
    if (!eligible.length) eligible = [...pool];
    const lowestScore = Math.min(...eligible.map(id => scoreOf.get(id)));
    const lowestBracket = eligible.filter(id => scoreOf.get(id) === lowestScore);
    byePlayer = lowestBracket[Math.floor(Math.random() * lowestBracket.length)];
    pool = pool.filter(id => id !== byePlayer);
  }

  // Group by score, preserving standings order (which is already
  // score/tiebreak sorted) within each group.
  const groups = [];
  let current = [];
  let currentScore = null;
  for (const id of pool) {
    const sc = scoreOf.get(id);
    if (currentScore === null || sc === currentScore) {
      current.push(id);
      currentScore = sc;
    } else {
      groups.push(current);
      current = [id];
      currentScore = sc;
    }
  }
  if (current.length) groups.push(current);

  // Mantis pairs RANDOMLY within each score group (not by within-group
  // standings/tiebreak order -- that was the old behavior here, and it made
  // pairings deterministic: whoever had the best OWP/OOWP in a tied group
  // always landed against the same relative opponent every time), and
  // randomly picks who pairs down when a group has an odd remainder.
  // Shuffling each group (floats included) right before the same greedy
  // no-rematch pairing loop gets both at once: the loop still prefers an
  // unplayed opponent and only floats someone when every remaining option
  // in the group is a repeat, but WHICH players end up paired together, and
  // WHICH one floats on an odd group, is now random instead of always being
  // determined by standings order.
  let float = []; // players pushed down from a higher score group
  for (let gi = 0; gi < groups.length; gi++) {
    let group = shuffle([...float, ...groups[gi]]);
    float = [];

    while (group.length >= 2) {
      const a = group.shift();
      // Find the first opponent in this (now-shuffled) group 'a' hasn't
      // already played.
      let idx = group.findIndex(b => !hasPlayed(a, b));
      if (idx === -1) {
        // Everyone left in this group is a rematch — float 'a' down to the
        // next group rather than force a repeat pairing.
        float.push(a);
        continue;
      }
      const b = group.splice(idx, 1)[0];
      matches.push({ player1: a, player2: b });
    }
    // Anyone left unpaired in this group (should be at most 1, from the
    // group's own odd-count) floats down too.
    float.push(...group);
  }

  // Leftover floats after the last group (can happen if every remaining
  // pairing in the lowest group(s) was a rematch) — shuffle these too for
  // the same reason, then pair them off regardless of score as a last
  // resort rather than leaving someone unpaired; a genuine rematch here is
  // rare and strictly better than no match at all.
  float = shuffle(float);
  while (float.length >= 2) {
    const a = float.shift();
    let idx = float.findIndex(b => !hasPlayed(a, b));
    if (idx === -1) idx = 0; // forced rematch, last resort
    const b = float.splice(idx, 1)[0];
    matches.push({ player1: a, player2: b });
  }
  if (float.length === 1 && byePlayer === null) {
    // Odd count slipped through (shouldn't normally happen alongside the
    // upfront bye logic above, but guard it rather than dropping a player).
    byePlayer = float[0];
  }

  return { matches, bye: byePlayer };
}

// ── SE/DE bracket round advancement ─────────────────────────────────────────
// `prevMatches` is the PREVIOUS round's completed matches, each
// {bracketSlot, player1, player2, winner} (player2 null = that round's bye,
// winner is then expected to equal player1 — a bye auto-advances). Returns
// the next round's matches in the same {bracketSlot, player1, player2}
// shape, pairing adjacent slots (0&1 -> slot 0, 2&3 -> slot 1, ...) exactly
// as a standard bracket advances. When only one match remains afterward,
// that's the final — callers should check `nextMatches.length === 1`.
function advanceSeBracket(prevMatches) {
  const bySlot = {};
  prevMatches.forEach(m => { bySlot[m.bracketSlot] = m; });
  const slots = Object.keys(bySlot).map(Number).sort((a, b) => a - b);
  const winners = slots.map((slot) => {
    const m = bySlot[slot];
    return m.player2 === null || m.player2 === undefined ? m.player1 : m.winner;
  });

  const next = [];
  for (let i = 0; i < winners.length; i += 2) {
    next.push({
      bracketSlot: i / 2,
      player1: winners[i],
      player2: i + 1 < winners.length ? winners[i + 1] : null,
    });
  }
  return next;
}

module.exports = {
  ATTENDANCE_TABLE,
  roundCountForAttendance,
  topCutSize,
  shuffle,
  seedOrder,
  nextPowerOfTwo,
  buildSeBracket,
  buildRoundRobinSchedule,
  swissPairings,
  advanceSeBracket,
};
