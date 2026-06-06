# TimeboPrint

A local, no-backend editor that recreates the **Timeboxing 6.0** daily planner as a
printable A4 page. Create colored time blocks on a four-column 15-minute grid, move /
resize / recolor / rename them, navigate between days, and print (or save as PDF) a
page that matches the original template.

Everything runs in your browser. There is no server and no account — your data lives
in the browser's `localStorage`.

## Prerequisites

- Node.js 18 or newer

## Setup

```bash
npm install
```

## Develop

```bash
npm run dev
```

Then open the printed local URL (typically http://localhost:5173).

## Test

```bash
npm run test        # run once
npm run test:watch  # watch mode
```

## Using the editor

- **Add block** — adds a new block at the top of the day; drag it where you want it.
- **Move** — drag the body of a selected block (snaps to 15 minutes and to columns).
- **Resize** — drag the edge handles of a selected block.
- **Rename** — double-click a block.
- **Delete** — select a block and press `Delete`/`Backspace`, or use the toolbar button.
- **Navigate days** — use the ◀ / ▶ buttons or the date picker. Each day is saved
  automatically.
- **Settings (⚙)** — change the visible hour range, the page title, and the quote, and
  export / import a backup.

## Printing

Press the **Print** button (or `Ctrl+P`). In the print dialog choose **A4 portrait**,
enable **Background graphics** so the block colors print, and choose **Save as PDF** if
you want a file. Compare against `Timeboxing 6.0.pdf` to confirm the layout matches.

## Where your data is stored

All days and settings are kept in the browser's `localStorage` for the origin you run
the app on. Clearing browser data, or opening the app from a different origin, will lose
it. **Use Settings → Export backup regularly** and keep the JSON file somewhere safe;
Settings → Import backup restores it.

## Integrations (coming in later plans)

Todoist and Google Calendar import are intentionally out of scope for this version and
will arrive in follow-up plans. When they land, this section will document:

- the **Todoist API token** setup, and
- the **Google Cloud OAuth client** configuration.
