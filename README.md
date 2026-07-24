# time-tracker

A tiny, local time-tracking tool. Every 30 minutes during work hours it pops open
a browser tab; you click the project you're working on and it's logged instantly —
no forms, no work-type step. A weekly grid view shows where the time went.

Everything runs locally on `127.0.0.1`; nothing leaves your machine.

## How it works

- **`server.py`** — a stdlib-only HTTP server on port `7734`. Serves the two pages
  and a small JSON API. Log data is written to `~/.timetracker/data.json`
  (`{ projects: [], entries: [] }`), outside this repo. Writes are only accepted
  during work hours (09:00–18:00 Europe/Brussels).
- **`index.html`** — the entry UI. Shows 3 recent projects (sorted by last used)
  plus fixed **Internal** and **Non-work** buttons. One click = one 30-minute slot logged.
- **`logs.html`** — a weekly grid view, cells filled with each project's color.
- **`launch.sh`** — opens the browser tab, but only between 10:00 and 18:00 Brussels time.

## Running

```bash
python3 server.py        # starts the server on http://127.0.0.1:7734
./launch.sh              # opens the entry page (respects work hours)
```

On macOS the browser pop is driven by a LaunchAgent
(`~/Library/LaunchAgents/com.timetracker.hourly.plist`) firing at :03 and :33 past
each hour, plus a 17:53 end-of-day prompt.

## Data

Your entries never touch this repo — they live at `~/.timetracker/data.json`. Delete
that file to reset.
