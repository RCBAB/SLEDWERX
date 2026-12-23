# Master Maintenance Templates: plan for approval (Item 7g, Migration 24)

**Status (2026-12-23): plan approved (M1–M7). Built and tested locally;
Migration 24 is written and awaiting review. Nothing is applied to
production.** See §6 for what was built.
Item 7g in the [development plan](development-plan.md).

**Goal:** configure each maintenance task once, in the Library, and set up a
new snowmobile in one step instead of configuring 30 tasks by hand.

The approach reuses the package machinery from Item 7a
([maintenance-packages-plan.md](maintenance-packages-plan.md)) as far as
possible: the schedule form, Apply (starting points, duplicates, Recently
Deleted, one transaction), Synchronize (previews, customized items not
preselected, history untouched), stale-preview protection and the board's
"From package" details.

---

## 1. What exists today (review findings)

| Piece | Today |
|---|---|
| Library tasks (`maintenance_tasks`) | Name and notes only. **No schedule settings.** Names are unique per owner, ignoring letter case. Snowmobile-only tasks (`sled_id`) exist for editors |
| Packages (Item 7a, Migration 19) | Each package item has the full board schedule settings (replacement, inspection, or both; miles, hours, days, season, as needed, every mileage update), checked by the same constraints as the board. 200 items per package |
| Apply a package | Snowmobiles → tasks (Select all / none) → starting points (for everything, per snowmobile, per task) → review (new, already on the board, same name, Recently Deleted) → one transaction |
| Synchronize a package | Out-of-date items preselected unless changed on that snowmobile; side-by-side settings; additions marked "New in package"; nothing deleted; starting points and history never touched |
| Board items | Each has at most one source package (`source_package_id`, `source_settings`), set only by the package functions. "Customized" and "out of date" are calculated by comparison, never stored |
| Adding one task to a board | The board form: choose a Library task (or type a new one) and fill in the whole schedule by hand. **Library tasks bring no defaults** |
| Duplicates today | The database refuses a second task with the same name (any letter case). Apply flags a different task with the same name on the board. **Nothing catches near-duplicates** ("Chaincase oil" and "Chain case oil change") |

**So the gap is narrow:** packages already hold full settings and sync them
safely to boards, but the Library itself has no settings. Packages don't
inherit from it, and there is no "add everything from my Library" step.

## 2. Proposed design

### 2.1 Library defaults live in a built-in "Library" package (decision M1)

Each owner gets one **built-in package that always contains every Library
task**. Its item for a task holds that task's **default settings**.

- It's created automatically and kept complete by the database: a new
  Library task is added to it, and deleting or restoring a task already
  cascades to package items.
- It can't be renamed, deleted or duplicated. It doesn't appear in the
  package list or in Complete Package.
- **It reuses everything from Item 7a unchanged:** the schedule form and
  validation, Apply, Synchronize, previews, stale-preview protection,
  customized detection and "From: Library" in the board's task details.
- No new board columns and no new apply or sync functions.

### 2.2 Library page

- **Each task shows its defaults**, e.g. "Replace every 2,500 mi or 1 year ·
  Check every mileage update". Tasks without defaults show "No defaults".
- **Creating or editing a task** uses the board's own schedule form (without
  starting points and pause). That covers replacement only, inspection only,
  or both, and every existing scheduling option.
- **Select → edit several at once**, as on the package page.
- **Fill the Library in one step:**
  - **Copy from a board:** reuses the existing copy-from-board.
  - **Copy from a package:** new, and the quickest route, because your
    packages are already configured.

  Both show which tasks will change before saving.
- **Add to snowmobiles:** the existing Apply flow on the Library.
  - All tasks start selected; **Select all / Deselect all** is available.
  - **Bulk starting points:** Start tracking now, Known or Unknown, for
    everything, then per snowmobile and per task if needed.
  - **Duplicate prevention:** tasks already on the board are skipped by
    default (optionally "Update settings"), same-name tasks are flagged and
    skipped, and Recently Deleted items offer restore or skip.
  - Up to 50 snowmobiles and 200 tasks per run.
- **Synchronize snowmobiles:** the existing Synchronize flow for boards set
  up from the Library (§2.4).

### 2.3 Packages inherit Library settings (decision M2)

- **New package items** start with the task's Library defaults.
- **A package item "uses the Library settings"** while its settings equal
  the Library's. Change it on the package page and it has **its own
  settings** (shown as "Changed in this package"). This uses the same
  comparison as board customization, with no new flag.
- **Editing a Library task's defaults** updates the package items that use
  the Library settings. Before saving, the form shows the impact, e.g.
  "Also updates Pre-season and Spring (they use the Library settings).
  Track season keeps its own settings."
  - **Customized package items are never changed.**
  - Boards never change without their own preview (§2.4).
- **"Use Library settings"** resets a package item, or several selected
  ones, to the Library defaults, after showing what changes.
- **Existing packages:** nothing changes when the migration runs.
  - Items you've configured differ from the Library (which starts empty), so
    they keep their own settings.
  - Items with no schedule match the empty Library, so they'll pick up
    defaults as you add them.

### 2.4 Snowmobile boards: never changed without a preview (decision M3)

- **Every route to a board uses Item 7a's existing Synchronize preview:**
  - boards added from the Library are synchronized from the Library;
  - boards set up from a package are synchronized from that package.
- **Protection:**
  - items changed on a snowmobile ("customized") are flagged and **not
    preselected**;
  - only schedule settings change;
  - starting points, service records, checks, readings, pause and all
    maintenance history are never touched;
  - due statuses recalculate automatically.
- **After saving a Library change**, the page lists where boards are now out
  of date, e.g. "Library: 3 snowmobiles · Pre-season: 2 snowmobiles", each
  with **Review**. Nothing changes until you confirm.
- **A board item has one source.** Applying the Library with "Update
  settings" to an item set up from a package re-links it to the Library.
  The preview shows the current source, and the default is skip.

### 2.5 Adding one task on a board (decision M4)

- The board's **Add task** form fills in the chosen task's Library defaults.
- Saving with the defaults unchanged links the item to the Library, so later
  Library changes can be synchronized to it.
- Changing the defaults before saving gives an ordinary, unlinked item, as
  today.

### 2.6 Duplicate task detection (decision M5)

- **When it runs:** whenever a new task name is typed:
  - creating a Library task;
  - "type a new task" on a board;
  - an editor's snowmobile-only task.
- **What it does:** it suggests your existing tasks that look the same:
  - names that match ignoring case, spaces, punctuation, word order and
    simple plurals ("Chain case oil change" ≈ "Chaincase oil changes");
  - or names that share most of their words.

  Up to three suggestions appear with their defaults, e.g. "Chaincase oil:
  replace every 1,000 mi", each with **Use this task**, or **Create anyway**.
- **How:** it runs in the app. No database change and no external service.
- **Not included:** automatically merging existing duplicates. Merging would
  move maintenance history between tasks and needs its own plan.

## 3. Database changes (Migration 24, additive)

| Change | Detail |
|---|---|
| `maintenance_packages.is_library boolean not null default false` | One built-in Library package per owner: unique per owner, excluded from the package-name rule, and can't be renamed, deleted or duplicated (trigger) |
| Keep it complete | After a Library task is inserted, add it to the owner's Library package (created on first use). Deleting or restoring tasks already cascades. Existing owners are filled in once when the migration runs (every existing Library task, with no defaults). Snowmobile-only tasks are never included |
| Library item limit | The Library package can hold up to 500 tasks (other packages stay at 200). Apply and Synchronize still take up to 200 tasks per run |
| Inheritance | When a Library item's settings change, package items for the same task whose settings equal the **old** Library settings get the new ones, in the same transaction. Customized package items and boards are untouched |
| Board link | The existing package functions set the board link. A small owner-only function links a single board item added with unchanged Library defaults (§2.5) through the same rules |
| Unchanged | Board items, service records, checks, readings, history, `maintenance_board`, `save_maintenance_entry`, Complete Package, Trip Checklist and Parts. Row-level security stays owner-only, and nothing is granted to visitors |

- **Tests:**
  - the built-in package is created, complete and protected;
  - Library edits reach only the package items that use them;
  - customized package items and boards are untouched;
  - Apply and Synchronize work on the Library;
  - owner-only access;
  - the existing schedule parity check extends to the Library.
- **Rollback:** a manual rollback script, a rollback test in CI, and the
  three-step production process used for Migrations 22 and 23.

## 4. Decisions for approval

| # | Decision | Recommendation |
|---|---|---|
| M1 | Where Library defaults live | A built-in, hidden Library package, reusing Apply and Synchronize unchanged. (Alternative: new columns on tasks plus new apply and sync functions, which is about twice the work and gives the same result) |
| M2 | How packages follow the Library | Automatically, for items that use the Library settings, with the impact shown before saving. Customized package items are never changed. "Use Library settings" resets them. (Alternative: a separate preview-and-confirm step for packages too) |
| M3 | How boards follow | Only through the existing Synchronize preview. Customized items aren't preselected; history and starting points are never touched |
| M4 | Adding one task on a board | Prefill the Library defaults, and link to the Library when they're unchanged |
| M5 | Duplicate detection | Suggestions when typing a new task name, with **Use this task** or **Create anyway**. No automatic merging |
| M6 | Filling the Library initially | Copy from a board (existing) and Copy from a package (new) |
| M7 | Existing packages at migration | Nothing changes. Configured items keep their own settings; unscheduled items follow the Library |

## 5. Delivery

| Step | What |
|---|---|
| 1 | You approve this plan (M1–M7) |
| 2 | Migration 24 and its tests and rollback, for your review and approval |
| 3 | The interface, built and tested locally |
| 4 | You apply Migration 24 (preflight, transactional apply, verification), then test hands-on on the preview |
| 5 | Pull request, CI, merge after your approval |

**Out of scope:** merging existing duplicate tasks, barcode scanning, Quick
Part Number Lookup, sharing, and all other deferred enhancements.

## 6. As built (2026-12-23)

**Database:** `supabase/migrations/20261230090000_library_task_defaults.sql`
(Migration 24), tests in `supabase/tests/database/030_library_task_defaults.test.sql`,
manual rollback in `supabase/rollback/20261230090000_rollback.sql` (tested by
`scripts/test-migration-24-rollback.sh` in CI, including re-applying the
migration to existing data).

**In the app the built-in Library package is called "Task defaults".**

| Requirement | Where |
|---|---|
| Full default settings when creating or editing a task | Tasks & packages → New task → "Set its default maintenance settings now" (the board's own schedule form). Each task shows its defaults with "Edit defaults" |
| Replacement only, inspection only, or both; every board option | The same `ScheduleFields` form and `planFrom` validation as the Maintenance Board, without starting points and pause |
| Edit several at once | Task defaults → Select → Edit settings (n) |
| Duplicate detection before saving | New task (library and snowmobile-only), and "New task" in Add to board: similar names are suggested with their defaults; "Create anyway" saves. Exact duplicates are still refused by the database |
| Copy from a configured snowmobile or a package, Select all and individual tasks | Task defaults → Copy from a board / Copy from a package. Tasks without defaults start selected; tasks with other defaults show both and are kept unless ticked; "Select all", "Deselect all", "Only tasks without defaults" |
| Packages inherit | New package items start with the defaults. Package items marked "Uses task defaults" or "Own settings". Changing defaults updates items that use them (shown before saving); "Use task defaults (n)" resets selected items after showing what changes |
| Boards never change silently | Every change ends with "Snowmobile boards weren't changed. Review them when you're ready", linking to the existing Synchronize preview (customized items not preselected; settings only) |
| Simple bulk add to a snowmobile | Empty board → "Add tasks from your library"; or "Add tasks or package" → "All your tasks". The existing apply flow: tasks with defaults start selected, Select all / Deselect all, bulk starting points, duplicates skipped |
| Single task added on a board | Add to board fills in the task's defaults; saved unchanged, the item is linked to them ("From your task defaults" in its details) |
| Hidden and protected | Not in the package list, Add package or Complete Package; cannot be renamed, deleted, or have tasks removed (database triggers) |
| Shared task notes | Optional notes on a library task (the existing `maintenance_tasks.notes`, up to 2,000 characters), set when the task is created and with "Add notes"/"Edit notes" on Tasks & packages. Shown as "Task notes" in the task's details on every snowmobile board that uses it; one note per task, no snowmobile-specific notes |
| What a change to defaults affects | Before saving, every affected package item is listed as "package: task", under "Will change with these defaults" or "Keep their own settings, not changed" |
| Complete Package | Unchanged |

**Notes**

- **Choice of name.** "Task defaults" is used in the app instead of "Library package", because the Library page is already called "Tasks & packages".
- **Not offered:** duplicating the Task defaults. The database would allow it, creating an ordinary package, which is harmless.
- **Deployment order:** a compatibility update (PR #60) was merged first, so the live app never lists the built-in Library, before or after Migration 24. Then Migration 24 is applied, the feature is tested on its preview, and merged after approval.
- **Pause** stays snowmobile-specific and is not a default (confirmed 2026-12-23).
