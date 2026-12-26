// The registration/decklist-submission conversation — plain back-and-forth
// DMs, not slash commands, because that's how Discord DMs work (guild slash
// commands can't run inside a DM with this bot). The only entry point is the
// /register guild-channel command (user request 2026-12-26: "/submit /
// register should be the same function... make them /register" -- there used
// to be a separate /submit command for players who were already registered
// and just wanted to resubmit a decklist; register.js now handles both cases
// itself and always calls startSession() here with mode 'register' or
// 'submit' depending on which one applies). It opens with the player in DMs
// and hands off to handleDirectMessage() here for every message after that,
// until the flow finishes or they go quiet long enough to time out.
'use strict';

const kdt = require('./kdtApi');
const deckLegality = require('./deckLegality');
const { renderDecklistImage } = require('./decklistImage');
const { AttachmentBuilder } = require('discord.js');

const SESSION_TTL_MS = 15 * 60 * 1000; // 15 min of silence ends the flow.
const sessions = new Map(); // discordUserId -> session object

// Exact wording specified by the user (2026-12-26: "this should be the
// message on register you get in your dms") -- every place that asks a
// player for a decklist (first-time registration, a resubmit via /register,
// and the "didn't understand that" retry) uses this SAME text, so it only
// needs to change in one place. commands/register.js imports this directly
// for its own "you're already registered, send an updated decklist" DM.
function decklistPrompt(eventName, format) {
  return (
    `To submit a new deck for **${eventName}** (\`${format}\`), please either:\n` +
    'copy and paste a YDKe code\n' +
    'upload a YDK file\n' +
    'send a https://www.duelingbook.com/deck?id=... link\n\n' +
    'KDT.exe will screenshot your submission and confirm legality.'
  );
}

function scheduleTimeout(userId) {
  const session = sessions.get(userId);
  if (!session) return;
  if (session.timeout) clearTimeout(session.timeout);
  session.timeout = setTimeout(() => {
    const s = sessions.get(userId);
    if (s) {
      sessions.delete(userId);
      s.dmChannel.send("This registration session timed out from inactivity — run the command again whenever you're ready.").catch(() => {});
    }
  }, SESSION_TTL_MS);
  if (session.timeout.unref) session.timeout.unref();
}

/** Called by /register (src/commands/register.js) after it's already opened
 * the DM channel and sent the first prompt. */
function startSession(discordUserId, dmChannel, session) {
  sessions.set(discordUserId, { ...session, dmChannel });
  scheduleTimeout(discordUserId);
}

function hasActiveSession(discordUserId) {
  return sessions.has(discordUserId);
}

async function handleDirectMessage(message, client) {
  const userId = message.author.id;
  const session = sessions.get(userId);
  if (!session) return; // not something we're waiting on — ignore silently
  scheduleTimeout(userId);

  let text = message.content.trim();

  // A decklist is often sent as an actual uploaded .ydk/.txt file rather than
  // pasted as message text -- user request 2026-12-26: "i sent a ydk file
  // and it couldn't accept that, it should be able to." Discord puts an
  // uploaded file's content in message.attachments, not message.content, so
  // without this the bot saw an empty message at the decklist step and told
  // the player to "send the decklist as text" even though they'd just sent
  // exactly that, as a file. Only matters at the decklist step -- the
  // username/confirm steps are always short plain replies, never a file.
  // Prefers the attachment over any typed caption when both are present,
  // since a caption alongside a real decklist file isn't itself a decklist.
  if (session.step === 'await_decklist' && message.attachments.size > 0) {
    const attachment = message.attachments.first();
    try {
      const res = await fetch(attachment.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      text = (await res.text()).trim();
    } catch (e) {
      await message.channel.send(`Couldn't download that file: ${e.message}. Try pasting the decklist as text instead.`);
      return;
    }
  }

  try {
    if (session.step === 'await_username') {
      await stepAwaitUsername(message, session, text);
    } else if (session.step === 'await_confirm_existing') {
      await stepConfirmExisting(message, session, text);
    } else if (session.step === 'await_decklist') {
      await stepAwaitDecklist(message, session, text, client);
    }
  } catch (e) {
    console.error('[dmFlow] step failed:', e);
    await message.channel.send(`Something went wrong: ${e.message}. Try sending that again.`).catch(() => {});
  }
}

async function stepAwaitUsername(message, session, text) {
  if (!text) {
    await message.channel.send('Send your DuelingBook username (just the username, not a profile link).');
    return;
  }
  session.dbUsername = text;

  let players = [];
  try { players = await kdt.listPlayers(); } catch (e) { players = []; }
  const lower = text.toLowerCase();
  const match = players.find(p =>
    (p.name || '').toLowerCase() === lower ||
    (Array.isArray(p.aliases) && p.aliases.some(a => (a || '').toLowerCase() === lower))
  );

  if (match) {
    session.matchedPlayerName = match.name;
    session.step = 'await_confirm_existing';
    sessions.set(message.author.id, session);
    await message.channel.send(`Found an existing KDT profile: **${match.name}**. Is this you? (yes/no)`);
  } else {
    session.matchedPlayerName = null;
    // No existing KDT profile at all for this DuelingBook username — per
    // explicit instruction ("if someone /registers that doesnt have a kdt
    // profile the bot will create one with their discordusername and their
    // dbusernamer as an alias"), create one now instead of leaving this
    // player's live-event participant record with nothing backing it in
    // KDT's permanent player registry. Also checks the DISCORD username
    // (not just the dbUsername already checked above) against the same
    // players list first, so this never creates a duplicate batch for
    // someone who already has a profile under their Discord name.
    const discordUsername = message.author.username;
    const discordLower = discordUsername.toLowerCase();
    const discordMatch = players.find(p =>
      (p.name || '').toLowerCase() === discordLower ||
      (Array.isArray(p.aliases) && p.aliases.some(a => (a || '').toLowerCase() === discordLower))
    );
    if (discordMatch) {
      session.kdtPlayerName = discordMatch.name;
    } else {
      try {
        const created = await kdt.createBatch({ name: discordUsername, player: discordUsername, aliases: [session.dbUsername] });
        session.kdtPlayerName = created.name || discordUsername;
      } catch (e) {
        console.error('[dmFlow] auto-create profile for new registrant failed (continuing without one):', e.message);
      }
    }
    await advanceToDecklist(message, session);
  }
}

async function stepConfirmExisting(message, session, text) {
  const yes = /^(y|yes|yeah|yep|correct)\b/i.test(text);
  const no = /^(n|no|nope)\b/i.test(text);
  if (!yes && !no) {
    await message.channel.send('Just reply "yes" or "no" — is that your KDT profile?');
    return;
  }
  session.kdtPlayerName = yes ? session.matchedPlayerName : null;
  await advanceToDecklist(message, session);
}

async function advanceToDecklist(message, session) {
  session.step = 'await_decklist';
  sessions.set(message.author.id, session);
  await message.channel.send(decklistPrompt(session.event.name, session.event.format));
}

async function stepAwaitDecklist(message, session, text, client) {
  if (!text) {
    await message.channel.send(decklistPrompt(session.event.name, session.event.format));
    return;
  }

  let result;
  try {
    result = await deckLegality.checkSubmittedDecklist(text, session.event.format, kdt.base);
  } catch (e) {
    await message.channel.send(`Couldn't read that decklist: ${e.message}. Try again.`);
    return;
  }

  if (!result.legal && !result.passcodes) {
    // Totally unrecognized input / unparseable — result.errors already says why.
    await message.channel.send(result.errors.join('\n'));
    return;
  }

  if (!result.legal) {
    await message.channel.send(
      `That decklist isn't legal for **${session.event.format}**:\n` +
      result.errors.map(e => `• ${e}`).join('\n') +
      '\n\nFix it and send the decklist again.'
    );
    return;
  }

  // Legal — render the decklist image (best-effort: a rendering failure
  // shouldn't block registration, which is the part that actually matters).
  let files = [];
  try {
    const buf = await renderDecklistImage(result.passcodes, result.cards, {
      playerName: session.kdtPlayerName || session.dbUsername,
      formatLabel: deckLegality.FORMATS[session.event.format].label,
      eventName: session.event.name,
    });
    files = [new AttachmentBuilder(buf, { name: 'decklist.png' })];
  } catch (e) {
    console.error('[dmFlow] decklist image render failed (continuing without it):', e);
  }

  const participantPayload = {
    discordId: message.author.id,
    dbUsername: session.dbUsername,
    kdtPlayerName: session.kdtPlayerName || session.dbUsername,
    formatConfirmed: true,
    decklistSource: result.source,
    decklistPasscodes: result.passcodes,
    decklistLegal: true,
  };

  try {
    if (session.mode === 'register') {
      await kdt.addParticipant(session.eventId, participantPayload);
    } else {
      await kdt.updateParticipant(session.eventId, message.author.id, participantPayload);
    }
  } catch (e) {
    await message.channel.send({
      content: `Your decklist is legal, but saving your registration to KDT failed: ${e.message}. Try sending the decklist again, or let an admin know.`,
      files,
    });
    return;
  }

  sessions.delete(message.author.id);
  await message.channel.send({
    content: session.mode === 'register'
      ? `You're registered for **${session.event.name}**! Your decklist is legal for ${deckLegality.FORMATS[session.event.format].label}. Watch the event's channels for pairings once it starts.`
      : `Decklist updated for **${session.event.name}** — still legal for ${deckLegality.FORMATS[session.event.format].label}.`,
    files,
  });

  // Announce brand-new registrations in the event's mainchat channel (user
  // request 2026-12-26) -- not for a decklist resubmission via a second
  // /register, since that's not a new registration.
  if (session.mode === 'register' && session.event.mainChatChannelId && client) {
    try {
      const mainChat = await client.channels.fetch(session.event.mainChatChannelId);
      await mainChat.send(`<@${message.author.id}> is now registered for **${session.event.name}**!`);
    } catch (e) {
      console.error('[dmFlow] mainchat registration announcement failed (continuing):', e);
    }
  }
}

module.exports = { handleDirectMessage, startSession, hasActiveSession, decklistPrompt };
