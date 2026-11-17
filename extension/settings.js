'use strict';

// Toolbar popup. Settings are stored as { days, hours, askType } (see store.js);
// the From/To pickers map to hours = [from … to-1], one check-in per hour at :03.

const FIRST_HOUR = 0;
const LAST_HOUR  = 24;

let settings;

const daysEl   = document.getElementById('days');
const fromEl   = document.getElementById('from');
const toEl     = document.getElementById('to');
const hintEl   = document.getElementById('hint');
const askEl    = document.getElementById('askType');

const fmt = h => `${String(h).padStart(2, '0')}:00`;

function fillSelect(el, min, max) {
  el.innerHTML = '';
  for (let h = min; h <= max; h++) {
    const o = document.createElement('option');
    o.value = h;
    o.textContent = fmt(h);
    el.appendChild(o);
  }
}

function range() {
  const hours = settings.hours.length ? settings.hours : DEFAULT_SETTINGS.hours;
  return { from: Math.min(...hours), to: Math.max(...hours) + 1 };
}

function render() {
  daysEl.querySelectorAll('.day').forEach(btn => {
    const on = settings.days.includes(Number(btn.dataset.day));
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });

  const { from, to } = range();
  fillSelect(fromEl, FIRST_HOUR, LAST_HOUR - 1);
  fillSelect(toEl, from + 1, LAST_HOUR);
  fromEl.value = from;
  toEl.value   = to;

  const n = to - from;
  hintEl.textContent = settings.days.length
    ? `A check-in at :03, ${n} time${n === 1 ? '' : 's'} a day.`
    : 'Pick at least one day to get check-ins.';

  askEl.checked = settings.askType;
}

async function save() {
  await saveSettings(settings);
}

function setRange(from, to) {
  if (to <= from) to = from + 1;
  settings.hours = Array.from({ length: to - from }, (_, i) => from + i);
  render();
  save();
}

daysEl.addEventListener('click', e => {
  const btn = e.target.closest('.day');
  if (!btn) return;
  const day = Number(btn.dataset.day);
  settings.days = settings.days.includes(day)
    ? settings.days.filter(d => d !== day)
    : [...settings.days, day].sort((a, b) => a - b);
  render();
  save();
});

fromEl.addEventListener('change', () => setRange(Number(fromEl.value), Number(toEl.value)));
toEl.addEventListener('change',   () => setRange(Number(fromEl.value), Number(toEl.value)));

askEl.addEventListener('change', () => {
  settings.askType = askEl.checked;
  save();
});

document.getElementById('btn-log').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'open-tracker' });
  window.close();
});

document.getElementById('btn-logbook').addEventListener('click', async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL('logbook.html') });
  window.close();
});

(async () => {
  settings = await loadSettings();
  render();
})();

// ── Diagnostics ───────────────────────────────────────────────────────────
// What the hourly check-in did lately (newest first), so it can be reported.

const diagEl  = document.getElementById('diag');
const nextEl  = document.getElementById('diag-next');
const listEl  = document.getElementById('diag-list');
const noteEl  = document.getElementById('diag-note');
const stamp   = new Intl.DateTimeFormat('en-GB', {
  timeZone: STORE_TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const when    = ms => stamp.format(new Date(ms));

let diagLines = [];

async function renderDiagnostics() {
  const [trace, alarm] = await Promise.all([loadTrace(), chrome.alarms.get('hourly-prompt')]);
  const next = alarm
    ? `Next alarm: ${when(alarm.scheduledTime)}`
    : 'No alarm set. Reload the extension in brave://extensions.';
  const events = trace.slice().reverse().map(e => `${when(e.t)}  ${e.kind}${e.detail ? ' · ' + e.detail : ''}`);

  nextEl.textContent = next;
  listEl.innerHTML = '';
  (events.length ? events : ['Nothing yet.']).forEach(line => {
    const li = document.createElement('li');
    li.textContent = line;
    listEl.appendChild(li);
  });

  const { from, to } = range();
  diagLines = [
    `Logbook ${chrome.runtime.getManifest().version} · Mac time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `Days ${settings.days.join(',')} (0 = Sun) · hours ${fmt(from)}–${fmt(to)}`,
    next,
    ...events,
  ];
}

function showNote(text) {
  noteEl.textContent = text;
  noteEl.hidden = false;
}

diagEl.addEventListener('toggle', () => { if (diagEl.open) renderDiagnostics(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[TRACE_KEY] && diagEl.open) renderDiagnostics();
});

document.getElementById('btn-test').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'test-alarm' });
  showNote(res && res.when
    ? `It will pop up at ${when(res.when)}. Switch to another app now: Brave should come to the front.`
    : 'Could not set the test alarm.');
  renderDiagnostics();
});

document.getElementById('btn-copy').addEventListener('click', async () => {
  await renderDiagnostics();
  await navigator.clipboard.writeText(diagLines.join('\n'));
  showNote('Copied. Paste it in a message.');
});
