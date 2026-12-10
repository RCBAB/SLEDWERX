# Free Draw (Garage Mode)

A simple, colourful drawing board for a child to use on the garage screen
while snowmobile work is going on. Item 7e in the
[development plan](development-plan.md).

## Requirements (2026-12-09)

- **Access:** a Free Draw tab in Garage Mode, with large touch controls,
  optional full screen, finger, mouse and stylus input, a large Return to
  Garage button, and the largest possible drawing area.
- **Tools:** pencil, marker, highlighter, eraser, paint fill, five brush sizes,
  12 preset colours plus a custom colour, shapes (circle, square, triangle,
  line), stamps (star, heart, smiley, snowflake), undo/redo, Clear with
  confirmation, and white, black or custom backgrounds.
- **Saving:** one-touch Save with no naming; the date and time are added
  automatically. A gallery of thumbnails lets a drawing be reopened and
  edited, downloaded as PNG, or deleted (with confirmation). New drawing
  starts a blank board. The current drawing is kept automatically when
  leaving the page or switching tabs.
- **Security:** no PIN for Free Draw. Drawing data is separate from
  snowmobile, maintenance and inventory data.
- **Technical:** stored on the device, surviving refreshes and browser
  restarts. No cloud storage, migrations, paid APIs or new dependencies.
  Resizing must not lose or distort a drawing, drawing must not scroll the
  page, it must stay smooth on big screens, and running out of storage must
  never silently delete artwork.

## Design

- **Where it lives:** `/garage/draw`, a full-screen page. Like every
  `/garage` page it requires sign-in (proxy plus `requireUser`).
- **Ways in:**
  - a "Board | Free Draw" tab group on the wall display
    (`/garage/board?display=wall`);
  - a Free Draw button in the app header whenever Garage Mode is on for the
    device. It is hidden on phones narrower than 360px, where the header has
    no room.
- **PIN:** SledWerx has no Garage Mode PIN. Garage Mode is a per-device
  setting, and garage pages are protected by sign-in. Free Draw adds no PIN
  and leaves that unchanged.
- **Return to Garage:** goes back to the page Free Draw was opened from. That
  page is passed as `?from=` and accepted only if it is a `/garage` path; any
  other value falls back to the Garage Board (`lib/draw/return-to.ts`). The
  return is an ordinary navigation, so the destination page runs its usual
  sign-in and permission checks.
- **Storage:** IndexedDB database `sledwerx-free-draw` (`lib/draw/store.ts`),
  with no library. It holds:
  - saved drawings, each with a PNG, a thumbnail, the background and dates;
  - the board in progress.

  Drawings are per device and per browser, not per account. They are not
  removed on sign-out. The app asks the browser to keep the storage
  persistent. If the device is full, Free Draw shows a message and deletes
  nothing.
- **Canvas:** the drawing is a transparent layer over a background colour, so
  the eraser and background changes work on their own. Each drawing keeps a
  fixed pixel size: the screen size at creation, sharp on high-density
  screens, capped at about 2.4 megapixels. It is fitted to the screen without
  stretching, so resizing or rotating never distorts it.
- **Strokes:**
  - pointer events with pointer capture, one finger or pen at a time;
  - `touch-action: none` on the board, so drawing never scrolls the page;
  - coalesced events and smoothing for fast, smooth lines;
  - pen pressure where the stylus supports it.
- **Undo/redo:** up to 30 steps, kept as PNG snapshots in memory.
- **Fill:** a scanline flood fill (`lib/draw/fill.ts`) that also covers the
  soft edges of lines.

## Status

- 2026-12-09: built on branch `claude/free-draw-1796851245`.
- 2026-12-10: hands-on testing approved (drawing tools, touchscreen,
  saving and reopening, gallery and PNG downloads, recovery after refresh,
  returning to Garage Mode, existing Garage Board); merged and live.
- Tests:
  - unit tests for fill and the return path;
  - browser test `e2e/free-draw.spec.ts` (desktop and phone).
