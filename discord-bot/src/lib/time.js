// Shared time/date helpers for commands that need a start date/time and a
// round-length duration without making anyone type them (Discord has no
// native calendar/date-picker component anywhere in its API — confirmed
// directly against their current component docs — so "no typing" means
// "dropdowns listing real choices," not a calendar widget). Everything here
// is anchored to US Eastern (America/New_York, DST-aware) per explicit
// request — a start time with no zone info is always Eastern.
'use strict';

const { DateTime } = require('luxon');

const EASTERN_DATETIME_FORMATS = [
  'yyyy-MM-dd HH:mm',
  'yyyy-MM-dd h:mm a',
  'M/d/yyyy HH:mm',
  'M/d/yyyy h:mm a',
];
const EASTERN_DATE_ONLY_FORMATS = ['yyyy-MM-dd', 'M/d/yyyy', 'MM/dd/yyyy'];

/** "2027-01-05 18:00" -> 6:00 PM US Eastern on that date (DST-correct). An
 * explicit trailing zone/offset ("Z", "+05:00", "UTC"/"GMT") is respected
 * as-is instead of being reinterpreted as Eastern. Returns a JS Date or
 * null. Kept around for any free-text fallback entry point; the dropdown
 * flow below builds dates from known-good pieces instead. */
function parseStartInput(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;

  if (/(Z|[+-]\d{2}:?\d{2}|UTC|GMT)\s*$/i.test(trimmed)) {
    const native = new Date(trimmed);
    return Number.isNaN(native.getTime()) ? null : native;
  }

  const stripped = trimmed.replace(/\s*(EST|EDT|ET)\s*$/i, '').trim();
  for (const fmt of EASTERN_DATETIME_FORMATS) {
    const dt = DateTime.fromFormat(stripped, fmt, { zone: 'America/New_York' });
    if (dt.isValid) return dt.toJSDate();
  }
  const native = new Date(stripped);
  return Number.isNaN(native.getTime()) ? null : native;
}

/** Parses a DATE-ONLY free-text entry (the "Different date…" escape hatch)
 * into a "yyyy-MM-dd" string, or null if unparseable. */
function parseEasternDateOnly(raw) {
  const trimmed = (raw || '').trim();
  for (const fmt of EASTERN_DATE_ONLY_FORMATS) {
    const dt = DateTime.fromFormat(trimmed, fmt, { zone: 'America/New_York' });
    if (dt.isValid) return dt.toFormat('yyyy-MM-dd');
  }
  return null;
}

/** "yyyy-MM-dd" -> "Sat, Dec 27, 2026" for display. */
function formatEasternDateLabel(isoDate) {
  const dt = DateTime.fromFormat(isoDate, 'yyyy-MM-dd', { zone: 'America/New_York' });
  return dt.isValid ? dt.toFormat('ccc, LLL d, yyyy') : isoDate;
}

/** The next `n` real calendar days (Eastern "today" first), for the Date
 * dropdown — {value: "yyyy-MM-dd", label} pairs, newest/soonest first. */
function upcomingEasternDates(n) {
  const today = DateTime.now().setZone('America/New_York').startOf('day');
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = today.plus({ days: i });
    const prefix = i === 0 ? 'Today — ' : i === 1 ? 'Tomorrow — ' : '';
    out.push({ value: d.toFormat('yyyy-MM-dd'), label: prefix + d.toFormat('ccc, LLL d, yyyy') });
  }
  return out;
}

/** hour 0-23, minute 0-59 -> "6:30 PM". */
function formatTimeLabel(hour, minute) {
  const period = hour < 12 ? 'AM' : 'PM';
  let hh = hour % 12;
  if (hh === 0) hh = 12;
  return `${hh}:${String(minute).padStart(2, '0')} ${period}`;
}

/** "yyyy-MM-dd" + hour/minute (US Eastern, DST-correct) -> JS Date, or null. */
function combineEasternDateTime(isoDate, hour, minute) {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const dt = DateTime.fromFormat(`${isoDate} ${hh}:${mm}`, 'yyyy-MM-dd HH:mm', { zone: 'America/New_York' });
  return dt.isValid ? dt.toJSDate() : null;
}

// Round-length presets, covering a quick 15-minute round all the way up to
// a 7-day round for genuinely multi-day events — one dropdown, no unit
// picker needed. Value is always raw minutes (what server.js stores).
const ROUND_LENGTH_OPTIONS = [
  { minutes: 15, label: '15 minutes' },
  { minutes: 20, label: '20 minutes' },
  { minutes: 25, label: '25 minutes' },
  { minutes: 30, label: '30 minutes' },
  { minutes: 40, label: '40 minutes' },
  { minutes: 45, label: '45 minutes' },
  { minutes: 50, label: '50 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 90, label: '1.5 hours' },
  { minutes: 120, label: '2 hours' },
  { minutes: 180, label: '3 hours' },
  { minutes: 240, label: '4 hours' },
  { minutes: 360, label: '6 hours' },
  { minutes: 480, label: '8 hours' },
  { minutes: 720, label: '12 hours' },
  { minutes: 1440, label: '24 hours (1 day)' },
  { minutes: 2880, label: '48 hours (2 days)' },
  { minutes: 4320, label: '72 hours (3 days)' },
  { minutes: 5760, label: '96 hours (4 days)' },
  { minutes: 10080, label: '7 days' },
].map(o => ({ label: o.label, value: String(o.minutes) }));

module.exports = {
  parseStartInput,
  parseEasternDateOnly,
  formatEasternDateLabel,
  upcomingEasternDates,
  formatTimeLabel,
  combineEasternDateTime,
  ROUND_LENGTH_OPTIONS,
};
