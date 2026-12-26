# SledWerx development plan

Approved features that are planned but not built yet, in order. Each one is
designed and its open decisions settled before any implementation starts.

**Permanent acceptance requirements** (every future feature, from 2026-11-30):

1. **Complete touchscreen operation**: everything can be done on the garage
   touchscreen without a physical keyboard or mouse.
2. **Readable from a distance in Garage Mode**: clear typography, with titles
   and task names that stand out from secondary text.

| Order | Feature | Status |
|---|---|---|
| 1 | [Suspension Measurement / Turns](#1-suspension-measurement--turns) | Complete: both PRs merged, production testing passed |
| 2 | [Maintenance Inspection & Replacement Tracking](#2-maintenance-inspection--replacement-tracking) | Complete: PR 1 (Migration 13), PR 2 (interface) and Migration 14 merged and live; all production testing passed |
| 3 | [Universal touchscreen keyboard (Garage Mode)](#3-universal-touchscreen-keyboard-garage-mode) | Complete: merged (#29) and live; 12 of 12 production tests passed |
| 4 | [Suspension setup management](#4-suspension-setup-management) | Complete: Migration 15 (#31) and the interface (#33) merged and live; live acceptance testing passed (16 of 17 run, permissions deferred) |
| 5 | [Snowmobile card photo positioning](#5-snowmobile-card-photo-positioning) | Complete: Migrations 16 and 17, the interface (#37) and zoom-out to 0.25x (#40) live; live acceptance testing approved by the owner |
| 5a | [Snowmobile deletion and restoration](#5a-snowmobile-deletion-and-restoration) | Complete: merged (#41) and live; live acceptance testing passed (5 of 5) |
| 6 | [Card typography and readability](#6-card-typography-and-readability) | Complete: merged (#43) and live; live user acceptance testing approved 2026-12-02 |
| 7 | [Sharing screens](#7-sharing-screens) | **On hold (2026-12-03).** Stage 1 (sharing migration) built and tested on draft PR #50, not merged, not applied; Stage 2 not started |
| 8 | [Remaining deferred features](#8-remaining-deferred-features) | Not started |
| 7a | [Maintenance package templates](#7a-maintenance-package-templates) | **Deployed 2026-12-04; in real-world user testing.** Migration 19 applied to production; database (PR #52) and interface (PR B) merged and live. Bugs, usability issues and changes come from actual use |
| 7b | [Reported issues visibility](#7b-reported-issues-visibility) | Complete: merged (#54) and live 2026-12-07; hands-on testing passed |
| 7c | [Parts Inventory](parts-inventory-plan.md) | **Complete (2026-12-09).** Stage 1 (2026-12-08): Migrations 20 and 21 applied to production; hands-on testing approved and merged. Stage 2 (2026-12-09): Maintenance Board / Garage Board completion inventory (Mark Done, Replaced, Complete Package), issue Parts Needed with availability, shortages and optional deductions, CSV import with condition grouping (no database change); hands-on testing approved and merged |
| 7d | [Parts Fiche, Version 1](parts-fiche-plan.md) | **Complete (2026-12-09).** External manufacturer catalog links (Arctic Cat, Polaris) from the main navigation and from each snowmobile, with year, model and VIN to copy; hands-on testing approved and merged. No paid data, no database change. Native OEM integration is a deferred future enhancement (research kept in the plan) |
| 7e | [Free Draw (Garage Mode)](free-draw-plan.md) | **Complete (2026-12-10).** A drawing board for kids in Garage Mode: pencil, marker, highlighter, eraser, fill, shapes, stamps, undo/redo, backgrounds, one-touch Save, an on-device gallery, PNG download. Drawings are stored only in this browser (IndexedDB); no database change, no cloud storage, no dependencies. Hands-on testing approved and merged |
| 7f | [Trip Checklist](trip-checklist-plan.md) | **Complete (2026-12-23).** Reusable templates and active trip checklists in a new Trip Checklist section, synced across devices, independent of snowmobiles, maintenance and parts, with Finish Checklist (finish, reopen, finished cards sorted last). Migrations 22 and 23 applied and verified in production; hands-on testing approved and merged |
| 7g | [Master Maintenance Templates](master-maintenance-templates-plan.md) | **Complete (2026-12-23).** Task defaults: Library tasks with full board settings and optional shared notes, duplicate task suggestions, package inheritance with an item-level preview, copying settings from a board or package, synchronizing defaults to boards, and adding every task to a snowmobile in one step. A compatibility update (PR #60) shipped first; Migration 24 applied and verified in production; hands-on testing approved and merged |
| 9 | [Mobile applications (iOS first)](#9-mobile-applications-ios-first) | **iOS proof of concept in progress (approved 2026-12-24).** A Capacitor shell that loads mysledwerx.com, strictly as a proof of concept, built in Codemagic for internal TestFlight testing on a draft branch; see [ios-proof-of-concept.md](ios-proof-of-concept.md). **Android proof of concept in progress (approved 2026-12-26)**: the same shell for Google Play internal testing, on a separate draft branch; see [android-proof-of-concept.md](android-proof-of-concept.md). No website, database or Supabase changes. Other mobile assignments not started |

Production context (as of 2026-12-24):
- **Official domain: https://mysledwerx.com (2026-12-24).** The owner
  connected the Name.com domain to Vercel production (DNS and SSL verified),
  set it as the Supabase Site URL, added it to the Supabase Redirect URLs, and
  signed in successfully with existing garage data intact. The code now treats
  mysledwerx.com as the canonical address in production (metadata base URL,
  canonical links, Open Graph, robots.txt and sitemap; `src/lib/site.ts`),
  while previews and local builds keep their own addresses and are not
  crawled. `https://sledwerx.vercel.app` stays available for now (same
  production deployment, canonical links point to mysledwerx.com). Auth emails
  use `{{ .SiteURL }}`, so confirmation and password-reset links open on
  mysledwerx.com. No database change.
- **Branding (2026-12-23, #62):** official SledWerx artwork extracted from
  the vector PDF; primary logo, outlined badge, MYSLEDWERX.COM artwork and the
  snowmobile app icon are live. Visual only.
- **Next approved development direction (2026-12-24): preparing the iOS
  application**, then Android, for real App Store and Google Play
  distribution (see [item 9](#9-mobile-applications-ios-first)). Nothing is
  built and no iOS development has started; implementation waits for the
  owner's approval of the first mobile development assignment. The feature
  development freeze stays in place for unrelated features. This replaces
  the earlier feasibility review's staged web-first plan (installable web app
  with offline support and push, then web subscriptions, then store apps
  with RevenueCat): the app needs an internet connection, has no offline
  mode and no push notifications initially, and launches free and
  invitation-only with no payments.
- Measurement photo uploads are live (`SUSPENSION_PHOTO_UPLOADS=on`,
  Production only). Migrations 1–24 are applied (20: Parts Inventory;
  21: part conditions, shopping list snowmobiles and installed dates;
  22: Trip Checklist; 23: Finish Checklist; 24: task defaults (built-in
  Library package). 22, 23 and 24 were applied in the SQL Editor on
  2026-12-23 with a read-only preflight, a transactional apply and a
  read-only verification).
- Parts Inventory is complete and live: inventory, conditions, locations,
  stock actions, shopping list, parts on order, Log Service integration,
  inventory in the Maintenance Board / Garage Board completion windows,
  issue Parts Needed, and CSV import.
- Maintenance Packages (Item 7a) are live and in real-world user testing.
- Sharing invitations and email delivery are not available in production
  (sharing is on hold; nothing from it is applied).

**Active work (2026-12-04):** one active project and one approval at a time.
Item 7a (maintenance package templates) is deployed and in real-world user
testing; follow-up work is bugs, usability issues and changes reported from
actual use. Item 7 (sharing) is on hold.
- The Migration 8 cleanup runs report-only. Deletion and retention are off and
  are a separate decision; they are not a prerequisite for anything below.
- Parts Inventory (2026-12-09): complete and live (Stages 1 and 2, see
  [the plan](parts-inventory-plan.md)). Parts Fiche Version 1 (external
  catalog links, item 7d) is complete and live; native OEM integration is
  deferred.
- Trip Checklist (item 7f): complete and live (2026-12-23), with Finish
  Checklist.
- Master Maintenance Templates (item 7g): complete and live (2026-12-23),
  in real-world user testing. No further assignment is active; deferred
  enhancements stay on hold until that feedback.
- Mobile applications (item 9, 2026-12-24): approved direction, iOS first.
  Planning only until the first mobile development assignment is approved.
- Free Draw (item 7e): complete and live (2026-12-10). Quick Part Number
  Lookup and Barcode/QR Scanning (research on branch
  `claude/lookup-scan-research-1796849735`) are paused until their
  requirements are approved.

**Known issues (for later investigation):**
- The browser test "comparing configurations shows numbers, active status,
  equipment, differences and evaluations" (`e2e/suspension.spec.ts`) fails
  intermittently with "The active configuration was changed by someone else"
  when saving Quick Tune adjustments. Seen locally on 2026-12-07 on `main`
  (1 of 6 runs) and on the issues visibility branch; unrelated to that change.
  Not investigated yet.

---

## 1. Suspension Measurement / Turns

### Approved requirements

1. **Input methods per suspension setting:** Measurement only (inches), Turns
   only, or both. At least one is required. For settings with both, Quick
   Tune has a Measurement / Turns selector, Measurement by default.
2. **Turns are adjustments,** not totals from a reference point: +2 tightens
   two turns, −1 loosens one, +0.5 tightens half a turn. Successive
   adjustments add up (+2, +1, −0.5 = +2.5). Each adjustment creates a new
   numbered Trail, and each one stays visible in History. If the total returns
   to 0, the measurement stays blank and Measurement Needed stays on.
3. **Actual measurements:** while turns are outstanding the measurement is
   blank. Entering the physical measurement later updates the same Trail
   (no new Trail number), replaces the displayed turns with the measurement,
   clears Measurement Needed, keeps the turns history, and leaves Photo Needed
   on until a new photo is uploaded. A current measurement and current turns
   are never shown together.
4. **Automatic reminders (settings with both methods):** entering turns sets
   Measurement Needed and Photo Needed, with no configuration. They are
   independent: a measurement clears Measurement Needed only; one newly
   uploaded photo clears Photo Needed (a second photo stays optional). Any
   turns adjustment, including a fraction, marks earlier photos as outdated.
5. **Measurement photos:** a new Trail carries earlier photos forward for
   reference, labelled outdated / Previous Trail Photos when turns changed
   that setting, and never counted as newly captured. One new photo clears
   Photo Needed for that Trail only. Adding, replacing or removing photos
   never creates a Trail. Older Trails keep their own photos and reminders.
   The two-photo limit and all security controls stay as they are.
6. **Trails:** each real adjustment creates a numbered Trail. Unchanged
   settings carry forward, including cumulative turns and outstanding
   reminders. Activating an older Trail restores its configuration and
   reminders. Documenting a measurement or uploading a photo updates only
   that Trail and never recalculates or overwrites newer Trails.
7. **Reminder visibility:** beside the setting in Quick Tune, in a summary at
   the top of the Suspension page, and on the snowmobile dashboard (Active
   Trail only; switching Trails updates it immediately). Inactive Trails keep
   their own reminder status in History.
8. **Preserve everything existing:** Quick Tune and Save Adjustments, Trail
   numbering and activation, History and evaluations, skis and carbides,
   measurement photos and the two-photo limit, existing measurements, and the
   PR #20 Quick Tune timing fixes. No existing data is lost.

### Design decisions (all final)

| # | Decision |
|---|---|
| 1 | "Task" means an individual suspension setting (not a maintenance task). Measurement only / Turns only / Both is chosen when creating or editing a setting; existing settings default to Measurement only. |
| 2 | No "Not needed" dismiss: Photo Needed is cleared only by uploading one new photo for that setting on that Trail (can be added later if needed). |
| 3 | Units stay customizable and existing units are preserved; inches is the default only when no unit is set (editable). Turns always display as turns, independent of the unit; Turns only settings show no measurement unit. No conversions or data changes. |
| 4 | Each − / + tap is ±0.5 turns (no per-setting step option); typed amounts up to two decimals; signed adjustments and cumulative totals are displayed; 0 means no change and creates no adjustment; a single adjustment beyond ±20 turns asks for confirmation but is allowed; no limit on the cumulative total. |
| 5 | While Measurement Needed is on, entering a measurement in Quick Tune (same row, existing Measurement / Turns selector; no separate form, popup or navigation) and tapping Record Measurement documents the active Trail without a new Trail: clears Measurement Needed, keeps Photo Needed until a new photo, keeps all turns adjustments in History. A documented measurement can be corrected on the same Trail, keeping the correction history. Later physical adjustments create a new Trail as normal. |
| 6 | (a) Any value change in a save (Measurement mode or turns) marks that setting's carried-forward photos outdated; ordinary measurement changes raise no Photo Needed; unchanged settings keep their photo status. (b) Photo Needed is derived: on while a turns-flagged Trail has no active new (non-inherited) photo for that setting. Removing the last qualifying photo reactivates it; restoring or replacing clears it; with two new photos, removing one keeps it cleared. All photo statuses and reminders are per setting and per Trail. |
| 7 | Reminders on both the snowmobile page (each setting needing a measurement or photo listed) and the Garage Board including the wall display (compact counts that don't enlarge the card; selecting them opens that snowmobile's Suspension page). Active Trail only; switching Trails updates them immediately. Reuse the shared `SuspensionSummary` component and active-Trail query. |
| 8 | Quick Tune is the interface for turns and Record Measurement, and stays fully usable in Garage Mode and on the wall touchscreen. Record adjustment is unchanged wherever applicable; Turns only settings and Both settings with outstanding turns are read-only there, with a direct link to Quick Tune. Recording a measurement on an older Trail requires activating it first; newer Trails are never affected. |

### Implementation plan (approved: Migration 12, two PRs)

**PR 1: database and the input-method setting.** Detailed scope below.
Migration 12 is applied with the usual SQL Editor process (preflight, trial
with ROLLBACK, apply, read-only verification) **before** PR 1 is merged: it
works with the app as deployed today, and the new settings form saves the
input method, which needs the column.

**PR 2: interface.**
- Quick Tune: Measurement / Turns selector on Both settings (Measurement by
  default), signed turns control (±0.5 taps, typed to two decimals, ±20
  confirmation), cumulative turns shown instead of a blank measurement, Record
  Measurement on the same row, reminder badges per setting, outdated labels in
  the photo dialog. Wall keyboard: the turns field gets the ± key
  (`data-allow-negative`); large touch targets as today.
- Record adjustment: read-only rows plus a Quick Tune link (decision 8).
- History / View / Compare: each turns adjustment, measurement records and
  corrections, per-Trail reminder status; disliked warnings and compare
  include cumulative turns and documented measurements.
- Reminder summaries: top of the Suspension page, snowmobile page (per
  setting) and Garage Board / wall display (counts), via `SuspensionSummary`.
- Docs: Decision 10, runbook B9 and the `photo-flag.ts` comment brought up to
  date (photo uploads no longer wait for cleanup deletion).
- Photo Needed is hidden only if `SUSPENSION_PHOTO_UPLOADS` is ever switched
  off again; Measurement Needed always shows.
- Tested end to end on Photo Test.

### PR 1 scope

Migration 12 (`supabase/migrations/2026112…_suspension_turns.sql`), additive:
- `suspension_settings.input_methods`: `measurement` | `turns` | `both`, not
  null, default `measurement` (every existing setting).
- `suspension_turn_adjustments`: one row per turns adjustment (Trail,
  setting, signed amount with two decimals, never 0), written only by the save
  function, never changed.
- `suspension_trail_settings`: one row per Trail per turns-tracked setting:
  cumulative turns, documented measurement, Measurement Needed, and whether
  that Trail requires a new photo. Created only for settings with turns
  history, so existing Trails need no backfill.
- `suspension_measurement_records`: each Record Measurement and correction
  (value, who, when), never changed; the latest one is the Trail's measurement.
- `sled_measurement_photos.outdated` (default false), set when a photo is
  carried forward for a setting that changed in that save, or was already
  outdated.
- `save_suspension_configuration` re-created with a turns parameter (setting
  → signed amount). It refuses a value and turns for the same setting, turns
  on a Measurement only setting, and 0. Turned settings: cumulative = base
  cumulative (or 0 after a documented measurement) + amount, value blank,
  Measurement Needed on (Both only), new photo required (Both only). Other
  turns-tracked settings copy forward; a photo requirement carries forward
  only while unmet on the base Trail.
- `record_suspension_measurement(trail, setting, value)`: active Trail only,
  Turns-capable settings with Measurement; adds a record, clears Measurement
  Needed; corrections allowed. Never creates a Trail or touches other Trails.
- Read function for the active Trail's reminders (per setting), for PR 2.
- Photo Needed is derived from active photos with no `carried_from_id`, so
  add, replace, remove and restore need no change.
- Changing input methods: a setting can't lose Turns while its active Trail
  shows turns instead of a measurement (record the measurement first).
  Turns only settings are never locked in: switch to Both, record the
  measurement, then switch to Measurement only; the turns history is kept.
- Found while testing: a Trail can inherit two outdated photos, filling both
  slots, and mechanics can add but not remove photos. A new photo therefore
  takes the place of an outdated inherited one when both slots are full
  (only that Trail's reference copy; the earlier Trail keeps its photo).
- Row Level Security as before (view by sled permission; writes only through
  the functions); no anonymous access; registered with the Migration 8
  cleanup like Migration 10. Rollback script and rollback test.
- Tests: pgTAP `017_suspension_turns`, rollback test in CI, generated types.

App:
- Settings editor: Measurement only / Turns only / Both when creating or
  editing a setting (at least one). Unit is pre-filled with "in" when blank
  for measurement-capable settings and hidden for Turns only.
- Until PR 2 ships, Turns only and Both are shown but disabled ("Available
  with Quick Tune Turns"), so no setting can be switched before the interface
  exists. PR 2 enables them.
- Existing Quick Tune, Record adjustment, History and photos behave exactly
  as today. Full CI (unit, pgTAP, rollback tests, e2e).

---

## 2. Maintenance Inspection & Replacement Tracking

Starts after Measurement / Turns. Goal: one maintenance item per component
(no more separate "Belt Check" and "Belt Replacement" tasks), accurately
tracking both component life and inspection intervals.

### Approved requirements

1. One maintenance item can support inspection only, replacement only, or
   both.
2. Inspection and replacement schedules are tracked independently.
3. Recording a check resets only the inspection interval. Recording a
   replacement resets both intervals.
4. Inspection results are **Good** or **Needs Replacement**.
5. Needs Replacement automatically flags the item on the maintenance board
   until a replacement is recorded.
6. One maintenance card shows both schedules and their statuses.
7. Multiple scheduling conditions per schedule; whichever comes first triggers
   the reminder. Options: mileage, time interval, preseason, postseason, every
   season, every mileage update, and every logged ride, where applicable.
   Replacement can also be "as needed".
8. **Quick Check** lists all outstanding inspections on a snowmobile, with an
   individual result for each and a **Mark All as Good** option.
9. Quick Check is offered automatically after a mileage update when
   inspections are due. Completing them stays optional.
10. Existing maintenance tasks can be edited to use the new tracking without
    losing history. No task-merging feature.
11. An inspection record has date, mileage, result and optional notes. Date
    and mileage are filled in automatically and can be edited. No inspection
    photos.
12. Existing replacement documentation keeps working as it does today.
13. Inspection and replacement history are each initialized independently
    from known history, a current tracking baseline, or unknown history.
    Unknown history prompts an initial inspection. Setting a baseline never
    records a replacement that didn't happen.
14. Plain **Checked** and **Replaced** wording; no customizable action names.
15. Checks and replacements can be recorded at any time, due or not.

Principles: keep it simple, preserve existing maintenance functionality, avoid
unnecessary complexity, reuse what exists.

### Design decisions (final)

| # | Decision |
|---|---|
| A | A Check is an ordinary service record (category Inspection) whose items carry an outcome (Good / Needs Replacement). It reuses readings, editing, Recently Deleted, the audit log, permissions and the service history; inspections appear in the history as Inspection records. No new table. |
| B | Preseason, postseason and every season are the existing "once a season, due by a date" schedule with a label: preseason by Dec 1, postseason by Apr 15, every season by a chosen date (all editable). |
| C | **Every Mileage Update** is a scheduling option (due once a reading newer than the last check exists; since Migration 18, once the mileage has gone up since the last check). A mileage update is not a ride: **Every Logged Ride** is added separately once a Ride Log exists. |
| D | Converting an item to inspection only: its earlier completions count as checks with the outcome not recorded. No history is lost. |

PR 2 interface decisions (approved 2026-11-25):

| # | Decision |
|---|---|
| E | Replacement-only items keep their **Done** button, unchanged (many are services, not replacements, such as an oil change). Items that track inspections show **Checked** and **Replaced**. |
| F | Quick Check lists overdue, due and initial-check inspections, included by default, plus inspections **due soon**, shown but set to Skip. |
| G | A check's outcome can be corrected when editing its Inspection service record (Good / Needs Replacement for each checked item). A correction changes that check itself, so Needs Replacement and the board status are recalculated as if it had been recorded correctly. This is different from recording a later Good check, which does not clear Needs Replacement. The edit goes through the existing permissions and is kept in the audit log and the record's "Edited" date. No migration. |

### Implementation plan (approved)

- **Migration 13** (additive; existing schedules and history behave exactly as
  today; applied with the usual five-step SQL Editor process before PR 1 is
  merged):
  - `maintenance_entry_tasks.outcome` (`good` / `needs_replacement`; empty =
    a Replaced / done item as today);
  - `maintenance_plans.tracks` (`replacement` default for every existing
    schedule / `inspection` / `both`); an inspection schedule beside the
    existing (replacement) one: miles, hours, days, once a season, every
    mileage update (mileage readings only; an engine-hours-only reading
    doesn't count); "replace as needed"; season labels; an inspection
    starting point; a "known" or "tracking start" kind for both starting
    points (a tracking start is never shown as a replacement);
  - `save_maintenance_inspection`: one Inspection service record for one or
    many checks (Quick Check), through `save_maintenance_entry`;
  - `maintenance_board` re-created with new columns at the end: last
    checked / replaced, Needs Replacement (derived: a check said so and
    nothing was replaced since; a later Good check does not clear it), each schedule's next due and status
    (whichever condition comes first), initial check needed, miles on the
    component. Replaced resets both schedules; Checked only the inspection one.
- **PR 1:** Migration 13, its rollback and tests, generated types, app
  queries reading the new columns (falling back before Migration 13). No
  visible change.
- **PR 2:** the maintenance card (both schedules, Checked / Replaced), Quick
  Check with Mark All as Good, the offer after a mileage update (Later
  leaves checks outstanding), the schedule dialog (what's tracked, both
  schedules, starting points), Garage Board and wall display chips and Quick
  Check. Replaced keeps the existing Mark Done / service record form.
- Service records have no receipts or photos today; requirement 12 keeps the
  existing documentation unchanged, so none are added.

### Status

- **PR 1** (Migration 13): applied, merged (#24) and tested in production.
- **PR 2** (interface): merged (#25, `bcc54bb`) and deployed to production
  2026-11-25. Production testing: 10 of 10 tests passed; the manual Viewer
  permissions test was skipped. Test records cleaned up afterwards.
- **Migration 14** (#26): applied to production with the five-step process
  (preflight 22/22, rollback trial passed, apply with all checks passed,
  independent verification 34/34 with the 12 baseline values unchanged),
  then merged (`ecd426b`) and deployed 2026-11-25. Production testing: 7 of 7
  live tests passed; test records cleaned up afterwards.
- **Feature complete** (2026-11-25).

### PR 2 implementation notes

- No migration. Uses Migration 13's board columns and
  `save_maintenance_inspection`.
- **Corrections (Decision G)** are two steps: the record edit
  (`update_maintenance_entry`), then an ordinary update of the check's
  `outcome`, under the record's existing permissions, guards and audit log.
  If the second step fails, the form says the other changes were saved and
  offers **Retry check result**, which runs only the correction: the record
  isn't edited again, and a correction already applied changes and logs
  nothing (`supabase/tests/database/019_inspection_corrections.test.sql`,
  `src/app/garage/service-actions.test.ts`).
- **Starting points.** Items that track inspections choose Known / Start
  tracking now / Unknown for each schedule. Replacement-only items keep the
  "Done before SledWerx?" section, now with **Start tracking now**: today's
  date and meters, saved as a tracking start (`replace_baseline_kind =
  tracking`) and shown as "Tracking since …", never as done. No service
  record is created. A saved starting point is kept unless the user changes
  it; "Enter a date instead" restores what was there.
- **Wording.** Inspection only (and Both) items always say "Last checked".
  When a replacement satisfied the check (Replaced resets both schedules;
  Decision D's earlier completions), it adds "satisfied by a replacement"
  ("… before SledWerx" for a replacement starting point).
- Replacement-only items are otherwise unchanged: same card lines, **Done**,
  Select / Done (n).
- Board order: Needs Replacement first, then the more urgent schedule
  (`item_rank`); replacement-only items keep their order.

### Migration 14 (applied to production and merged 2026-11-25, #26)

Every Mileage Update should count a reading recorded after the check
schedule's starting point, even on the same day. Migration 13's board compares
a starting point by date only (it has no time), so a reading entered the same
day as "Start tracking now" (or a same-day known starting point) does not make
the check due until the next day's reading. There is no reliable app-only fix:
the board view decides the status, and moving the date would misstate the
starting point.

Proposed change (additive):
- `maintenance_plans.inspect_baseline_at timestamptz`: when the check's
  starting point was last set. Set by a trigger whenever the starting point
  (date, miles, hours or kind) is set or changed; cleared when it is removed.
  Existing rows stay empty and behave exactly as today.
- `maintenance_board` re-created with the same columns; the only change is
  that the check starting point uses `inspect_baseline_at` as its time, so a
  mileage reading created after it counts (and a same-day starting point set
  after a check counts as the newer one).
- Rollback, pgTAP tests, a rollback test and generated types as usual; applied
  with the five-step SQL Editor process before the app relies on it.
- Approved safeguards (each tested in `020_inspection_baseline_time.test.sql`):
  a mileage reading recorded after the starting point counts, even the same
  day; readings recorded before it don't; hours-only updates don't; unrelated
  edits and re-saves keep the time; existing starting points and history are
  unchanged; completing an inspection resets the requirement. Limited to this
  functionality. PR 2 doesn't depend on it.

---

### Every Mileage Update bug fix (Migration 18, complete)

Found in live acceptance testing on 2026-12-02: checking two Every Mileage
Update items one after the other at the same mileage made the first due
again. Every record saved with a mileage stores its own reading, and the rule
counted any newer reading even at the same mileage. Migration 18 (approved
2026-12-02) makes it count only an actual increase in cumulative mileage; see
`docs/database.md`. Requirements: several items checked at the same mileage
stay checked; saving or editing a record at an unchanged mileage triggers
nothing; a check at a higher mileage stays checked while the others become
due; engine-hours-only updates trigger nothing; other schedules unchanged;
existing snowmobiles corrected automatically; reading history storage
unchanged.

- **Migration 18** (#46): applied to production with the five-step process,
  then merged (`4511b7c`) and deployed 2026-12-02:
  - Step 1 preflight: 20 of 20 checks passed; fresh baseline recorded (17
    migrations; 9 Every Mileage Update items, 5 wrongly due:
    Bogey Wheels, Carbide Check, Nut & Bolt, Slides, Hours Inspection Test,
    each with the same last checked and current mileage).
  - Step 2 rollback trial (PR head `97cc035`): passed; all 16 baseline values
    matched after the rollback. Step 2b (explicit evidence, ending with a
    deliberate error so the SQL Editor shows the result) confirmed all five
    items due -> good and 5 of 9 -> 0 of 9 due; the preflight afterwards
    matched exactly.
  - Step 3 apply: all checks passed; registered once; 0 of 9 due, all nine
    good; every other baseline value and fingerprint unchanged.
  - Step 4 independent verification: 27 of 27 checks passed; all 16 baseline
    values matched the Step 3 confirmation.
  - Step 5: CI passed against current `main` (six checks), merged, main CI
    and the Vercel production deployment passed, production smoke tests
    passed.
  - No data was changed, reading history storage is unchanged, and cleanup
    deletion and retention stay off.
- **Live user acceptance testing: passed and approved 2026-12-02** on
  desktop, mobile and Garage Mode: several Every Mileage Update items checked
  one after the other at the same mileage stay checked, and a higher mileage
  makes the others due. Migration 18 is accepted and complete.
- CI: a manual "Run workflow" trigger was added to the CI workflow (#47) after
  automatic runs were slow to start; see "Running CI manually" in the README.

## 3. Universal touchscreen keyboard (Garage Mode)

Added 2026-11-30 from production testing; ahead of sharing screens. Goal:
operate the entire application on a wall-mounted touchscreen without a
physical keyboard or mouse. One centralized, reusable on-screen keyboard
(text, numbers, decimals, negative numbers and special characters as each
field needs) throughout Garage Mode, without changing normal desktop or
mobile use. Before this, the keyboard existed only in the Garage Board's Wall
Display: 13 of the 15 pages (sign-in, the snowmobile page and its dialogs,
service records, the suspension page, add / edit snowmobile, the library)
had none, password fields were skipped, Quick Tune values and the ride
temperature could not take a minus sign, and there were few special
characters.

Decisions (approved 2026-11-30, as recommended):

| # | Decision |
|---|---|
| 1 | Garage Mode is a setting of the device (this browser), not the account. Turning on Wall display turns it on; it stays on across every page, reloads and sign-out (the sign-in pages included) until turned off on that device. The Keyboard: On / Off switch is per device too. Desktop and phone are unaffected. |
| 2 | Date fields keep the browser's date picker (touch-friendly); in Garage Mode the system touch keyboard (Windows) is kept from popping up over it. |
| 3 | Password fields get the on-screen keyboard, so the wall screen can be signed in again without a physical keyboard. The field stays masked. |

Additional requirements (2026-11-30):
- Garage Mode can be switched on and off from every page, not only the
  Garage Board.
- The keyboard has Select All, left / right cursor keys, a Backspace that
  repeats while held, and is easy to dismiss and to bring back.
- The field being typed in stays visible when the keyboard opens, in long
  forms and in dialogs.
- Keystrokes and field values (passwords included) are never stored or
  logged by the keyboard.

Implementation: one shared keyboard for the whole app (no keyboard code per
screen); fields describe what they take (number, decimal, negative, email,
password, text) and the keyboard picks its layout. No database change.

Status: **complete** (2026-11-30). Merged as `b661dbe`
([#29](https://github.com/RCBAB/SLEDWERX/pull/29)) and deployed to
production; 12 of 12 live tests on the garage touchscreen passed, and test
records were cleaned up afterwards. User guide:
[wall-display.md](wall-display.md).

## 4. Suspension setup management

Added 2026-11-30 from production testing. An initial draft setup that does
not create new Trail revisions until it is explicitly finalized, and the
ability to delete setups and individual Trails.

### Design decisions (approved 2026-11-30, final)

| # | Decision |
|---|---|
| 1 | **Deleting the active Trail** is allowed in one step: the user chooses which remaining Trail becomes active (the newest is preselected, with the usual "skis and carbides installed" check). The last Trail can't be deleted on its own; **Delete setup** does that. |
| 2 | **Trail numbers keep their gaps** and are never reused. After the whole setup is deleted, the next initial setup starts again at Trail 1. A deleted setup can be restored only while the snowmobile has no Trails and no draft. |
| 3 | **Delete setup** removes every Trail, ride evaluation, photo and turns history (to Recently Deleted). It keeps the settings list (names, units, input methods) and the installed skis and carbides. |
| 4 | **Existing snowmobiles:** no automatic conversion of existing Trails and no conversion tool. Users delete Trails or the setup themselves. |

Additional requirements (approved 2026-11-30):

- The initial setup can be finalized with settings left blank.
- Draft progress (values, measurements, notes, skis, carbides and photos) is
  saved on the server, so it continues on any device and after signing out.
- **Save Progress** is clearly distinct from **Finalize Initial Setup**;
  finalizing needs an explicit confirmation.
- Restoring a deleted individual Trail never changes the active Trail.
- Deleting a Trail never changes the values, cumulative turns, measurements
  or inherited photos of later Trails.
- Cleanup protections keep every photo still referenced by a surviving
  Trail, including after a future permanent deletion of the Trail it came
  from.
- Complete touchscreen operation and prominent, readable card titles and
  controls (permanent acceptance requirements).

### Implementation plan

- **Migration 15** (`20261130090000_suspension_setup_management.sql`, PR
  #31; applied with the usual five-step SQL Editor process before the
  interface PR): the draft (`suspension_revisions.is_draft`, no Trail number
  until finalized), `save_suspension_draft`, `finalize_suspension_draft`,
  `delete_suspension_trail`, `delete_suspension_setup`, the restore rules and
  numbering above. No existing data changes; existing Trails stay finalized.
  Details: [database.md](database.md#suspension-setup-management-migration-15).
- **Interface PR** (#33, merged and deployed): the initial setup screen (Save Progress /
  Finalize Initial Setup), Delete Trail with the next-active choice, Delete
  setup, and the Recently Deleted entries.

Technical note (found while building Migration 15): restoring a deleted
setup is refused while a **newer** setup (created after it was deleted) has
Trails, while their Trail numbers would clash, or while a draft exists. This
is Decision 2 applied to setups deleted with the new Delete setup. Older
snowmobiles that already have several setups from before Migration 15 (the
earlier "new setup" option) keep restoring their older deleted setups as
today; a strict "no Trails at all" rule would have broken that existing
behaviour.

### Status

- **Migration 15** (#31): applied to production with the five-step process,
  then merged (`0003cb0`) and deployed 2026-11-30:
  - Step 1 preflight: 30 of 30 checks passed, baseline recorded.
  - Step 2 rollback trial (PR head `4d4ad92`): passed; all 20 values,
    including the 14 baseline values and 3 data fingerprints, matched.
  - Step 3 apply: all checks passed; registered once; counter 3 setups /
    total 16; fingerprints unchanged.
  - Step 4 independent verification: 55 of 55 checks passed; each setup's
    counter equals its highest Trail number (6, 6, 4).
  - Step 5: merged at the approved head; main CI and the Vercel production
    deployment passed; production smoke tests passed.
  - Live regression tests: 9 of 9 passed (existing data, Trail history, new
    Trail numbering, switching Trails, turns and measurements, measurement
    photos, ride evaluations with delete and restore, Garage Board and wall
    display, Garage Mode keyboard). The viewer permissions test is deferred
    until garage sharing exists.
  - Cleanup deletion and retention stay off.

  Before any production step, an independent review of the Step 2 trial
  found two issues, both fixed:
  - a number could be given again after its Trail was permanently removed
    by the cleanup: each setup now keeps its highest number given;
  - three functions read the Trail before taking the snowmobile's lock, so a
    device that waited could act on what it read before (for example, make a
    Trail active that another device had just deleted): they now read it
    again under the lock, and deleting or restoring a Trail or a setup takes
    the same lock. Regression tests: `021` and
    `scripts/test-suspension-concurrency.sh` (two real sessions).
- **Interface PR** (#33; Migration 15's functions only, no migration):
  approved, squash-merged at the approved head (`57f92fd`) and deployed
  2026-11-30; main CI, the Vercel production deployment and production
  smoke tests passed.
  - Live acceptance testing (2026-11-30): 16 of 17 tests run, all passed:
    initial setup states, Save Progress, skis and carbides and photos on the
    draft, no Trail before finalizing (map, snowmobile page, Garage Board),
    two devices with the stale-save refusal, Finalize with confirmation,
    Turns only settings, deleting a non-active and the active Trail (with
    the replacement and equipment check), the only-Trail case, numbering
    gaps, restoring a Trail without changing the active one, deleting the
    whole setup (settings, units, input methods and skis and carbides kept),
    starting over at Trail 1 with the old setup's restore refused and then
    allowed, discarding and restoring a draft, and Garage Mode touchscreen
    operation. The mechanic and viewer permissions test is deferred until
    garage sharing exists.
  - Cleanup deletion and retention stay off.
- **Feature complete** (2026-11-30).
  - Initial setup panel at the top of the Suspension page while there are no
    Trails; Quick Tune saves into the draft with **Save Progress**;
    **Finalize Initial Setup…** asks for confirmation and makes Trail 1;
    skis and carbides and measurement photos on the draft; **Discard initial
    setup…**.
  - Trail 1 comes only from finalizing: the Suspension Map, the snowmobile
    page and the Garage Board offer no adjustment before it, and the server
    action refuses one.
  - **Accepted limitation (approved 2026-11-30):** the database itself
    still accepts a first Trail saved directly with
    `save_suspension_configuration` while no draft exists (Migration 15 as
    approved). The application and server-side enforcement are sufficient
    for the current scope; no migration was added. Recorded in
    [suspension-tuning.md](suspension-tuning.md#known-limitations).
  - **Delete** on each Trail (owners and editors), with the next-active
    choice and equipment check for the active Trail and the "only Trail"
    explanation; **Start over → Delete suspension setup…** with what is
    removed and kept.
  - Recently Deleted lists Trails, drafts and whole setups (with their
    Trails); restore messages come from the database.
  - Tests: `setup-management.test.ts`, `e2e/suspension-setup.spec.ts`;
    existing browser tests now finish the initial setup before Trail 2.

## 5. Snowmobile card photo positioning

Added 2026-11-30 from production testing. Positioning, zooming and resizing
the snowmobile photo on its cards.

### Approved requirements (2026-11-30 / 12-01)

- Reposition the snowmobile photo within its cards, zoom in and out, Fit or
  Fill, and reset to the original framing.
- The framing is saved with the snowmobile (across devices and sessions).
- The uploaded image is never changed; no additional image files, no image
  processing, and no separate framing per card location.
- Card dimensions stay the same whatever the photo's dimensions.
- Framing is available while adding a snowmobile, not only afterwards.
- Existing photos keep their current appearance.
- Positioning works consistently in all three card shapes (16:10, 16:7 and
  21:9).
- Fill never exposes empty space, however far the photo is dragged.
- Cancelling an adjustment leaves the saved framing unchanged.
- Desktop, phone and the garage touchscreen (no physical keyboard or mouse
  needed); permanent acceptance requirements apply.

Where photos appear (all through `SledPhoto`): My Snowmobiles cards
(16:10), Garage Board cards (16:7; Wall Display 21:9), the snowmobile page
header (16:10) and the photo preview in Add / Edit snowmobile (16:10).

### Design decisions (approved 2026-12-01, final)

| # | Decision |
|---|---|
| 1 | **Migration 16**: the framing is stored on the snowmobile: `photo_fit` (fill / fit, default fill), `photo_focus_x` and `photo_focus_y` (0–100 %, default 50) and `photo_zoom` (1–3, default 1). Additive; every existing snowmobile keeps today's centred Fill at 1×. Saved like any edit of the snowmobile (version check, audit history). |
| 2 | **One framing for every card shape**: a focal point and zoom, applied with CSS (`object-position` and a scale anchored at the focal point, which never exposes empty space in Fill), previewed in all three shapes while adjusting. |
| 3 | **A new photo resets the framing**: replacing or removing the photo returns it to the default (enforced by the database). |
| 4 | **Owners and editors** adjust the framing, as for the snowmobile's details and photo. |
| 5 | **Fit** shows the whole photo on the existing dark placeholder background (no blurred copy). |

Revision after live acceptance Test 2 (approved 2026-12-01): the minimum
1.0x (the photo covering the card) was too tight for real photos. The
requirement that Fill never shows empty space is replaced by:

| # | Decision |
|---|---|
| 6 | **Migration 17**: the zoom range becomes **0.25–3.0** (was 1–3). Nothing else in the table changes; every existing value stays valid. |
| 7 | **Custom and Fit**: Fill is renamed **Custom** in the interface (position and zoom in or out); the stored value stays `fill`, so no data changes. Fit still shows the whole photo. |
| 8 | **Rollback** of Migration 17 refuses while any saved framing uses a zoom below 1.0x (fix forward instead). |
| 9 | **Two PRs**: Migration 17 first (five-step process), then the interface. |

Additional requirements: smooth zoom across the whole range; repositioning
below 1.0x; uncovered areas use the existing dark card background; the photo
can't be dragged entirely out of view (below 1.0x it stays within the card);
unadjusted photos keep their appearance; Reset returns to centred 1.0x;
the three previews stay accurate; a save refused by the database shows the
right message (not always "Add a photo before adjusting it").

### Implementation plan (approved)

- **Migration 16** (`20261201090000_sled_photo_framing.sql`), its own draft
  PR, applied with the five-step SQL Editor process: the four columns with
  their ranges, a check that a snowmobile without a photo has the default
  framing, and a trigger that resets the framing whenever the photo changes.
  The framing of a new or replaced photo is saved in its own update right
  after the photo is attached (Add snowmobile: create, upload, attach, then
  framing). Rollback script and rollback test.
- **Interface PR** (after Migration 16): **Adjust photo** on the snowmobile
  page and in Add / Edit snowmobile: drag (mouse or finger) to reposition,
  pinch or wheel and − / + / slider to zoom, nudge buttons, Fill / Fit,
  Reset, Save / Cancel, with live previews of the three card shapes; every
  photo location applies the framing.

### Status

Complete: the owner tested and approved photo repositioning and the
zoom-out to 0.25x (#40) in live acceptance testing.

- **Migration 16** (#35): applied to production with the five-step process,
  then merged (`e05b0dc`) and deployed 2026-12-01:
  - Step 1 preflight: 31 of 31 checks passed; baseline recorded (6
    snowmobiles, 3 with photos, 3 photo files, 9 snowmobile audit entries,
    19 live Trails, Trail counter 5 / 22).
  - Step 2 rollback trial (PR head `e73f92f`): passed; all 16 values matched
    the baseline.
  - Step 3 apply: all checks passed; registered once; 6 of 6 snowmobiles with
    the default framing; snowmobile and suspension fingerprints unchanged.
  - Step 4 independent verification: 56 of 56 checks passed.
  - Step 5: merged at the approved head; main CI, the Vercel production
    deployment and production smoke tests passed.
  - Cleanup deletion and retention stay off.
- **Interface PR** (#37, merged `25629f6` and deployed; live acceptance
  testing approved; Migration 16's columns only, no migration):
  - One shared photo component (`SledPhoto`) applies the framing on My
    Snowmobiles, the Garage Board (cards and Wall Display), the snowmobile
    page and the Add / Edit preview; unadjusted photos look exactly as
    before.
  - **Adjust photo** (owners and editors) on the snowmobile page (saved at
    once), in Edit snowmobile and while adding a snowmobile (saved with the
    form: the photo is attached first, then its framing). Drag (mouse or
    finger), pinch, mouse wheel, slider and − / + to zoom, Fill / Fit, Reset,
    Save / Cancel, and live previews in the three card shapes. Save and
    Cancel stay in view at the bottom of the dialog.
  - Choosing a different photo starts it at the original framing (as the
    database does); stale saves are refused by the existing version check.
  - Tests: `src/lib/sleds/framing.test.ts` (including a geometric check that
    Fill never shows empty space in any card shape) and
    `e2e/photo-framing.spec.ts`.
- **Migration 17** (#38): applied to production with the five-step process,
  then merged (`9cd2dcb`) and deployed 2026-12-01:
  - Step 1 preflight: 30 of 30 checks passed; fresh baseline recorded (6
    snowmobiles, 3 with photos, 3 photo files; framing 4 default / 1 adjusted
    Fill / 1 Fit, zoom 1.00 to 1.00; 11 snowmobile audit entries; 19 live
    Trails, Trail counter 5 / 22; 16 migrations).
  - Step 2 rollback trial (PR head `e63389f`): passed; zooms 0.25, 0.50,
    0.99, 1.00 and 3.00 accepted, 0.24 and 3.01 refused; no-photo rule,
    photo-replacement reset, permissions and stale-save protection intact;
    all 19 values matched after the rollback.
  - Step 3 apply: all checks passed; zoom check 0.25–3 validated; registered
    once; every saved framing and fingerprint unchanged (17 migrations).
  - Step 4 independent verification: 47 of 47 checks passed.
  - Step 5: merged at the approved head; main CI, the Vercel production
    deployment and production smoke tests passed.
  - The app still saves 1.0x and above until the zoom-out interface PR.
    Cleanup deletion and retention stay off.
- **Zoom-out interface PR** (#40, merged `b49eb58` and deployed 2026-12-01;
  live acceptance testing approved; Migration 17's range, no migration):
  Fill is renamed **Custom** (stored value `fill`); zoom 0.25x–3x
  by slider (1× marked; it snaps to 1.0x), − / +, mouse wheel and pinch.
  Below 1.0x the photo is drawn at its real shape, smaller than at 1.0x by
  the zoom, on the card's dark background, and can be dragged to the card's
  edges but never out of view (the focal point stays 0–100 %). 1.0x and above
  are drawn exactly as before. One shared component draws the photo
  everywhere (the editor's frame and previews, My Snowmobiles, the Garage
  Board, the Wall Display, the snowmobile page and Add / Edit). A save the
  database refuses for an out-of-range framing now says so (not "Add a
  photo").

## 5a. Snowmobile deletion and restoration

Added 2026-12-01, when live testing found no way to delete a whole
snowmobile. The database has supported it since Migration 1 (owner-only
soft delete and restore, a 30-day recovery period, deleted snowmobiles
read-only and hidden from every view and from shared users); only the
interface was missing. No migration, storage or cleanup change.

### Approved requirements

- A red outlined **Delete snowmobile** button in its own section at the
  bottom of Edit details, separated from Save changes; owner only.
- A confirmation naming the snowmobile (year, manufacturer, model and
  nickname) and explaining what happens.
- After deleting, back to My Snowmobiles with a confirmation.
- A collapsible **Recently Deleted** section at the bottom of My Snowmobiles,
  only for the owner and only when there is one: photo, identification,
  deletion date, days left and **Restore**.
- Restore brings back the whole history; records deleted on their own stay
  deleted; shared access stays suspended.
- The existing 30-day recovery period stays, and the app says clearly that
  restoring isn't possible after it, even while automated cleanup is off.
- Existing owner-only permissions and version checks for both.
- Desktop, mobile and the Garage Mode touchscreen.

### Status

Complete: merged (#41, `9b285a4`) and deployed 2026-12-01; live acceptance
testing passed 2026-12-02 (5 of 5):

1. The Delete snowmobile button is available.
2. Deletion and Recently Deleted.
3. Removal from the Garage Board cards, Compact and the Wall Display.
4. Restoration and the return to every active garage view.
5. Deletion and restoration on the Garage Mode touchscreen.

- Delete (`deleteSled`) and Restore (`restoreSled`) update `sleds.deleted_at`
  with the row version; the database enforces the owner-only rule, the
  30-day period and the version check. A delete or restore that matches
  nothing (done on another device) says the snowmobile was changed
  somewhere else.
- After 30 days the row says "Can no longer be restored", with no Restore
  button; the database refuses it too. Nothing is permanently deleted from
  the app; with cleanup off, an expired snowmobile stays in the database.
- With `cacheComponents`, the Edit details page stays alive (hidden) after
  navigating, so the confirmation closes before the app leaves the page; a
  dialog left open there blocked the next page (caught by the e2e tests).
- Tests: `e2e/sled-delete.spec.ts` (history fingerprinted before deleting,
  while deleted and after restoring, across maintenance, mileage,
  suspension, issues, photo and framing; every active view; suspended
  sharing; editors, mechanics and viewers; stale pages; an expired period;
  Garage Mode by touch), `src/lib/sleds/errors.test.ts` and
  `src/lib/sleds/format.test.ts`.
- Sharing: restoring never reactivates anyone. A screen to reactivate a
  suspended share belongs to the sharing screens (item 7).

## 6. Card typography and readability

Added 2026-11-30 from production testing: task names such as "Grease" on
maintenance cards were too small to read, especially from a distance on the
garage touchscreen.

Goal: card titles and task names are noticeably larger and bolder than the
secondary information and status lines beneath them, everywhere in the app,
through one set of reusable typography standards rather than screen-by-screen
styling. Sizes suit desktop, mobile, compact views and Garage Mode, without
making cards noticeably bigger or causing text to overflow.

Applies to: Maintenance Board items, Garage Board cards and their compact
table, snowmobile dashboards, suspension cards, issue cards, service history
records, the task and package library, and other card-style lists. (There
are no project cards in the app today; the standards would cover them if
added.)

Found in the current app (for planning):
- Maintenance Board item names are the default size (16 px, semibold), only
  slightly larger than the bold, coloured 14 px status line under them, so
  the status competes with the name.
- Garage Board task names are 16 px (18 px on the wall display), with
  status lines at 14-16 px; in the compact table, names and statuses are the
  same size (14 px).
- Issue titles and service record titles are 16 px semibold; library task
  names 16 px medium; task lines in the service form 14 px.
- Suspension configuration names already use the large display style; the
  suspension summary on cards uses 14 px text.
- Sizes are set one by one on each screen (with separate "large" variants
  for the wall display), so there is no shared standard to change in one
  place.

### Status

Complete: live user acceptance testing across all devices approved by the
owner on 2026-12-02; no further readability changes needed now. The first
pass was merged (#43, `f6773e1`) and deployed 2026-12-02: GitHub CI passed (196
browser tests, 0 failed), main CI and the Vercel production deployment
passed, and the production smoke tests passed (the brighter secondary text
and 16 px labels are live). Before merging, the full browser suite passed
against a freshly reset local Supabase stack.

First pass (2026-12-02):

- Shared `card-title` and `card-detail` styles (`globals.css`): task and
  card names 18 px bold, 20 px in Garage Mode, 22 px on the Wall Display;
  status and detail lines 14 px, 15 px and 16 px. Used on the Garage Board
  (Cards and Compact), the Maintenance Board and inspection items, issues,
  service history and the service form's task list, the Tasks & packages
  library, suspension summaries and configurations, and My Snowmobiles
  cards, in place of sizes set screen by screen.
- Brighter secondary (muted) text and placeholders across the app; form
  labels 16 px; buttons grow instead of clipping when a label wraps.
- Touch targets of at least 44 px for navigation, Sign out, the Garage Mode
  and Keyboard toggles, the layout buttons and the Maintenance Board's icon
  buttons, with visible keyboard focus.
- Compact rows stack by the card's own width (container queries), also
  when the Wall Display shows two cards side by side; tablets get more room
  (narrower sidebar, two snowmobile cards per row below 1280 px).
- Compact as a table: Done, Checked and Replaced labels never wrap; headers,
  status and short next-due values stay on one line; only long task names
  wrap (between words). The first version of the pass let the table squeeze
  these until "Done" broke mid-word; found in review screenshots and fixed.
- Tests: `e2e/garage-board.spec.ts` checks Cards and Compact, normal and
  Wall Display, at 320, 768, 1024, 1440 and 1920 px with a long task name:
  sizes, touch targets, no sideways scrolling, no word split across lines,
  one-line Done labels, and (as a table) one-line headers, status and next
  due. `e2e/public.spec.ts` checks the sign-in form on a 320 px phone.
- Two test-only fixes in the suspension specs (no application change): the
  "delete Trails" and "activating older configurations" tests now wait for
  the page to show the updated Trail list or active Trail before the next
  step. Both had read the page before its refresh landed (the app was
  correct each time).
- No database, storage or cleanup changes; snowmobile photo framing is
  unchanged (its tests pass).

## 7. Sharing screens

Invite people to a snowmobile, change their role and remove access. The
roles, permissions and invitation functions already exist in the database;
the app has no screens for them yet.

**On hold since 2026-12-03** by the owner's decision; Item 7a is the only
active priority. All work is kept on branch `claude/sharing-migration-19`
(draft PR #50, unmerged): the sharing migration (garage sharing, effective
roles, the invitation switch, 30-day invitations, `audit_log.actor_role`),
its rollback and tests (all six CI checks passed on `de2cbf2`), and the
drafted Step 1 preflight. It has not been applied to production. Sharing
invitations, email delivery, cleanup deletion and retention stay off. The
exact stopping point and the changes required on resume are in
`docs/on-hold/sharing.md` on that branch.

## 7a. Maintenance package templates

Requested 2026-12-03 from live testing. **Plan and decisions approved
2026-12-03. Migration 19 applied to production 2026-12-04. Database (PR #52)
and interface (PR B) merged and deployed 2026-12-04 after hands-on testing on
a preview; now in real-world user testing.** Implementation plan (Migration 19):
[maintenance-packages-plan.md](maintenance-packages-plan.md).

Packages become reusable, fully configured maintenance templates: each task in
a package carries the same schedule settings as adding that task to a
snowmobile's Maintenance Board; a whole package (or some of its tasks) can be
applied to one or several snowmobiles in one step; and snowmobiles set up from
a package can later be **synchronized** with it, optionally and selectively.

### What exists today

| Area | Today |
|---|---|
| Library tasks | `maintenance_tasks` (owner library, or one snowmobile's own tasks). Reused across the owner's snowmobiles. |
| Packages | `maintenance_packages` (name, notes) and `maintenance_package_tasks` (task, position; one row per task per package). Private to the owner; created, renamed, deleted and reordered in the Library. |
| What a package does | **Complete package** on the Maintenance Board / Garage Board: tick the tasks done and save one service record. A package holds **no schedule settings** and cannot be added to a board. |
| Board items | `maintenance_plans`: one active item per snowmobile and task (unique index). The Add / Edit schedule form has every setting: what is tracked (replacement, inspection, both); replacement by miles, engine hours, days/months/years, season (season / pre-season / post-season and date), as needed; inspection by miles, engine hours, time, season, **Every Mileage Update**; starting points for each (start tracking now, or known date / miles / hours); paused; notes. Added one task at a time (`addToBoard`). |
| Records | Service records, checks and readings are separate from board items; removing or changing a board item never changes them. |

### What is missing

1. Schedule settings on package items (none stored today).
2. Applying a package, or selected tasks, to a board.
3. Applying to several snowmobiles at once.
4. Duplicate detection beyond the database refusing a second active item.
5. Duplicating a package; editing item settings.
6. Starting points in bulk, with per-task / per-snowmobile overrides.
7. Knowing which package a board item came from, and synchronizing it with
   later package changes.

### Approved decisions (2026-12-03)

1. **Owner only.** Creating, editing, duplicating, applying and synchronizing
   packages is limited to the snowmobile's owner, enforced in the database.
   Editors of a shared snowmobile keep adding and editing tasks individually.
2. **Tasks already on the board are skipped by default**, with the option to
   selectively update their settings (per snowmobile and task).
3. **Source package and synchronization status** are shown in the
   **expandable task details** on the Maintenance Board, not on the board
   itself, to keep it uncluttered.
4. **Previously deleted tasks** (in Recently Deleted) offer restoration, with
   three choices: **restore with their previous settings**, **restore with the
   package settings**, or **skip**.
5. **Optional synchronization is part of Item 7a** (previously approved), not
   only a source label for display.

### Design

- **Template settings on package items.** `maintenance_package_tasks` gains
  the board's *schedule* columns, with exactly the same checks as
  `maintenance_plans`: tracks, replacement interval (mi / hours / days),
  season kind and date, as needed, inspection interval (mi / hours / days),
  inspection season, Every Mileage Update, paused, notes. **Starting points
  are not stored in the template** (they belong to a snowmobile); they are
  chosen when applying. An item with no settings stays valid (today's
  packages keep working as plain checklists, and Complete package is
  unchanged). Each package item keeps a settings version that increases when
  its settings change.
- **One settings form.** The package item editor reuses the board's schedule
  form and validation, so both always offer the same options (full
  touchscreen operation; readable from a distance in Garage Mode).
- **Source link on board items.** `maintenance_plans` gains the source
  package and package item, the package settings version last applied, and a
  copy of the package settings as last applied. Comparing them with the
  item's current settings tells whether the item was **individually
  customized** afterwards, and comparing versions tells whether the package
  has changed since (**out of date**). Items added individually have no
  source. Removing the package keeps the items and shows the source as
  removed.
- **Apply.** One database function (planned name
  `apply_maintenance_package`) creates the board items in **one
  transaction**: all or nothing, as the signed-in owner, so row-level
  security, audit and every existing check apply. A **preview** function shows,
  per snowmobile and task, what will happen before anything is saved.
- **Several snowmobiles.** Pick snowmobiles (any of the owner's garages); the
  preview lists each one separately.
- **Duplicate detection** (per snowmobile, in the preview):
  - the same task is already on the board → **skip** (default), or **update
    its settings** when chosen (its starting point and history are kept);
  - a task with the same name (any letter case) is on the board → flagged,
    skipped by default;
  - the task was removed and is in Recently Deleted → **restore with previous
    settings**, **restore with package settings**, or **skip**.
- **Starting points.** One choice for everything (start tracking now, or a
  known date with miles / hours), with overrides per snowmobile and per task.
  "Start tracking now" uses each snowmobile's own current mileage and hours.
- **Independent after applying.** Applied items are ordinary board items:
  editing, pausing or removing them changes only that snowmobile. Package
  edits never change boards on their own; only an explicit synchronization
  does.
- **Duplicate and edit packages.** "Duplicate" copies the package and every
  item's settings under a new name; editing settings is per item.

### Synchronization (optional, owner only)

Run from the package ("Synchronize snowmobiles") after editing it. Nothing
changes until the owner confirms the preview.

- **Selection.** Choose individual snowmobiles, and individual tasks on each;
  only items applied from this package are offered, out-of-date ones
  preselected.
- **Preview: existing versus proposed settings,** side by side per snowmobile
  and task, listing only the settings that would change.
- **Customized settings warning.** Items whose settings were changed on the
  snowmobile after the package was applied are flagged, with the customized
  values shown, and are **not selected by default**; synchronizing them
  replaces the customization only when the owner selects them.
- **Preservation.** Synchronization changes schedule settings only. Service
  records, checks, readings, maintenance history and **starting points** are
  never changed.
- **Due statuses are recalculated** from the new settings and the existing
  history and starting points, as when a schedule is edited today.
- **Never deletes tasks.** A task removed from the package is reported as "no
  longer in the package" and left on the board; the owner can remove it
  individually. A task added to the package is offered as a new item, with
  the same duplicate and Recently Deleted choices as Apply.
- **Audit history.** Every change is an ordinary update of the board item, so
  it is recorded in the audit history (with the actor, the time and the
  changed fields), and the item's synchronization fields record the package
  version applied. (Permission levels in the audit history arrive with
  sharing; package actions are owner only.)
- One transaction: all selected changes are saved, or none are.

### Preservation (apply and synchronize)

Applying only inserts new board items, restores chosen Recently Deleted items,
or, when chosen, updates settings of matching items. Neither action changes or
removes service records, checks, readings, other board items or starting
points. No existing package or board item is rewritten by the migration;
existing board items start with no source.

### Priority and migration numbering (2026-12-03)

Item 7a is the only active priority; sharing (Item 7) is on hold with its
migration unapplied. Assessment of the changed order:

- **Number and timestamp.** Item 7a's migration becomes **Migration 19**,
  with a timestamp later than `20261204090000` (the version the paused sharing
  migration uses on its branch). That version is never reused. On resume,
  sharing is re-dated after Item 7a's migration and becomes Migration 20
  (steps in `docs/on-hold/sharing.md` on the sharing branch).
- **No dependency on sharing.** Item 7a needs only Migrations 1–18: packages,
  package tasks, board items and their audit and cleanup registration already
  exist. Apply, preview and synchronize are owner only, enforced with the
  existing owner checks and row-level security.
- **Avoid sharing's footprint** so the paused work rebases cleanly. Do not
  replace `private.shared_sled_ids`, `private.sled_role`,
  `private.connected_user_ids`, `private.tg_sharing_guard`,
  `private.tg_sleds_guard`, `private.tg_audit`, `create_sled_invitation` or
  `accept_sled_invitation`. Leave cleanup registry sort orders 32 and 33
  free. If Item 7a must change one of them, the sharing migration and its
  rollback are rebuilt on top of it at resume.
- **Test file number.** Item 7a uses `025_*.test.sql`; sharing's test file is
  renumbered at resume.
- **Known test defect on `main`.** `012_cleanup_dashboard.test.sql` picks the
  "latest" cleanup run by text order, so it fails when run ids cross
  999 → 1000. More tests can trigger it. The test-only fix (`max(id)`, not
  weakened) is on the sharing branch; it should come to `main` with Item 7a
  (to be confirmed in the implementation plan).
- **`audit_log.actor_role`** stays with sharing. Package actions recorded
  before it shows "Not recorded", like all earlier history.
- **Generated types** (`database.types.ts`) are regenerated by each branch;
  at resume the sharing branch merges `main` and regenerates.

- **Migration 19** (database): template columns and settings version, source
  and synchronization fields on board items, apply / preview / synchronize /
  duplicate / restore functions (owner only), tests (settings parity with
  board items, all-or-nothing apply and synchronize, duplicates, Recently
  Deleted choices, multiple snowmobiles, starting points, customized-settings
  detection, due status recalculation, no deletions, audit entries,
  permissions, preservation of records), rollback; five-step production
  process.
- **Interface PR**: package item settings, Apply package (preview, snowmobile
  selection, starting points, duplicate and Recently Deleted choices),
  Synchronize (selection, side-by-side preview, customization warnings),
  Duplicate package, source and sync status in expandable task details;
  desktop, mobile, tablet and Garage Mode.

## 7b. Reported issues visibility

Requested 2026-12-07 from weekend real-world testing. **Complete: merged
(#54) and live 2026-12-07.**

- One open-issues panel in the same place on the Garage Board (Cards,
  Compact, Wall Display, Garage Mode) and the snowmobile page
  (`ActiveIssues`, `src/components/issues/critical-warning.tsx`).
- Every open issue, sorted Critical, High, Medium, Low, with the existing
  priority colors; each opens its issue details.
- With an open Critical issue the panel is red ("Not ready to ride");
  otherwise it is neutral with the open-issue count. Readiness is unchanged:
  only open Critical issues make a snowmobile Not ready.
- Resolved and deleted issues leave the panel. The board's separate
  three-issue list was replaced by the panel; the snowmobile page keeps its
  full Issues section and history.

## 8. Remaining deferred features

After the sharing screens, each planned and approved separately:
- **Ride Log** (manual ride logs and test sessions), which also brings the
  **Every Logged Ride** inspection schedule (Decision C).
- **Cleanup deletion and retention**: the cleanup still runs report-only;
  switching them on is a separate operational decision
  (`docs/cleanup-release-runbook.md`).
- **Restoring removed suspension photos in the app** (deferred at an
  earlier checkpoint; they stay in Recently Deleted for 30 days).
- **On hold (2026-12-24):** garage sharing (item 7), barcode and QR
  scanning, Quick Part Number Lookup, native Parts Fiche (OEM) integration
  and the other deferred enhancements stay on hold until the owner lifts the
  feature freeze for them.

## 9. Mobile applications (iOS first)

**Approved direction 2026-12-24. Not started.** Preparing the iOS
application is the next approved development direction. Research and
planning are allowed; **no implementation (app code, dependencies, database
or production changes) begins until the owner approves the first mobile
development assignment.** Each assignment is planned, its open decisions
settled, and approved separately, one at a time.

This direction supersedes the mobile and subscription notes from the
2026-12-24 research and feasibility review where they differ: no offline
support, no push notifications initially, no web-first installable-app
stage, and no payments or subscription provider at launch.

### Approved direction

- **iOS first, then Android**, targeting actual Apple App Store and Google
  Play Store distribution.
- **Investigate Capacitor** to reuse the existing Next.js application, and
  build an **early iOS proof of concept** before committing to any major
  architectural change.
- One primary codebase and one Supabase database; reuse existing
  functionality rather than rebuilding it; avoid unnecessary dependencies,
  infrastructure and recurring costs.
- **mysledwerx.com** is the official production domain.
- Preserve existing functionality and the official vector branding.
- **Persistent login is essential**: users should not need to sign in every
  time they open the app.
- Keep **email and password** authentication.
- **Six-digit email codes** for email verification and password recovery
  (today both use emailed links through `/auth/confirm`).
- **Account deletion** and the applicable privacy requirements (App Store
  and Google Play rules, privacy policy).
- **Internet connection required.** No offline functionality.
- **No push notifications** initially.
- The permanent acceptance requirements still apply: complete touchscreen
  operation and readability from a distance in Garage Mode.

### Initial launch

- Operates under the owner's personal name (individual developer accounts).
- **Invitation-only** account registration (today sign-up is open to
  anyone with an email address).
- Every invited member receives **free lifetime access**.
- **Admin-managed lifetime invitation codes** with redemption limits and
  optional expiration.
- **No credit cards, payment processing or paid subscriptions** initially.

### Future commercial launch (deferred, not planned yet)

- $4.99 per month or $29.99 per year, with all standard features included.
- 30-day free trial without a credit card.
- Read-only access after a subscription expires.
- Founding members keep their lifetime access.
- Promotional codes for lifetime access, temporary free access, percentage
  discounts and fixed-dollar discounts.

### First assignment: iOS proof of concept (approved 2026-12-24)

Details, owner setup and the test script: [ios-proof-of-concept.md](ios-proof-of-concept.md).

Decisions approved by the owner on 2026-12-24:

1. **Capacitor remote-URL loading** (`server.url` to mysledwerx.com),
   strictly for the proof of concept. Capacitor documents it as not
   intended for production and App Store approval is uncertain; the
   production architecture is chosen after the proof of concept, with a
   sizing of the bundled alternative.
2. **Individual Apple Developer membership** under the owner's legal name;
   converting to an organization later is possible through Apple.
3. **Three-stage testing** without production deployments: the unchanged
   site, then fixes inside the app shell, then (only if unavoidable) website
   changes on a branch preview.
4. **A dedicated test account**, never the owner's primary account.
5. **Codemagic cloud builds** on the free allowance (the owner has no Mac
   that runs Xcode 26).
6. App name SledWerx, bundle ID `com.mysledwerx.app`, iPhone and iPad,
   future Android compatibility, official vector branding, persistent login,
   existing functionality and photo uploads, clear no-internet handling.
7. Minimal native plugins, the native bridge limited to trusted content,
   and no credentials or bypass secrets in the app. **Internal TestFlight
   only**; external TestFlight and App Store submission need separate
   approval. No payments, subscriptions, push notifications or offline use.

Status: the shell, icons, offline screen and Codemagic workflow are on
branch `claude/project-thread-wgz9ut` (draft PR). Next: the owner's Apple
Developer and Codemagic setup, the first TestFlight build, and the test
script.

### Second assignment: Android proof of concept (approved 2026-12-26)

Details, owner setup and the test script: [android-proof-of-concept.md](android-proof-of-concept.md).

Decisions approved by the owner on 2026-12-26:

1. **Codemagic builds on the Mac mini M2**, sharing the account's 250 free
   macOS minutes a month with iOS (Linux has no free minutes).
2. **Manual upload** of the signed App Bundle to Google Play internal
   testing (no service account).
3. **The owner creates the upload key** on their own computer and stores it
   only in Codemagic; Google Play App Signing holds the app signing key.
4. **A separate branch and draft pull request** built on the iOS branch,
   with both apps in the same `mobile/` project; iOS unchanged.
5. **Device verification on the tester's phone**, borrowed briefly.
6. Same app ID `com.mysledwerx.app`, official branding, mysledwerx.com and
   the existing Supabase database, persistent login, phones and tablets.
   **Internal testing only**; closed, open and production testing need
   separate approval. No payments, subscriptions, offline use, push
   notifications or added paid services. Only new cost: the $25 Google Play
   registration.

Status: the Android project, icons, launch screen and Codemagic workflow are
on branch `claude/project-thread-ahd3ia` (draft PR). Next: the owner's
Google Play registration and upload key, the first build and the tester's
test script.

### Candidate assignments (proposed order, after the proof of concept)

Proposals only, to be planned and approved one at a time. The first is
expected to be the iOS proof of concept, since its findings decide the
architecture for the rest.

1. **iOS proof of concept (Capacitor), approved and in progress:** wrap the existing app, confirm
   sign-in persists across app restarts, check Garage Mode, photos and file
   downloads in the iOS shell, and report what Apple review would require.
2. **Six-digit email codes** for verification and password recovery.
3. **Invitation-only registration** with admin-managed lifetime invitation
   codes (a database migration, with verification and rollback).
4. **Account deletion** and privacy requirements.
5. **App Store submission** under the owner's name, then **Android**.

### Manual steps for the owner (when the assignments start)

- Apple Developer Program and Google Play Console accounts under the
  owner's personal name (each has a fee).
- A Mac with Xcode, or a hosted macOS build service, for iOS builds.
- Supabase email template changes for six-digit codes.
- Privacy policy and support pages on mysledwerx.com.
