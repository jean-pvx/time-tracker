// Replaces the macOS LaunchAgent + launch.sh: at :03 every hour, opens the
// tracker tab and brings Brave to the front, if that day + hour are selected
// in the toolbar popup. When to ring and whether to open: schedule.js.

importScripts('store.js', 'schedule.js');

const ALARM       = 'hourly-prompt';
const TEST_ALARM  = 'hourly-test';     // "Test in 1 minute" in Diagnostics
const TRACKER_URL = chrome.runtime.getURL('index.html');

// When this browser session began: stamped the first time the service worker
// runs after Brave starts or the extension is (re)loaded. storage.session is
// wiped when Brave quits, so a stamp never carries over to the next session.
const sessionStart = (async () => {
  const got = await chrome.storage.session.get('sessionStart');
  if (got.sessionStart) return got.sessionStart;
  const now = Date.now();
  await chrome.storage.session.set({ sessionStart: now });
  return now;
})().catch(() => 0);

// One-shot alarm, re-armed to the next :03 each time (no periodInMinutes), so
// a late fire after the Mac slept can't push later hours off :03.
// `after`: set from onAlarm, arm for the first :03 after that alarm.
let armQueue = Promise.resolve();      // one at a time: no double alarms

function armAlarm(after = null) {
  armQueue = armQueue.then(async () => {
    const existing = (await chrome.alarms.get(ALARM)) || null;
    const when = after === null
      ? planAlarm(existing, Date.now())
      : nextSlotAfter(Math.max(Date.now(), after));
    if (when === null) return;
    if (existing && !existing.periodInMinutes && existing.scheduledTime === when) return;
    await chrome.alarms.create(ALARM, { when });   // replaces any alarm with that name
    await addTrace('scheduled', `for ${brusselsTime(when)}`);
  }).catch(e => addTrace('error', `could not set the alarm: ${e.message}`));
  return armQueue;
}

// The tracker tab, if one is open. (tabs.query({ url }) can't see it: without
// the "tabs" permission Brave hides every tab's URL, even our own pages, so
// the tab was never reused. getContexts lists our own pages.)
async function findTrackerTab() {
  try {
    const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
    const page  = pages.find(c => (c.documentUrl || '').split('#')[0] === TRACKER_URL);
    return page ? { id: page.tabId, windowId: page.windowId } : null;
  } catch {
    return null;
  }
}

// Reuse an open tracker tab instead of piling up a new one each hour, and
// always bring Brave to the front: before, a new tab opened behind whatever
// app was in use and closed itself unseen after 10 s.
// manual = opened from "Log this hour": skips the logging-hours check (#now).
async function openTracker(manual = false) {
  const url = TRACKER_URL + (manual ? '#now' : '');
  const tab = await findTrackerTab();
  let windowId;
  if (tab) {
    await chrome.tabs.update(tab.id, { url, active: true });
    await chrome.tabs.reload(tab.id);
    windowId = tab.windowId;
  } else {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (!win) {                                    // Brave running with no window open
      await chrome.windows.create({ url, focused: true });
      return;
    }
    await chrome.tabs.create({ url, windowId: win.id, active: true });
    windowId = win.id;
  }
  // focused: raise the window and switch to Brave. drawAttention: if macOS
  // won't let Brave take over from the app in use, bounce its Dock icon.
  await chrome.windows.update(windowId, { focused: true, drawAttention: true });
}

async function onHourly(alarm) {
  const now = Date.now();
  await addTrace('fired', `due ${brusselsTime(alarm.scheduledTime)}`);
  await armAlarm(alarm.scheduledTime);   // first, so nothing below can stop the next hours
  const [settings, startedAt] = await Promise.all([loadSettings(), sessionStart]);
  const verdict = decideAlarm({ dueMs: alarm.scheduledTime, nowMs: now, sessionStartMs: startedAt, settings });
  if (!verdict.open) return addTrace('skipped', verdict.reason);
  try {
    await openTracker();
    await addTrace('opened', verdict.reason);
  } catch (e) {
    await addTrace('error', `could not open the tracker: ${e.message}`);
  }
}

async function onTest() {
  await addTrace('fired', 'test');
  try {
    await openTracker(true);
    await addTrace('opened', 'test');
  } catch (e) {
    await addTrace('error', `could not open the tracker: ${e.message}`);
  }
}

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM) onHourly(alarm);
  else if (alarm.name === TEST_ALARM) onTest();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === 'open-tracker') openTracker(true);          // "Log this hour"
  if (msg.type === 'test-alarm') {                             // Diagnostics → Test
    const when = Date.now() + 60 * 1000;
    chrome.alarms.create(TEST_ALARM, { when })
      .then(() => addTrace('scheduled', `test for ${brusselsTime(when)}`))
      .then(() => sendResponse({ when }));
    return true;   // answer after the alarm is set
  }
});

chrome.runtime.onInstalled.addListener(({ reason }) => {
  addTrace({ install: 'installed', update: 'extension reloaded', chrome_update: 'Brave updated' }[reason] || reason);
  armAlarm();
});
// Also makes Brave start the service worker at launch, so sessionStart is
// stamped before the alarms missed while it was closed come in.
chrome.runtime.onStartup.addListener(() => {
  addTrace('Brave started');
  armAlarm();
});

// Every time the service worker starts (Brave launch, extension reload or
// update, any event): make sure the next check-in is set.
armAlarm();
