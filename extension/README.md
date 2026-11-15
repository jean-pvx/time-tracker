# Logbook (Chrome extension)

The time tracker as a private, unpacked Chrome extension. No Python server, no LaunchAgent.

| File | Replaces | Role |
|---|---|---|
| `background.js` | LaunchAgent + `launch.sh` | At :03 every hour, opens the tracker tab and brings the browser to the front, if that day + hour are selected in settings. Reuses an open tracker tab. |
| `schedule.js` | — | When the hourly alarm rings and whether it opens the tracker. Pure functions, unit-tested in `test/`. |
| `settings.html` + `.css` + `.js` | — | Toolbar popup (Unplug style): active days, From/To hours, Sell / Build / Other on/off, Log this hour, View log, Diagnostics. Saved instantly to `chrome.storage.local` key `settings`. |
| `store.js` | `server.py` | Data in `chrome.storage.local` (key `timetracker`), same shape as the old `data.json`. On first run it imports from `http://localhost:7734/api/data` if the old server is up. |
| `index.html` + `popup.js` | `index.html` | Project picker with Sell / Build / Other. |
| `logbook.html` + `logbook.js` | `logbook.html` | Day / Week / Month / Year views. `⋯` menu: Export / Import backup (JSON). |
| `projects.html` + `projects.js` | — | Every project: hours, Sell / Build ratio, first and last day. |
| `shared.js` | — | The project colours (one palette for every page), slot counting, the Sell / Build ratio. |

## Install

1. Open `brave://extensions` (or `chrome://extensions`), turn on **Developer mode** (top right).
2. **Load unpacked** → pick this `extension/` folder.
3. Pin the Logbook icon from the puzzle-piece menu.

After editing files, press the reload icon on the extension card.

## The hourly check-in

- A one-shot alarm set for the next :03 (Brussels time), set again each time it rings, and whenever the background starts (browser launch, extension reload).
- When it rings: opens if that day and hour are selected. If it rings late (the Mac was asleep) it still opens within the same hour; a check-in from an earlier hour, or one missed while the browser was closed, is skipped.
- The tracker closes itself after 10 s without an answer, counted only while it is in front of you.
- Only while the browser is running (no window needs to be open).

**Diagnostics** (bottom of the toolbar popup): the next alarm and the last 20 events (scheduled, fired, opened, skipped and why, closed unanswered). **Test: pop up in 1 minute** runs the real alarm path once, ignoring days and hours. **Copy** puts it all on the clipboard.

## Tests

```
node --test extension/test/*.test.js
```

## Notes

- Data lives in this browser profile. Removing the extension deletes it, so export a backup first.
