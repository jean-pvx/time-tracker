// Helpers shared by the tracker, the Logbook and the Projects page (all load
// store.js first).

// The one place project colours are defined (the original palette).
const PROJECT_COLORS = ['#8B78A3','#87966B','#C48A46','#B07D73','#5F948B','#B37454'];
const INTERNAL_COLOR = '#7B8794';
const NONWORK_COLOR  = '#D7C6B1';
const FIXED_LAST     = ['Internal', 'Non-work'];

// A project's colour comes from its position in data.projects.
function colorFor(name, projectList) {
  if (name === 'Non-work') return NONWORK_COLOR;
  if (name === 'Internal') return INTERNAL_COLOR;
  const idx = projectList.findIndex(p => p.name === name);
  return PROJECT_COLORS[(idx < 0 ? 0 : idx) % PROJECT_COLORS.length];
}

// Raw entries → [{ dateStr, hour, project, workType, ms }] in Brussels time.
function processEntries(entries) {
  return (entries || []).map(e => {
    const [dateStr, hour] = brusselsDateHour(e.timestamp);
    return {
      dateStr, hour,
      project:  e.project,
      workType: e.workType || null,
      ms:       Date.parse(e.timestamp),
    };
  });
}

// date → { hour → dominant entry }. One hour counts once, for the project
// logged most in it, so old half-hourly data doesn't count double.
function buildSlots(processed) {
  const buckets = {};
  for (const e of processed) {
    const day = buckets[e.dateStr] || (buckets[e.dateStr] = {});
    (day[e.hour] || (day[e.hour] = [])).push(e);
  }
  const index = {};
  for (const [date, hours] of Object.entries(buckets)) {
    index[date] = {};
    for (const [hour, inSlot] of Object.entries(hours)) {
      const counts = {};
      for (const e of inSlot) counts[e.project] = (counts[e.project] || 0) + 1;
      const project = Object.keys(counts).reduce((a, b) => counts[a] >= counts[b] ? a : b);
      const mine = inSlot.filter(e => e.project === project);
      // Prefer an entry that says Sell / Build / Other, if the hour has one.
      index[date][hour] = mine.find(e => e.workType) || mine[0];
    }
  }
  return index;
}

// Sell vs Build only: Other and untyped hours are left out.
// Returns null when there's no Sell or Build time at all.
function sellBuildSplit(sell, build) {
  const total = sell + build;
  if (!total) return null;
  const sellPct = Math.round((sell / total) * 100);
  return { sell: sellPct, build: 100 - sellPct };
}

function sellBuildLabel(split) {
  return split ? `Sell ${split.sell}% · Build ${split.build}%` : '';
}
