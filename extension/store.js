// Data layer — replaces server.py. Everything lives in chrome.storage.local
// under one key, same shape as the old ~/.timetracker/data.json:
//   { projects: [], entries: [], notes: {}, breakHours }

const STORE_KEY    = 'timetracker';
const STORE_TZ     = 'Europe/Brussels';
const LEGACY_URL   = 'http://localhost:7734/api/data';
const EMPTY_DATA   = () => ({ projects: [], entries: [], notes: {} });

async function loadData() {
  const got = await chrome.storage.local.get(STORE_KEY);
  if (got[STORE_KEY]) return got[STORE_KEY];

  // First run: pull history from the old local server if it's still up.
  try {
    const res = await fetch(LEGACY_URL);
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.entries)) {
        await saveData(data);
        return data;
      }
    }
  } catch { /* server not running — start empty */ }
  return EMPTY_DATA();
}

async function saveData(data) {
  await chrome.storage.local.set({ [STORE_KEY]: data });
}

function brusselsDateHour(iso) {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: STORE_TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d);
  const hour = parseInt(new Intl.DateTimeFormat('en-GB', {
    timeZone: STORE_TZ, hour: 'numeric', hour12: false
  }).format(d), 10);
  return [date, hour];
}

// UTC ISO timestamp for <date> <hour>:00 Brussels time.
function brusselsSlotToIso(date, hour) {
  const [y, m, d] = date.split('-').map(Number);
  // Start from the same wall-clock time in UTC, then correct by Brussels' offset.
  const guess = Date.UTC(y, m - 1, d, hour);
  const [, h] = brusselsDateHour(new Date(guess).toISOString());
  const offsetH = ((h - hour) + 24) % 24;          // 1 (winter) or 2 (summer)
  return new Date(guess - offsetH * 3600000).toISOString().replace('.000Z', 'Z');
}

// Notes annotate already-logged history (port of POST /api/note).
async function saveNote(date, hour, text) {
  const data  = await loadData();
  const notes = data.notes || (data.notes = {});
  const key   = `${date}_${hour}`;
  text = (text || '').trim();
  if (text) notes[key] = text; else delete notes[key];
  await saveData(data);
}

// Set/correct the project for one hour slot (port of POST /api/entry).
async function assignSlotData(date, hour, project) {
  const data = await loadData();
  data.entries = (data.entries || []).filter(e => {
    const [d, h] = brusselsDateHour(e.timestamp);
    return !(d === date && h === Number(hour));
  });
  project = (project || '').trim();
  if (project) {
    data.entries.push({ timestamp: brusselsSlotToIso(date, Number(hour)), project });
    const match = (data.projects || []).find(p => p.name === project);
    if (match) match.lastUsed = Date.now();
  }
  await saveData(data);
}

// ── Settings (edited from the toolbar popup) ─────────────────────────────
// days:  0 = Sunday … 6 = Saturday (Brussels calendar)
// hours: the hour slots to be prompted for, e.g. 10 = the 10:03 tab
// askType: show the Sell / Build / Other step

const SETTINGS_KEY     = 'settings';
const DEFAULT_SETTINGS = { days: [1, 2, 3, 4, 5], hours: [10, 11, 12, 13, 14, 15, 16, 17], askType: true };

async function loadSettings() {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(got[SETTINGS_KEY] || {}) };
}

async function saveSettings(settings) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

function brusselsNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: STORE_TZ, weekday: 'short', hour: 'numeric', hour12: false
  }).formatToParts(new Date());
  const get = t => parts.find(p => p.type === t).value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, hour: parseInt(get('hour'), 10) % 24 };
}

// Is "now" a selected day and inside the selected hours window?
function isLoggingTime(settings) {
  const { day, hour } = brusselsNow();
  if (!settings.days.includes(day) || !settings.hours.length) return false;
  return hour >= Math.min(...settings.hours) && hour <= Math.max(...settings.hours);
}

// ── Diagnostics ───────────────────────────────────────────────────────────
// The last TRACE_MAX hourly check-in events (scheduled, fired, opened,
// skipped + why), shown under "Diagnostics" in the toolbar popup.

const TRACE_KEY = 'alarmTrace';
const TRACE_MAX = 20;
let traceQueue  = Promise.resolve();   // one write at a time

function addTrace(kind, detail = '') {
  traceQueue = traceQueue.then(async () => {
    const got  = await chrome.storage.local.get(TRACE_KEY);
    const list = [...(got[TRACE_KEY] || []), { t: Date.now(), kind, detail }];
    await chrome.storage.local.set({ [TRACE_KEY]: list.slice(-TRACE_MAX) });
  }).catch(e => console.error('Trace failed:', e));
  return traceQueue;
}

async function loadTrace() {
  const got = await chrome.storage.local.get(TRACE_KEY);
  return got[TRACE_KEY] || [];
}
