// Replaces the macOS LaunchAgent + launch.sh: at :03 every hour, opens the
// tracker tab if that day + hour are selected in the toolbar popup.

importScripts('store.js');

const ALARM       = 'hourly-prompt';
const MINUTE      = 3;
const TRACKER_URL = chrome.runtime.getURL('index.html');

function nextFireTime() {
  const t = new Date();
  t.setSeconds(0, 0);
  t.setMinutes(MINUTE);
  if (t <= Date.now()) t.setHours(t.getHours() + 1);
  return t.getTime();
}

async function ensureAlarm() {
  const existing = await chrome.alarms.get(ALARM);
  if (!existing) chrome.alarms.create(ALARM, { when: nextFireTime(), periodInMinutes: 60 });
}

// Reuse an open tracker tab instead of piling up a new one each hour.
// manual = opened from "Log now": skips the logging-hours check (#now).
async function openTracker(manual = false) {
  const url  = TRACKER_URL + (manual ? '#now' : '');
  const tabs = await chrome.tabs.query({ url: TRACKER_URL + '*' });
  if (tabs.length) {
    const tab = tabs[0];
    await chrome.tabs.update(tab.id, { url, active: true });
    await chrome.tabs.reload(tab.id);
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    const win = await chrome.windows.getLastFocused().catch(() => null);
    if (win) await chrome.tabs.create({ url, windowId: win.id });
    else     await chrome.windows.create({ url });
  }
}

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== ALARM) return;
  // Alarms missed while the browser was closed fire on startup: skip those,
  // only prompt when the alarm fires (close to) on time.
  if (Date.now() - alarm.scheduledTime > 2 * 60 * 1000) return;
  const settings = await loadSettings();
  const { day, hour } = brusselsNow();
  if (settings.days.includes(day) && settings.hours.includes(hour)) openTracker();
});

// "Log now" from the toolbar popup
chrome.runtime.onMessage.addListener(msg => {
  if (msg && msg.type === 'open-tracker') openTracker(true);
});
chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
