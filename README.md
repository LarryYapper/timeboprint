<p align="center">
  <img src="timeboprint/public/icon-192.png" alt="TimeboPrint" width="96" height="96" />
</p>

<h1 align="center">TimeboPrint</h1>

<p align="center">
  Swiss-editorial daily timeboxing planner for <strong>Windows Desktop</strong>, <strong>Android Phone</strong>, and <strong>Android TV</strong> — with A4 print sheets, Google Calendar, Todoist, Books, Breaks &amp; Snacks monitoring, and live <a href="https://github.com/LarryYapper/on-air-for-jellyfin">On Air for Jellyfin</a> sync.
</p>

## Platforms

- **Windows Desktop (`TimeboPrint-Setup-x64.exe` / `.zip`)** — Self-contained WebView2 desktop app with bundled local server, LAN/Tailscale companion sharing + UDP discovery (`:5174`), persistent window bounds, and 1-click silent updates.
- **Android Phone (`TimeboPrint-Android.apk`)** — Full mobile planning & viewing experience with bottom navigation (`Den` / `Úkoly` / `Média`), touch-friendly timeboxing grid, LAN auto-discovery, QR pairing from Desktop Settings, and Local LAN → Remote (Tailscale) failover.
- **Android TV (`TimeboPrint-Android.apk`, universal APK)** — Pure 10-foot ambient Pomodoro display showing the **current block**, **live countdown timer + progress bar**, **next block**, and upcoming timeline. Automatically keeps the screen awake (`FLAG_KEEP_SCREEN_ON`) to block Android TV Ambient Mode and Jellyfin/Wholphin Daydream screensavers, includes gentle OLED pixel drift, and optionally registers itself as an Android TV screensaver (`TimeboDreamService`).

## Key Features

- **Printable A4 Timeboxing Grid** — 15-minute and 7.5-minute half-block precision, zero-scroll dynamic PC viewport fit, print version tracking (`v1.0`, `v1.1`, …), and scannable Code-128 barcodes for Todoist completion.
- **Light, Dark & System Themes** — Warm obsidian editorial dark mode on screen while printing always uses crisp white paper.
- **Google Calendar & Birthdays** — Timed events, all-day chips, and tiered birthday reminders (Today / Tomorrow / This week / This month).
- **Todoist Integration** — Drag tasks onto the grid, auto-sync due time and duration back to Todoist, quick-reschedule popover, 0ms Undo toast (`Ctrl+Z`), and ex-post promotion of manual blocks.
- **On Air for Jellyfin Integration** — Connects to your Jellyfin [On Air](https://github.com/LarryYapper/on-air-for-jellyfin) plugin with Local LAN + Remote (Tailscale/Public) automatic failover.
- **Books, Routines, Wellbeing & Setup Wizard** — Drag book covers with dominant-color extraction, smart break & snack monitor with multi-slot suggestions, wake-up replanner, and guided 3-step onboarding.
- **Czech & English UI** — Czech by default with instant English toggle in Settings.

---

## Install

Download from [GitHub Releases](https://github.com/LarryYapper/timeboprint/releases):
- **Windows Desktop**: `TimeboPrint-Setup-x64.exe` (per-user install, zero UAC, zero prerequisites) or portable `TimeboPrint-Windows-x64.zip`.
- **Android Phone & Android TV**: `TimeboPrint-Android.apk` (single universal APK supporting both Phone and Android TV Leanback).

### Pairing Phone & Android TV
1. Launch TimeboPrint on Windows Desktop (it listens on LAN port `5173` and responds to UDP discovery on port `5174`).
2. Open **Settings → Integrations → Phone & Android TV** to view your LAN & Tailscale URLs and QR code.
3. On **Android Phone** or **Android TV**, tap the auto-discovered TimeboPrint server (or enter your Local LAN + optional Tailscale URL).

---

## Architecture & Privacy

- **100% Local-First Storage**: All days (`days/YYYY-MM-DD.json`), settings (`settings.json`), and credentials (`secrets.json`) live strictly in `%LOCALAPPDATA%\TimeboPrint\data`.
- **Zero Telemetry & Zero Cloud Relay**: Direct local communication between your desktop, Android devices, and the services you configure.
- **Zero-Dependency Companion Server**: The Node.js 24 backend (`timeboprint/server/`) uses only Node built-ins (`node:http`, `node:dgram`, `node:fs`, `node:crypto`, native `fetch`).
- **Automated Test Coverage**: **47 Vitest suites (230 tests)** across core scheduling, layout, QR encoding, TV display state, LAN discovery, and UI flows + **4 JUnit suites (21 tests)** on Android.
