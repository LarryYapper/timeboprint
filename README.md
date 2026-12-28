<p align="center">
  <img src="timeboprint/public/icon-192.png" alt="TimeboPrint" width="96" height="96" />
</p>

<h1 align="center">TimeboPrint</h1>

<p align="center">
  Printable Swiss-minimalist daily timeboxing planner with Google Calendar, Todoist, Books, Breaks &amp; Snacks monitoring, and live <a href="https://github.com/LarryYapper/on-air-for-jellyfin">On Air for Jellyfin</a> sync.
</p>

## Features

- **Printable A4 Timeboxing Grid** — 15-minute and 7.5-minute half-block precision, dynamic print sizing, print version tracking (`v1.0`, `v1.1`, …), and scannable Code-128 barcodes for Todoist task completion.
- **Google Calendar & Birthdays** — Two-way day view with timed events, all-day chips, and tiered birthday reminders (Today / Tomorrow / This week / This month).
- **Todoist Integration** — Drag tasks onto the grid, auto-sync due time and duration back to Todoist, quick-reschedule popover, and ex-post promotion of manual blocks.
- **On Air for Jellyfin Integration** — Connects directly to your Jellyfin [On Air](https://github.com/LarryYapper/on-air-for-jellyfin) plugin (`/OnAir/Plan/Day`) as the live source of truth for daily TV shows, episode codes, evening movies, and cached posters with one-click grid scheduling.
- **Books, TV Shows & Movies** — Drag book covers onto the grid with automatic dominant-color extraction, or use the built-in 7×3 TV & Movie planner with TMDB when On Air isn't connected.
- **Breaks & Snacks Monitor + Wake-up Replanner** — Soft wellbeing warnings for long work streaks or missed meals, plus an "I woke up now" day replanner.
- **Czech & English UI** — Czech by default with instant English toggle in Settings.

---

## Install & Run

### Option 1: Windows Installer (Desktop App)

Download `TimeboPrint-Setup-x64.exe` (or the portable `TimeboPrint-Windows-x64.zip`) from the [GitHub Releases](https://github.com/LarryYapper/timeboprint/releases) page.

- Per-user install to `%LOCALAPPDATA%\Programs\TimeboPrint` (no admin/UAC prompt required).
- Bundles its own Node.js runtime and WebView2 desktop window — zero prerequisites.
- Stores all local data (`settings.json`, `secrets.json`, `days/`) in `%LOCALAPPDATA%\TimeboPrint\data`.

### Option 2: Standalone Web App (Node.js 24+)

```bash
cd timeboprint
npm ci
npm run build
npm start
```

Open `http://localhost:5173`. Environment variables:
- `PORT` (default `5173`)
- `HOST` (default `localhost`; set `0.0.0.0` for LAN access)
- `TIMEBOPRINT_DATA_DIR` (default `./data`)

### Option 3: Docker Web App

```bash
docker compose up -d --build
```

Open `http://localhost:5173`. Persistent data is mounted at `./data`.

---

## Connecting On Air for Jellyfin

1. Install the [On Air for Jellyfin](https://github.com/LarryYapper/on-air-for-jellyfin) plugin on your Jellyfin server.
2. In TimeboPrint, open **Settings → Integrations → On Air for Jellyfin**.
3. Enter your Jellyfin server URL (e.g. `http://192.168.1.10:8096`), username, and password, then click **Connect On Air**.
4. TimeboPrint authenticates via Jellyfin, stores only the session token locally in `secrets.json`, and mirrors your daily On Air shows & movies directly into the masthead and one-click grid scheduler.

---

## Architecture & Privacy

- **100% Local-First Storage**: All planner days (`days/YYYY-MM-DD.json`), settings (`settings.json`), and credentials (`secrets.json`) live strictly on your machine (`./data` for Web/Docker, `%LOCALAPPDATA%\TimeboPrint\data` on Windows Desktop).
- **Zero Telemetry & Zero Cloud Relay**: TimeboPrint never phones home, never collects analytics, and talks directly from your local companion server to Google Calendar, Todoist, TMDB, or your own Jellyfin On Air instance.
- **Zero-Dependency Companion Server**: The Node.js 24 backend (`timeboprint/server/`) uses only Node built-ins (`node:http`, `node:fs`, `node:crypto`, native `fetch`) with zero third-party runtime npm dependencies.
- **Tested Core**: Scheduling, layout, print-fit, wake-up replanning, wellbeing analysis, On Air local/remote failover, and UI flows are backed by **43+ automated Vitest test suites (209+ tests)**.

---

## Development

```bash
cd timeboprint
npm ci
npm test          # Vitest unit & UI test suite
npm run lint      # ESLint
npm run dev:server # Companion API server on :3001
npm run dev       # Vite dev server on :5173
```

To build the Windows Desktop bundle locally (requires .NET 8 SDK and optionally Inno Setup 6):

```powershell
./scripts/package-windows.ps1 -Version 1.0.0
```
