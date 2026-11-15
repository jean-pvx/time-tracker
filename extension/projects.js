// Projects page: every project, most recently used first, with its
// total hours, Sell / Build ratio, Other hours and first / last day logged.
// Internal and Non-work sit at the bottom, without a ratio.

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// Mix a #RRGGBB colour toward black — the darker half of the bar is Sell.
function darken(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const ch = shift => Math.round(((n >> shift) & 255) * (1 - amount));
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

function dayLabel(ds, thisYear) {
  const [y, m, d] = ds.split('-').map(Number);
  return y === thisYear ? `${MONTHS[m - 1]} ${d}` : `${MONTHS[m - 1]} ${d}, ${y}`;
}

function rangeLabel(first, last) {
  if (!first) return '';
  const thisYear = Number(brusselsDateHour(new Date().toISOString())[0].slice(0, 4));
  const a = dayLabel(first, thisYear);
  const b = dayLabel(last, thisYear);
  return first === last ? a : `${a} – ${b}`;
}

// name → { hours, sell, build, other, first, last, lastMs }
function tally(slotIndex) {
  const stats = {};
  for (const [date, hours] of Object.entries(slotIndex)) {
    for (const e of Object.values(hours)) {
      const s = stats[e.project] || (stats[e.project] =
        { hours: 0, sell: 0, build: 0, other: 0, first: null, last: null, lastMs: 0 });
      s.hours++;
      if (e.workType === 'Sell')  s.sell++;
      if (e.workType === 'Build') s.build++;
      if (e.workType === 'Other') s.other++;
      if (!s.first || date < s.first) s.first = date;
      if (!s.last  || date > s.last)  s.last  = date;
      if (e.ms > s.lastMs) s.lastMs = e.ms;
    }
  }
  return stats;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function buildRow(name, s, color, withRatio) {
  const row = el('div', 'proj');

  const head = el('div', 'proj-head');
  const nameEl = el('span', 'proj-name', name);
  nameEl.title = name;
  head.appendChild(nameEl);
  head.appendChild(el('span', 'proj-hours', s.hours ? `${s.hours}h` : '–'));
  row.appendChild(head);

  const split = withRatio ? sellBuildSplit(s.sell, s.build) : null;

  if (split) {
    const bar = el('div', 'proj-bar');
    const sell = el('div');
    sell.style.width = `${split.sell}%`;
    sell.style.background = darken(color, 0.35);
    const build = el('div');
    build.style.width = `${split.build}%`;
    build.style.background = color;
    bar.appendChild(sell);
    bar.appendChild(build);
    bar.title = sellBuildLabel(split);
    row.appendChild(bar);
  }

  const range = rangeLabel(s.first, s.last);
  if (split || (withRatio && s.other) || range) {
    const meta = el('div', 'proj-meta');
    const left = el('span');
    if (split) left.appendChild(document.createTextNode(sellBuildLabel(split)));
    if (withRatio && s.other) {
      left.appendChild(el('span', 'proj-other', `${split ? ' · ' : ''}Other ${s.other}h`));
    }
    meta.appendChild(left);
    meta.appendChild(el('span', 'proj-dates', range));
    row.appendChild(meta);
  }

  return row;
}

async function render() {
  const data     = await loadData();
  const projects = data.projects || [];
  const stats    = tally(buildSlots(processEntries(data.entries)));
  const blank    = { hours: 0, sell: 0, build: 0, other: 0, first: null, last: null, lastMs: 0 };

  // Every named project: the saved list, plus any name that only appears in entries.
  const names = [...new Set([
    ...projects.map(p => p.name),
    ...Object.keys(stats),
  ])].filter(n => !FIXED_LAST.includes(n));

  const lastUsed = name => {
    const p = projects.find(q => q.name === name);
    return Math.max((p && p.lastUsed) || 0, (stats[name] || blank).lastMs);
  };
  names.sort((a, b) => lastUsed(b) - lastUsed(a));

  const list = document.getElementById('list');
  list.innerHTML = '';

  names.forEach(name => {
    list.appendChild(buildRow(name, stats[name] || blank, colorFor(name, projects), true));
  });

  const fixed = el('div', 'fixed');
  FIXED_LAST.forEach(name => {
    fixed.appendChild(buildRow(name, stats[name] || blank, colorFor(name, projects), false));
  });
  list.appendChild(fixed);
}

render();
