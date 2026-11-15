// Hourly check-in: when to ring and whether to open the tracker.
// Pure functions only (no chrome.* calls), so they can be unit-tested in Node:
//   node --test extension/test/
// Loaded by background.js (importScripts) and settings.html.

const SLOT_MINUTE = 3;            // check-ins ring at :03
const SLOT_TZ     = 'Europe/Brussels';
const HOUR_MS     = 3600000;
const STARTUP_GRACE_MS = 2 * 60000;

// The next :03 strictly after `ms`. Brussels is always a whole number of hours
// away from UTC (+1 winter, +2 summer), so :03 UTC is :03 in Brussels too,
// whatever time zone the Mac is set to.
function nextSlotAfter(ms) {
  const slot = Math.floor(ms / HOUR_MS) * HOUR_MS + SLOT_MINUTE * 60000;
  return slot > ms ? slot : slot + HOUR_MS;
}

// Brussels calendar date ('YYYY-MM-DD'), weekday (0 = Sunday) and hour (0–23).
function brusselsDayHour(ms) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SLOT_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: 'numeric', hour12: false,
  }).formatToParts(new Date(ms));
  const get = t => parts.find(p => p.type === t).value;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    day:  ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday')),
    hour: parseInt(get('hour'), 10) % 24,
  };
}

// 'HH:MM' in Brussels time.
function brusselsTime(ms) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: SLOT_TZ, hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(ms));
}

// Given the alarm that exists now (or null), return the time to (re)arm it
// for, or null to leave it alone.
// - none yet                     → next :03
// - old repeating alarm (v1.0)   → replace with the one-shot kind
// - set later than the next :03  → pull it back, so no hour is skipped
// - due now or already past due  → keep: it is about to fire, and onAlarm
//                                  decides and re-arms
function planAlarm(existing, nowMs) {
  const next = nextSlotAfter(nowMs);
  if (!existing) return next;
  if (existing.periodInMinutes) return next;
  if (existing.scheduledTime > next) return next;
  return null;
}

// The alarm due at `dueMs` fired at `nowMs`: open the tracker or not?
// - due more than 2 min before this browser session began → skip (missed
//   while Brave was closed, or before the extension was reloaded; Brave fires
//   those all at once on startup). The 2 min grace: sometimes the alarm itself
//   is what starts the background, a moment after it was due.
// - fired in a later hour than it was due (Mac asleep, Brave busy) → skip
// - fired late but still in the same hour → open
// - then the day and hour must be selected in the settings
// Returns { open, reason }.
function decideAlarm({ dueMs, nowMs, sessionStartMs, settings }) {
  const due = brusselsDayHour(dueMs);
  const now = brusselsDayHour(nowMs);
  const dueLabel = brusselsTime(dueMs);

  if (sessionStartMs && dueMs < sessionStartMs - STARTUP_GRACE_MS) {
    return { open: false, reason: `the ${dueLabel} check-in was missed while Brave was closed` };
  }
  if (due.date !== now.date || due.hour !== now.hour) {
    return { open: false, reason: `the ${dueLabel} check-in came in after its hour was over` };
  }
  if (!settings.days.includes(due.day)) {
    return { open: false, reason: 'not an active day' };
  }
  if (!settings.hours.includes(due.hour)) {
    return { open: false, reason: 'outside your hours' };
  }
  const lateMin = Math.floor((nowMs - dueMs) / 60000);
  return { open: true, reason: lateMin >= 2 ? `${lateMin} min late, same hour` : 'on time' };
}

if (typeof module !== 'undefined') {
  module.exports = { SLOT_MINUTE, nextSlotAfter, brusselsDayHour, brusselsTime, planAlarm, decideAlarm };
}
