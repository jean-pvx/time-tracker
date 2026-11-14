const TZ           = 'Europe/Brussels';
let SLOTS = DEFAULT_SETTINGS.hours.slice(); // hours shown in Day view — from the toolbar settings
const MONTHS_SHORT  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTHS_FULL   = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const NONWORK_COLOR  = '#C7C3A5';
const INTERNAL_COLOR = '#A7AEB4';
const PROJECT_COLORS = ['#BF7C2A','#C09C6F','#5F503E','#9C9C9C','#E1E4E1'];

const FIXED_LAST   = ['Internal', 'Non-work'];
const PROJECT_ROWS = 5; // fixed row budget so the table never resizes — across weeks, months, or tabs

let currentView = 'week';
const VIEWS = {
  day:   { offset: 0 },
  week:  { offset: 0 },
  month: { offset: 0 },
  year:  { offset: 0 },
};

let processed = [];
let projects  = [];
let notes     = {};

// ── Date helpers ────────────────────────────────────────────────────────

function brusselsDateStr(isoStr) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(isoStr));
}

function brusselsHour(isoStr) {
  return parseInt(new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour: 'numeric', hour12: false
  }).format(new Date(isoStr)), 10);
}

function todayBrussels() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function dateStr(d) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
}

// -- Day --
function dayDates(today, offset) {
  const [y, m, d] = today.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + offset);
  return [dateStr(date)];
}
function dayLabel(dates) {
  const [y, m, d] = dates[0].split('-').map(Number);
  return `${MONTHS_SHORT[m-1]} ${d}`;
}

// -- Week --
function mondayOfWeek(today) {
  const [y, m, d] = today.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const dow  = date.getDay();
  date.setDate(d + (dow === 0 ? -6 : 1 - dow));
  return date;
}
function weekDates(monday, offset) {
  const base = new Date(monday);
  base.setDate(base.getDate() + offset * 7);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(d.getDate() + i);
    return dateStr(d);
  });
}
function weekLabel(dates) {
  const [, fm, fd] = dates[0].split('-').map(Number);
  const [, lm, ld] = dates[6].split('-').map(Number);
  return fm === lm
    ? `${MONTHS_SHORT[fm-1]} ${fd}–${ld}`
    : `${MONTHS_SHORT[fm-1]} ${fd} – ${MONTHS_SHORT[lm-1]} ${ld}`;
}

// -- Month --
function firstOfMonth(today) {
  const [y, m] = today.split('-').map(Number);
  return new Date(y, m - 1, 1);
}
function monthDates(first, offset) {
  const year  = first.getFullYear();
  const month = first.getMonth() + offset;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: daysInMonth }, (_, i) => dateStr(new Date(year, month, i + 1)));
}
function monthLabel(dates) {
  const [y, m] = dates[0].split('-').map(Number);
  return `${MONTHS_FULL[m-1]} ${y}`;
}
function dateDow(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}
// Monday-start weeks, clipped to the month. A leading stub before the
// month's first Monday merges into that first week, so this never yields
// more than 5 segments.
function weekSegments(dates) {
  const segments = [];
  let current = [];
  let firstMondaySeen = false;
  for (const ds of dates) {
    const isMonday = dateDow(ds) === 1;
    if (isMonday) {
      if (current.length && firstMondaySeen) { segments.push(current); current = []; }
      firstMondaySeen = true;
    }
    current.push(ds);
  }
  if (current.length) segments.push(current);
  return segments;
}

// -- Year --
function yearDates(today, offset) {
  const [y] = today.split('-').map(Number);
  const year = y + offset;
  const start = new Date(year, 0, 1);
  const days  = Math.round((new Date(year, 11, 31) - start) / 86400000) + 1;
  return Array.from({ length: days }, (_, i) => dateStr(new Date(year, 0, 1 + i)));
}
function yearLabel(dates) {
  return dates[0].split('-')[0];
}
function monthSegments(dates) {
  const segments = [];
  let current = [];
  let currentMonth = null;
  for (const ds of dates) {
    const m = ds.split('-')[1];
    if (currentMonth !== null && m !== currentMonth) { segments.push(current); current = []; }
    currentMonth = m;
    current.push(ds);
  }
  if (current.length) segments.push(current);
  return segments;
}

// ── Data ────────────────────────────────────────────────────────────────

async function loadEntries() {
  const data = await loadData();
  projects  = data.projects || [];
  processed = (data.entries || []).map(e => ({
    dateStr:  brusselsDateStr(e.timestamp),
    hour:     brusselsHour(e.timestamp),
    project:  e.project,
  }));
  notes = data.notes || {};
  buildSlotIndex();
  SLOTS = (await loadSettings()).hours.slice().sort((a, b) => a - b);
}

function noteKey(dateStr, hour) {
  return `${dateStr}_${hour}`;
}

function projectColor(name) {
  if (name === 'Non-work') return NONWORK_COLOR;
  if (name === 'Internal') return INTERNAL_COLOR;
  const idx = projects.findIndex(p => p.name === name);
  return PROJECT_COLORS[(idx < 0 ? 0 : idx) % PROJECT_COLORS.length];
}

// date -> { hour -> dominant entry }, rebuilt on every load. Counts every hour
// that has data, not just the selected ones, so changing settings never hides time.
let slotIndex = {};

function buildSlotIndex() {
  const buckets = {};
  for (const e of processed) {
    const day = buckets[e.dateStr] || (buckets[e.dateStr] = {});
    (day[e.hour] || (day[e.hour] = [])).push(e);
  }
  slotIndex = {};
  for (const [date, hours] of Object.entries(buckets)) {
    slotIndex[date] = {};
    for (const [hour, inSlot] of Object.entries(hours)) {
      const counts = {};
      for (const e of inSlot) counts[e.project] = (counts[e.project] || 0) + 1;
      const project = Object.keys(counts).reduce((a, b) => counts[a] >= counts[b] ? a : b);
      slotIndex[date][hour] = inSlot.find(e => e.project === project);
    }
  }
}

function dominantEntry(dateStr, hour) {
  return (slotIndex[dateStr] && slotIndex[dateStr][hour]) || null;
}

function slotCount(projectName, dateStr) {
  const day = slotIndex[dateStr];
  if (!day) return 0;
  return Object.values(day).reduce((n, e) => n + (e.project === projectName ? 1 : 0), 0);
}

function hoursLabel(slots) {
  return `${slots}h`;
}

// Projects with at least one entry across the given dates, in canonical order.
function activeProjects(dates) {
  const present = new Set(
    processed.filter(e => dates.includes(e.dateStr)).map(e => e.project)
  );
  return [
    ...projects.map(p => p.name).filter(n => present.has(n)),
    ...['Internal', 'Non-work'].filter(n => present.has(n)),
  ];
}

// ── Summary view ────────────────────────────────────────────────────────
// One renderer for every tab: `segments` is the set of time-slices whose
// hours become separate bars within a row — a single slice (the whole
// period) for Day/Week, several for Month (weeks) and Year (months).

function renderSummary(dates, segments, headerLabels, wrap) {
  const entry = name => {
    const segSlots = segments.map(seg => seg.reduce((sum, d) => sum + slotCount(name, d), 0));
    return {
      name,
      segSlots,
      slots: segSlots.reduce((a, b) => a + b, 0),
      color: projectColor(name),
    };
  };

  const dynamicAll = activeProjects(dates)
    .filter(n => !FIXED_LAST.includes(n))
    .map(entry)
    .filter(p => p.slots > 0)
    .sort((a, b) => b.slots - a.slots);
  const dynamic = dynamicAll.slice(0, PROJECT_ROWS);

  const fixed = FIXED_LAST.map(entry);

  const maxSegSlots = Math.max(1, ...[...dynamic, ...fixed].flatMap(p => p.segSlots));

  const list = document.createElement('div');
  list.className = 'summary';

  // Segment labels — always present for a stable height, only visible
  // when there's more than one segment (Month, Year).
  const header = document.createElement('div');
  header.className = headerLabels ? 'week-header' : 'week-header week-header-hidden';
  header.appendChild(document.createElement('div'));
  const headerTrack = document.createElement('div');
  headerTrack.className = 'week-header-track';
  (headerLabels || segments).forEach((label, i) => {
    const el = document.createElement('div');
    el.className = 'week-header-label';
    el.textContent = headerLabels ? label : '';
    headerTrack.appendChild(el);
  });
  header.appendChild(headerTrack);
  header.appendChild(document.createElement('div'));
  list.appendChild(header);

  function buildRow(p, hidden) {
    const row = document.createElement('div');
    row.className = hidden ? 'sum-row sum-row-empty' : 'sum-row';

    const name = document.createElement('div');
    name.className = 'sum-name';
    name.textContent = hidden ? ' ' : p.name;
    if (!hidden) name.title = p.name;

    const track = document.createElement('div');
    track.className = 'sum-track';
    segments.forEach((_, i) => {
      const seg = document.createElement('div');
      seg.className = 'week-seg';
      const bar = document.createElement('div');
      bar.className = 'week-bar';
      const segSlots = hidden ? 0 : p.segSlots[i];
      bar.style.width = hidden ? '0%' : `${(segSlots / maxSegSlots) * 100}%`;
      bar.style.background = hidden ? 'transparent' : p.color;
      if (hidden || segSlots === 0) bar.style.minWidth = '0';
      seg.appendChild(bar);
      track.appendChild(seg);
    });

    const hours = document.createElement('div');
    hours.className = 'sum-hours';
    hours.textContent = hidden ? ' ' : (p.slots === 0 ? '–' : hoursLabel(p.slots));

    row.appendChild(name);
    row.appendChild(track);
    row.appendChild(hours);
    return row;
  }

  // Exactly PROJECT_ROWS project rows, always — pad with hidden rows so
  // the table never grows, shrinks, or shifts when switching periods or tabs.
  for (let i = 0; i < PROJECT_ROWS; i++) {
    list.appendChild(i < dynamic.length ? buildRow(dynamic[i]) : buildRow(null, true));
  }

  // Internal & Non-work always sit right after the project-row block, divider included.
  fixed.forEach((p, i) => {
    const row = buildRow(p);
    if (i === 0) row.classList.add('fixed-start');
    list.appendChild(row);
  });

  const totalHours = ([...dynamicAll, ...fixed]).reduce((sum, p) => sum + p.slots, 0);
  const totalStr = `${totalHours}`;
  const total = document.createElement('div');
  total.className = 'sum-total';
  total.textContent = `${totalStr} ${totalHours === 1 ? 'hour' : 'hours'} recorded`;
  list.appendChild(total);

  wrap.appendChild(list);
}

// ── Day log ─────────────────────────────────────────────────────────────
// Day gets its own hour-by-hour list rather than the bar chart: the data
// really is that granular (one slot per working hour), so a list is the honest shape.

function closeAllDayMenus() {
  document.querySelectorAll('.day-project-menu').forEach(m => m.remove());
}
document.addEventListener('click', closeAllDayMenus);

function openDayProjectMenu(proj, dateStr, hour) {
  const menu = document.createElement('div');
  menu.className = 'day-project-menu';
  menu.addEventListener('click', e => e.stopPropagation());

  [...projects.map(p => p.name), 'Internal', 'Non-work'].forEach(name => {
    const item = document.createElement('button');
    item.className = 'day-project-item';

    const tick = document.createElement('span');
    tick.className = 'day-item-tick';
    tick.style.background = projectColor(name);

    const label = document.createElement('span');
    label.textContent = name;

    item.appendChild(tick);
    item.appendChild(label);
    item.addEventListener('click', async e => {
      e.stopPropagation();
      closeAllDayMenus();
      await assignSlot(dateStr, hour, name);
    });

    menu.appendChild(item);
  });

  proj.appendChild(menu);
}

async function assignSlot(dateStr, hour, project) {
  await assignSlotData(dateStr, hour, project);
  await loadEntries();
  render();
}

function renderDayLog(dateStr, wrap) {
  const list = document.createElement('div');
  list.className = 'day-log';

  // Selected hours, plus any other hour that already has an entry that day.
  const hours = [...new Set([...SLOTS, ...Object.keys(slotIndex[dateStr] || {}).map(Number)])]
    .sort((a, b) => a - b);

  hours.forEach(hour => {
    const row = document.createElement('div');
    row.className = 'day-row';

    const time = document.createElement('div');
    time.className = 'day-time';
    time.textContent = `${String(hour).padStart(2, '0')}:00`;

    const proj = document.createElement('div');
    proj.className = 'day-project';
    const entry = dominantEntry(dateStr, hour);
    const label = document.createElement('span');
    if (entry) {
      row.style.borderLeftColor = projectColor(entry.project);
      label.className = 'day-project-name';
      label.textContent = entry.project;
    } else {
      label.className = 'day-project-empty';
      label.textContent = '–';
    }
    proj.appendChild(label);

    proj.addEventListener('click', e => {
      e.stopPropagation();
      const alreadyOpen = !!proj.querySelector('.day-project-menu');
      closeAllDayMenus();
      if (!alreadyOpen) openDayProjectMenu(proj, dateStr, hour);
    });

    const key  = noteKey(dateStr, hour);
    const note = document.createElement('input');
    note.type = 'text';
    note.className = 'day-note';
    note.placeholder = 'add a note…';
    note.value = notes[key] || '';
    note.addEventListener('change', () => {
      const val = note.value.trim();
      if (val) notes[key] = val; else delete notes[key];
      saveNote(dateStr, hour, val);
    });
    note.addEventListener('keydown', e => {
      if (e.key === 'Enter') note.blur();
    });

    row.appendChild(time);
    row.appendChild(proj);
    row.appendChild(note);
    list.appendChild(row);
  });

  wrap.appendChild(list);
}

// ── Per-view date ranges ────────────────────────────────────────────────

function buildViewData(view) {
  const today = todayBrussels();
  if (view === 'week') {
    const dates = weekDates(mondayOfWeek(today), VIEWS.week.offset);
    return { dates, segments: [dates], headerLabels: null, label: weekLabel(dates) };
  }
  if (view === 'month') {
    const dates = monthDates(firstOfMonth(today), VIEWS.month.offset);
    const segments = weekSegments(dates);
    return { dates, segments, headerLabels: segments.map((_, i) => `Week ${i + 1}`), label: monthLabel(dates) };
  }
  // year
  const dates = yearDates(today, VIEWS.year.offset);
  const segments = monthSegments(dates);
  return {
    dates, segments,
    headerLabels: segments.map(seg => MONTHS_SHORT[Number(seg[0].split('-')[1]) - 1]),
    label: yearLabel(dates),
  };
}

// ── Render ──────────────────────────────────────────────────────────────

function render() {
  const nextBtn = document.getElementById('btn-next');
  if (VIEWS[currentView].offset >= 0) nextBtn.setAttribute('data-dim', '');
  else nextBtn.removeAttribute('data-dim');

  const wrap = document.getElementById('view-wrap');
  wrap.innerHTML = '';

  if (currentView === 'day') {
    const dates = dayDates(todayBrussels(), VIEWS.day.offset);
    document.getElementById('period-label').textContent = dayLabel(dates);
    renderDayLog(dates[0], wrap);
    return;
  }

  const { dates, segments, headerLabels, label } = buildViewData(currentView);
  document.getElementById('period-label').textContent = label;
  renderSummary(dates, segments, headerLabels, wrap);
}

// ── Init ────────────────────────────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.dataset.view === currentView) return;
    currentView = btn.dataset.view;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    render();
  });
});

document.getElementById('btn-prev').addEventListener('click', () => { VIEWS[currentView].offset--; render(); });
document.getElementById('btn-next').addEventListener('click', () => {
  if (VIEWS[currentView].offset < 0) { VIEWS[currentView].offset++; render(); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft') document.getElementById('btn-prev').click();
  else if (e.key === 'ArrowRight') document.getElementById('btn-next').click();
});

// ── ⋯ menu: backup export / import ──────────────────────────────────────
// Data now lives inside Chrome, so this is the way to back it up or move it.

const moreBtn  = document.querySelector('.more-btn');
const moreMenu = document.getElementById('more-menu');
const fileIn   = document.getElementById('import-file');

moreBtn.addEventListener('click', e => {
  e.stopPropagation();
  moreMenu.hidden = !moreMenu.hidden;
});
moreMenu.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => { moreMenu.hidden = true; });

document.getElementById('btn-export').addEventListener('click', async () => {
  moreMenu.hidden = true;
  const data = await loadData();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `logbook-backup-${todayBrussels()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

document.getElementById('btn-import').addEventListener('click', () => {
  moreMenu.hidden = true;
  fileIn.click();
});

fileIn.addEventListener('change', async () => {
  const file = fileIn.files[0];
  fileIn.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
    if (!Array.isArray(data.entries) || !Array.isArray(data.projects)) throw new Error();
  } catch {
    alert('That file is not a Logbook backup.');
    return;
  }
  const ok = confirm(
    `Import ${data.entries.length} entries and ${data.projects.length} projects?\n` +
    'This replaces everything currently in the Logbook.'
  );
  if (!ok) return;
  await saveData(data);
  await loadEntries();
  render();
});

(async () => { await loadEntries(); render(); })();
