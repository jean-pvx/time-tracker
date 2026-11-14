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
