# Maintenance package templates: implementation plan (Item 7a, Migration 19)

**Status: deployed 2026-12-04; in real-world user testing.** Approved
2026-12-03. PR A (Migration 19, database) was applied to production and merged
(PR #52) on 2026-12-04. PR B (the interface) was tested hands-on on a preview
and merged and deployed on 2026-12-04. Sharing (Item 7) stays on hold.

**Added at approval:** synchronization must identify tasks newly added to the
package and offer to add them to the selected snowmobiles, with the same
starting point options and duplicate prevention as Apply (§5). Package
creation and editing (PR B) must use the same schedule settings and
validation as the individual Maintenance Board task form; the database
enforces this with identical check constraints (§2.1).

The goal: configure a maintenance package once, even one with 30 or more
tasks, and apply it to one or several snowmobiles' Maintenance Boards in one
step, with no per-task setup. Later package changes can be synchronized
optionally and selectively. **Complete Package** (one service record for the
package's tasks) keeps working exactly as today.

All earlier approved requirements and decisions apply (see
[development-plan.md, Item 7a](development-plan.md#7a-maintenance-package-templates)):
- owner only;
- tasks already on the board are skipped by default, with selective updates;
- the source package and sync status are shown in the expandable task details;
- deleted tasks offer: restore with previous settings, restore with package
  settings, or skip;
- optional synchronization, with every requirement listed under
  [Synchronization](#5-synchronization).

---

## PR B as built (interface)

- **Library → package page** (`/garage/library/packages/[id]`, linked from
  each package card as "Schedules, apply & synchronize"): tasks in order with
  a plain summary of their settings; tap a task for the board's own schedule
  form without starting points or pause (`ScheduleFields` in template mode,
  parsed by `planFrom`); **Select** → edit several at once, or apply only the
  selected tasks; add, remove, reorder, rename and delete as before; **Copy
  from a board**; **Duplicate**; "Used on N snowmobiles · M out of date".
- **Apply** (`…/apply`, also "Add package" on an owner's Maintenance Board):
  snowmobiles → tasks → starting points (for everything, per snowmobile, and
  per task on the review screen) → review grouped by snowmobile (new, already
  on the board, same name, Recently Deleted, each with its choices, "apply to
  all" for the last two, and a side-by-side comparison) → one transaction →
  a summary per snowmobile. A stale preview offers "Review again".
- **Synchronize** (`…/sync`, also "Synchronize from package" in a board
  item's details): out-of-date items preselected unless changed on that
  snowmobile (flagged, with the customized and package values side by side);
  items changed on a snowmobile while the package didn't change can be reset
  to the package; "No longer in the package" is listed and left on the board;
  package tasks not on a board are offered with the Apply choices, and those
  added since the last synchronization are marked "New in package" and
  selected.
- **Task details** (the board item's schedule sheet): "From package: … ·
  synchronized …" and one status, plus "Synchronize from package" for owners.
  Board rows and Garage Mode are unchanged. Complete Package is unchanged.
- Tests: `src/lib/packages/packages.test.ts` (template parsing matches
  `planFrom`, starting point resolution, comparison text, choices) and
  `e2e/packages.spec.ts` (desktop and phone).

## 1. Starting point (what exists, checked against the code)

| Piece | Today |
|---|---|
| `maintenance_packages` | id, owner, name (unique per owner), notes, soft delete, version. Row-level security: owner only |
| `maintenance_package_tasks` | package, owner, task (must be in the owner's own library), position, soft delete, version. One active row per package and task. Owner only. Audited; cleanup registry slot 16 |
| `maintenance_plans` (board items) | One active item per snowmobile and task. Replacement schedule: miles, engine hours, days, season with kind, as needed. Inspection schedule: miles, engine hours, days, season with kind, Every Mileage Update. Two starting points, paused, notes. Insert by owners and editors; triggers enforce the date rules, task usability and the record guard; audited |
| Due status | Calculated by the `maintenance_board` view from board items, service records, checks and readings. Nothing is stored, so any settings change is reflected at once |
| Schedule form | `ScheduleFields` plus `planFrom()` (`src/lib/board/validation.ts`) turns form fields into the board item's columns, clearing what isn't tracked |
| "Start tracking now" | Today's date and the snowmobile's current odometer and engine-hour meter values |
| Removing a board item | Soft delete (`deleted_at`); its history is kept. Deleting a task cascades to its board items and package items, and restoring the task brings them back |
| Complete Package | `listPackages()` and `CompleteForm`: choose a package, tick its tasks and save one service record through `save_maintenance_entry`. It reads only the package, its items, the task ids and the names |

## 2. Database changes (Migration 19)

File `supabase/migrations/20261205090000_maintenance_package_templates.sql`.
The timestamp is later than the paused sharing version `20261204090000`,
which is never reused. Additive only: no existing row is rewritten.

### 2.1 Template settings on package items

`maintenance_package_tasks` gains the board's **schedule** columns. Their
names, types and checks match `maintenance_plans` exactly:

`tracks` (default `'replacement'`), `interval_mi`, `interval_hours`,
`interval_days`, `season_due_month`, `season_due_day`, `season_kind`,
`replace_as_needed`, `inspect_interval_mi`, `inspect_interval_hours`,
`inspect_interval_days`, `inspect_season_month`, `inspect_season_day`,
`inspect_season_kind`, `inspect_each_reading`, plus
`settings_updated_at timestamptz`, set by a trigger when any template setting
changes.

- **Not in the template:** the starting points (`last_done_*`,
  `replace_baseline_kind`, `inspect_baseline_*`), which belong to a
  snowmobile and are chosen when applying; `paused` and `notes` (see
  [Decisions](#9-decisions-included-in-this-approval)).
- **Existing package items** get the defaults: tracks replacement, no
  interval ("on the board, not scheduled"). They stay plain checklists, and
  Complete Package is unchanged.
- **Parity check (test):** every check constraint on a schedule column of
  `maintenance_plans` has an identical definition on
  `maintenance_package_tasks`. The test compares `pg_get_constraintdef`, so a
  future schedule option cannot be added to one table and not the other
  without failing CI.
- **Size limit:** at most 200 active items per package (trigger). This
  allows 30+ tasks with ample headroom.

### 2.2 Source and synchronization fields on board items

`maintenance_plans` gains:

| Column | Meaning |
|---|---|
| `source_package_id uuid` | The package this item was applied or restored from |
| `source_package_task_id uuid` | The package item |
| `source_settings jsonb` | The template settings as last applied or synchronized (the schedule columns in §2.1) |
| `source_synced_at timestamptz` | When they were last applied or synchronized |

- **Calculated states, never stored:**
  - **Customized:** the item's current schedule settings differ from
    `source_settings`, because someone edited this item on this snowmobile.
  - **Out of date:** `source_settings` differs from the package item's current
    settings, because the package changed since.
  - **No longer in package:** the package item was removed.
  - **Package removed:** the source columns are null or the package is in
    Recently Deleted.
- **Only the package functions can set or change these four columns.** A
  trigger refuses changes made directly by signed-in users. An ordinary
  schedule edit keeps them, which is how customization is detected.
- Items added one at a time, and all existing items, have no source.
- **As built: no foreign keys.** The two ids are plain values, so deleting or
  purging a package or package item never changes or blocks a board item;
  the link then reads "Package removed" or "No longer in package".

### 2.3 Functions (all owner only)

The functions are `security definer` with `search_path = ''`. Each one
checks explicitly that the signed-in user owns the package and every
snowmobile involved. They only work on snowmobiles not in Recently Deleted.
They are granted to `authenticated` only, never to visitors. Every insert and
update still goes through the existing triggers: record guard, task
usability, date rules, starting-point time, row versions and audit. **Each
function runs in a single transaction: everything is saved or nothing is.**

| Function | Purpose |
|---|---|
| `preview_package_application(package, sled_ids[], package_task_ids[] or null = all)` | Read only. One row per snowmobile and task: the proposed outcome, the current board item if any (id, version, settings, whether it's customized), a Recently Deleted item if any (id, version, settings), same-name warnings, and the proposed settings |
| `apply_maintenance_package(package, choices jsonb)` | Applies the choices from the preview (§4.3) and returns counts per snowmobile: added, updated, restored, skipped |
| `preview_package_sync(package, sled_ids[] or null)` | Read only. Every board item from this package with its state (in sync, out of date, customized, no longer in package), current versus proposed settings, and the package tasks not yet on each snowmobile |
| `sync_maintenance_package(package, choices jsonb)` | Applies the selected updates and additions (§5) |
| `duplicate_maintenance_package(package, new_name)` | Copies the package, its notes and every item with its settings and order |
| `copy_board_to_package(package, sled_id, plan_ids[])` | Creates or updates package items from a configured board's settings, without starting points (§3.2) |

- **Stale previews are refused.** Each choice carries the board item id and
  version, and the package item's version, it was based on, so a change made
  in between (on another device, by an editor, or to the package itself)
  refuses the whole request with "The board or the package changed since the
  preview. Review it again." (`PT409`, hint `preview_stale`). Nothing is
  saved.
- **As built (PR A):** also `package_link_status(sled_id)` (source and sync
  status for task details; package names for the owner only). Each preview
  row returns `item_version`; `preview_package_sync` rows have `kind`
  (`linked` or `addition`), `status` and `newly_added` (the package task was
  added after that snowmobile's last synchronization).
- **Concurrency (as built):** the board item is locked and the package task
  share-locked before their versions are checked, so a simultaneous edit is
  either refused as stale or waits; the 200-task limit locks the package and
  also applies to restoring (a task on its own, or a whole package).
- **Limits per call:** 50 snowmobiles and 200 tasks. Larger requests are
  refused before anything is written.

### 2.4 What Migration 19 does not touch

- **Data:** existing packages, package items, board items, service records,
  checks, readings and their audit history. The new columns are filled with
  defaults or left empty.
- **Paused sharing work:** the functions and cleanup registry slots it
  changes (`shared_sled_ids`, `sled_role`, `connected_user_ids`,
  `tg_sharing_guard`, `tg_sleds_guard`, `tg_audit`,
  `create_sled_invitation`, `accept_sled_invitation`, and slots 32 and 33).
- **Other shared objects:** `maintenance_board` and
  `save_maintenance_entry` are unchanged. No new tables, so there are no
  cleanup registry changes.
- **Production switches:** sharing, email delivery, cleanup deletion and
  retention all stay off.

## 3. Building a package

### 3.1 Package page (new: Library → package)

- **The list:** the package's tasks in order. Each row shows the task name
  and a plain summary of its settings, e.g. "Replace every 2,500 mi or 1
  year · Check every mileage update", using the board's existing
  descriptions. Rows without settings show "Not scheduled".
- **Editing one task:** tapping a row opens the **same schedule form as the
  Maintenance Board**, with the starting point sections hidden. It uses the
  same validation (`planFrom` without starting points), so packages and
  boards always offer the same options.
- **Edit several at once:** select tasks, then apply one set of settings to
  all of them, with a confirmation that lists the tasks.
- **Unchanged:** adding, removing and reordering tasks, and renaming or
  deleting the package.
- **Duplicate package:** asks for a name and copies everything.
- **Status:** "Used on N snowmobiles · M out of date", with Apply and
  Synchronize buttons.

### 3.2 Create or fill a package from a configured board

Choose a snowmobile and tick its board items. Their schedule settings are
copied into the package: new items are added and existing ones are updated
after a confirmation. Starting points are never copied. If one snowmobile is
already set up, a 30-task package is configured in one step.

## 4. Applying a package

### 4.1 Where

- **Package page:** "Apply to snowmobiles".
- **A snowmobile's Maintenance Board** (owner only): "Add package", which
  opens the same flow with that snowmobile selected.

### 4.2 Steps

The flow is full screen on mobile and tablet. All controls are large touch
targets, nothing depends on hover, and "Select all / none" is available.

1. **Snowmobiles.** Pick any of the owner's snowmobiles, from any garage.
   Snowmobiles in Recently Deleted are not offered.
2. **Tasks.** All selected by default. Untick any.
3. **Starting points.** One choice applies to everything:
   - **Start tracking now** (default): today, with each snowmobile's own
     current mileage and engine hours;
   - **Known**: a date with optional miles and hours;
   - **Unknown**.

   It can be overridden per snowmobile, and per task within a snowmobile.
   The inspection starting point follows the same choice unless it is
   overridden, as in the board form.
4. **Review** (the preview), grouped by snowmobile with counts:
   - **New:** will be added.
   - **Already on the board:** **skipped** (default). Optionally "Update
     settings", which shows current versus package settings side by side.
     Customized items are flagged, and their starting points and history are
     kept.
   - **Same name:** a different task with the same name (any letter case) is
     on the board, e.g. a snowmobile-specific task. Flagged and skipped by
     default, and can be added anyway.
   - **In Recently Deleted:** restore with previous settings, restore with
     package settings, or skip. **Skip** is the default (§9). Restoring keeps
     the item's history and its previous starting points. "Apply to all" sets
     the same choice for every such item.
5. **Confirm.** One transaction, then a summary per snowmobile: added,
   updated, restored, skipped.

### 4.3 Outcomes per task

| Situation | Choices | Result |
|---|---|---|
| Not on the board | add / skip | A new board item with the package settings, the chosen starting points and the source fields |
| Same task on the board | **skip** / update settings | Update changes the schedule settings only. Starting points, history and pause are kept, and the source fields are set |
| Same task in Recently Deleted | **skip** / restore previous / restore with package | Restore clears `deleted_at` on the newest deleted item, keeps its starting points and history, sets the source fields, and with "package" replaces its settings |
| Same-name different task on the board | **skip** / add | Add creates the package task's own item next to it |
| The task itself is in Recently Deleted | — | Not offered. The package item is already removed with it, as today |

### 4.4 Many snowmobiles, many tasks

- A 30-task package applied to 10 snowmobiles is 300 rows in one statement
  batch, well within one transaction.
- The preview is a single call and is paged by snowmobile on screen.

## 5. Synchronization

Optional and owner only. It runs from the package page ("Synchronize
snowmobiles") or from a board item's details ("Synchronize from package").
Nothing changes until the preview is confirmed.

- **Selection:** individual snowmobiles, and individual tasks on each.
  Out-of-date items are preselected **unless customized**.
- **Preview:** existing versus proposed settings, side by side. Only the
  settings that would change are listed, in plain words.
- **Customized items:** shown with a warning ("Changed on this snowmobile"),
  the customized values and the package values. They are not selected by
  default, and synchronizing replaces the customization only when the owner
  selects them.
- **Preserved:** only schedule settings change. Starting points, service
  records, checks, readings, maintenance history and pause are never
  touched.
- **Due statuses** are recalculated automatically, because the board view
  calculates them from the new settings and the existing history.
- **Nothing is deleted:**
  - tasks removed from the package are listed as "No longer in package" and
    left on the board, where the owner can remove them individually;
  - tasks added to the package are offered as additions, with the same
    starting point, duplicate and Recently Deleted choices as Apply; tasks
    added since the snowmobile's last synchronization are marked "New in
    package" (approved requirement).
- **Audit history:** every change is an ordinary update or insert of a board
  item, so the audit log records the actor, the time and the changed fields.
  Permission levels arrive with sharing, so these entries will show "Not
  recorded".
- **Stale previews** are refused, as for Apply.

## 6. Board display

- **Maintenance Board rows:** unchanged.
- **Expandable task details:**
  - "From package: *Pre-season* · synchronized 5 Dec 2026";
  - then one status: "Up to date", "Package updated since: review in
    Synchronize", "Changed on this snowmobile", "No longer in the package" or
    "Package removed".
  - Owners get a "Synchronize from package" button.
- **Other people:** package names are private to the owner. Shared users,
  once sharing resumes, see "Set up from a package" without the name.
- **Garage Mode:** no new controls, readable from a distance, nothing added
  to the rows.

## 7. Permissions

| Action | Owner | Editor | Mechanic | Viewer |
|---|:-:|:-:|:-:|:-:|
| Create, edit, duplicate or delete packages; edit template settings | ✓ | | | |
| Apply, preview, synchronize, copy a board to a package | ✓ (own snowmobiles only) | | | |
| Edit a package-sourced board item individually | ✓ | ✓ (existing rule; the item becomes "customized") | | |
| Complete Package (service record) | ✓ | as today | as today | |

- **Enforcement:** row-level security on packages is unchanged (owner only).
  The new functions check ownership explicitly, and the source fields cannot
  be written by anyone else.
- **Garage permission architecture:** unchanged.

## 8. Testing

### Database: `supabase/tests/database/025_maintenance_package_templates.test.sql`

- **Schema:**
  - the new columns, defaults and comments;
  - the constraint parity with `maintenance_plans`;
  - `settings_updated_at` is maintained;
  - the 200-item limit;
  - existing package items are valid and unchanged.
- **Apply:**
  - one snowmobile; several snowmobiles in different garages;
  - all tasks or selected tasks;
  - a 35-task package across 3 snowmobiles;
  - the settings copied exactly;
  - the source fields set.
- **Starting points:**
  - "Start tracking now" uses each snowmobile's own meters;
  - known and unknown;
  - per-snowmobile and per-task overrides;
  - a future date refused (existing trigger).
- **Duplicates:**
  - skip by default;
  - an update keeps the starting points, history and pause;
  - same-name items flagged;
  - Recently Deleted handled with all three choices;
  - only the newest deleted item restored;
  - a deleted task not offered.
- **All or nothing:** one invalid choice or a stale version leaves every
  board unchanged.
- **Synchronize:**
  - out-of-date and customized detection;
  - only the selected items change;
  - starting points, service records, checks and readings unchanged;
  - `maintenance_board` due status changes as expected;
  - removed package tasks left in place;
  - new package tasks offered;
  - a stale preview refused.
- **Audit:** one entry per added, updated or restored item, with the actor
  and changed fields.
- **Permissions:**
  - editor, mechanic, viewer, unrelated user and visitor refused for every
    function;
  - another owner's package or snowmobile refused;
  - snowmobiles in Recently Deleted refused;
  - direct writes to the source fields refused;
  - an editor's individual edit marks the item customized.
- **Duplicate package and copy from board:** settings copied, starting points
  not copied.
- **Complete Package unchanged:** a configured package's tasks are saved
  through `save_maintenance_entry` exactly as before.
- **Cleanup:** `cleanup_registry_problems()` is empty, and purging package
  items or packages sets the source fields to null without touching board
  items.

### Rollback

`supabase/rollback/20261205090000_rollback.sql` and
`scripts/test-migration-19-rollback.sh`, following the established pattern:
- **Confirmation:** refuses to run without confirmation.
- **What it removes:** the functions, triggers and columns.
- **What it keeps:** board items created by packages stay as ordinary items,
  and every other row is unchanged.
- **Repeatability:** re-apply, then roll back again to an identical state.

CI runs it, then tests 001–024 on the result, then the existing rollback
chain.

### App, browser and API tests

- **Unit tests:**
  - the template form parsing matches `planFrom` field for field;
  - the starting point override resolution;
  - the preview grouping and the "only what changes" comparison text.
- **Browser tests** (desktop, tablet and phone widths, touch):
  - configure a package, including editing several tasks at once and copying
    from a board;
  - apply a 30+ task package to two snowmobiles;
  - the duplicate and Recently Deleted choices;
  - synchronize with the customized warning;
  - task details show source and status;
  - Complete Package still works;
  - Garage Mode unchanged and readable.
- **API smoke test:** apply, then synchronize, through `supabase-js`.

### Existing tests

None are weakened, skipped or disabled. All six required CI checks must pass.

## 9. Decisions included in this approval

Each is my recommendation. Approving the plan approves them, unless you
change any.

1. **`paused` and board `notes` are not template settings.** Pause is a
   per-snowmobile state (e.g. stored for the summer), and notes aren't in the
   schedule form today. Applying never pauses a task, and synchronizing never
   changes pause.
2. **The Recently Deleted default is Skip** (restore is one tap), matching
   "skip by default" for existing tasks.
3. **Two setup aids are in scope:** "Edit several at once" and "Copy from a
   configured board" (§3). Without them, a 30-task package still needs each
   task configured once.
4. **Limits:** 200 tasks per package; 50 snowmobiles per apply or
   synchronize call.
5. **The test 012 fix comes to `main`** with Migration 19. It is test-only and
   identical to the fix on the paused sharing branch: `max(id)` instead of a
   text-ordered `order by`. Without it, the new tests can move cleanup run ids
   past 999 and fail CI.

## 10. Delivery (one approval at a time)

1. **This plan.** Approved 2026-12-03.
2. **PR A, Migration 19 (database only):** in progress.
   - the migration, its tests, rollback and rollback test;
   - the CI steps and regenerated types;
   - the test 012 fix and docs.

   Then the five-step production process: read-only preflight, BEGIN…ROLLBACK
   trial, apply with checks, independent verification, then merge. Each step
   needs your approval.
3. **PR B, interface:**
   - the package page and template form, edit-several and copy-from-board;
   - Apply;
   - Synchronize;
   - task details;
   - browser tests.

   Live acceptance testing on desktop, mobile, tablet and Garage Mode, with
   full touchscreen operation.

Throughout:
- sharing stays on hold (PR #50 untouched);
- sharing invitations, email delivery, cleanup deletion and retention stay
  off.
