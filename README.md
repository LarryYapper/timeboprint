<p align="center">
  <img src="timeboprint/public/icon-192.png" alt="TimeboPrint" width="96" height="96" />
</p>

<h1 align="center">TimeboPrint</h1>

<p align="center">
  Standalone Windows Desktop daily timeboxing planner with A4 print sheets, Google Calendar, Todoist, Books, Breaks &amp; Snacks monitoring, and live <a href="https://github.com/LarryYapper/on-air-for-jellyfin">On Air for Jellyfin</a> sync.
</p>

## Features

- **Standalone Windows Desktop App** — Self-contained WebView2 desktop window with bundled local server, persistent window bounds, and silent in-app updates directly from GitHub Releases.
- **Printable A4 Timeboxing Grid** — 15-minute and 7.5-minute half-block precision, zero-scroll dynamic PC viewport fit, print version tracking (`v1.0`, `v1.1`, …), and scannable Code-128 barcodes for Todoist task completion.
- **Light, Dark & System Themes** — Warm obsidian editorial dark mode on screen while printing always uses a crisp white paper background.
- **Google Calendar & Birthdays** — Timed events, all-day chips, and tiered birthday reminders (Today / Tomorrow / This week / This month).
- **Todoist Integration** — Drag tasks onto the grid, auto-sync due time and duration back to Todoist, quick-reschedule popover, 0ms Undo toast (`Ctrl+Z`), and ex-post promotion of manual blocks.
- **On Air for Jellyfin Integration** — Connects directly to your Jellyfin [On Air](https://github.com/LarryYapper/on-air-for-jellyfin) plugin with Local LAN + Remote (Tailscale/Public) automatic failover for daily TV shows, episode codes, evening movies, and cached posters.
- **Books, Routines, Wellbeing & Setup Wizard** — Drag book covers onto the grid with dominant-color extraction, monitor breaks & meals, replan from wake-up time, and onboard via a guided 3-step setup wizard.
- **Czech & English UI** — Czech by default with instant English toggle in Settings.

---

## Install on Windows

Download **`TimeboPrint-Setup-x64.exe`** (or the portable **`TimeboPrint-Windows-x64.zip`**) from the [GitHub Releases](https://github.com/LarryYapper/timeboprint/releases) page.

- Per-user install to `%LOCALAPPDATA%\Programs\TimeboPrint` (zero admin/UAC prompt).
- Bundles its own Node.js runtime and WebView2 desktop shell — zero prerequisites.
- Stores all local data (`settings.json`, `secrets.json`, `days/`) in `%LOCALAPPDATA%\TimeboPrint\data`.
- Checks GitHub Releases automatically and installs updates silently in one click.

---

## Connecting On Air for Jellyfin

1. Install the [On Air for Jellyfin](https://github.com/LarryYapper/on-air-for-jellyfin) plugin on your Jellyfin server.
2. In TimeboPrint, open the Setup Wizard or **Settings → Integrations → On Air for Jellyfin**.
3. Enter your **Local URL (Home LAN)** (port `8096` prefilled) and optional **Remote URL (Tailscale / Public)**, plus your Jellyfin username and password, then click **Connect On Air**.
4. TimeboPrint authenticates via Jellyfin, stores only the session token locally in `secrets.json`, and mirrors your daily On Air shows & movies directly into the masthead and one-click grid scheduler.

---

## Architecture & Privacy

- **100% Local-First Storage**: All planner days (`days/YYYY-MM-DD.json`), settings (`settings.json`), and credentials (`secrets.json`) live strictly in `%LOCALAPPDATA%\TimeboPrint\data`.
- **Zero Telemetry & Zero Cloud Relay**: TimeboPrint never phones home, never collects analytics, and communicates directly from your machine to Google Calendar, Todoist, TMDB, or your own Jellyfin On Air instance.
- **Zero-Dependency Companion Server**: The bundled Node.js 24 backend (`timeboprint/server/`) uses only Node built-ins (`node:http`, `node:fs`, `node:crypto`, native `fetch`) with zero third-party runtime npm dependencies.
- **Tested Core**: Scheduling, layout, print-fit, wake-up replanning, wellbeing analysis, On Air local/remote failover, updater, and UI flows are backed by **43 automated Vitest test suites (209 tests)**.

---

## Building from Source (Windows)

Requires Node.js 24+, .NET 8 SDK, and optionally Inno Setup 6 (for `.exe` installer):

```powershell
cd timeboprint
npm ci
npm test
npm run lint
cd ..
./scripts/package-windows.ps1 -Version 1.4.0
```
