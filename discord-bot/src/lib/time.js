// Shared "start date/time" parsing for commands that take a free-text
// start time (currently just /create). Per explicit request, a time typed
// with no timezone is assumed to be US Eastern (EST/EDT, DST-aware) rather
// than UTC or the server's own clock — luxon handles the EST/EDT switch for
// us as long as we anchor to the IANA zone "America/New_York" rather than a
// fixed offset.
'use strict';

const { DateTime } = require('luxon');

// Accepted explicit formats, tried in order, all anchored to America/New_York
// (DST-correct) when the admin didn't specify a zone of their own.
const EASTERN_FORMATS = [
  'yyyy-MM-dd HH:mm',
  'yyyy-MM-dd h:mm a',
  'yyyy-MM-dd',
  'M/d/yyyy HH:mm',
  'M/d/yyyy h:mm a',
  'M/d/yyyy',
];

/**
 * Parses a free-text start-date/time string.
 * - "2027-01-05 18:00" -> treated as 6:00 PM US Eastern on that date.
 * - A trailing "EST"/"EDT"/"ET" is informational only (stripped) since
 *   America/New_York already resolves the correct one for the given date.
 * - Anything carrying its own explicit offset/zone (ISO with "Z" or
 *   "+HH:mm", "UTC", etc.) is handed to the native Date parser as-is and
 *   respected rather than reinterpreted as Eastern.
 * Returns a JS Date, or null if nothing could make sense of the input.
 */
function parseStartInput(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  const looksLikeExplicitZone = /(Z|[+-]\d{2}:?\d{2}|UTC|GMT)\s*$/i.test(trimmed);
  if (looksLikeExplicitZone) {
    const native = new Date(trimmed);
    return Number.isNaN(native.getTime()) ? null : native;
  }

  const stripped = trimmed.replace(/\s*(EST|EDT|ET)\s*$/i, '').trim();

  for (const fmt of EASTERN_FORMATS) {
    const dt = DateTime.fromFormat(stripped, fmt, { zone: 'America/New_York' });
    if (dt.isValid) return dt.toJSDate();
  }

  // Last resort: native parsing, but still anchored to Eastern if the
  // result came back with no explicit zone info of its own.
  const dt = DateTime.fromJSDate(new Date(stripped));
  if (dt.isValid) {
    const eastern = DateTime.fromFormat(stripped, 'yyyy-MM-dd\'T\'HH:mm', { zone: 'America/New_York' });
    return eastern.isValid ? eastern.toJSDate() : dt.toJSDate();
  }
  return null;
}

module.exports = { parseStartInput };
