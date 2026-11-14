# Logbook (Chrome extension)

The time tracker as a private, unpacked Chrome extension. No Python server, no LaunchAgent.

| File | Replaces | Role |
|---|---|---|
| `background.js` | LaunchAgent + `launch.sh` | At :03 every hour, opens the tracker tab if that day + hour are selected in settings. Reuses an open tracker tab. |
| `settings.html` + `.css` + `.js` | — | Toolbar popup (Unplug style): active days, From/To hours, Sell / Build / Other on/off, Log this hour, View log. Saved instantly to `chrome.storage.local` key `settings`. |
| `store.js` | `server.py` | Data in `chrome.storage.local` (key `timetracker`), same shape as the old `data.json`. On first run it imports from `http://localhost:7734/api/data` if the old server is up. |
| `index.html` + `popup.js` | `index.html` | Project picker with Sell / Build / Other. |
| `logbook.html` + `logbook.js` | `logbook.html` | Day / Week / Month / Year views. `⋯` menu: Export / Import backup (JSON). |

## Install

1. Open `chrome://extensions`, turn on **Developer mode** (top right).
2. **Load unpacked** → pick this `extension/` folder.
3. Pin the Logbook icon from the puzzle-piece menu.

After editing files, press the reload icon on the extension card.

## Notes

- The hourly tab only appears while Chrome is running.
- Data lives in this Chrome profile. Removing the extension deletes it, so export a backup first.
