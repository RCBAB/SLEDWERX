# Trip Checklist: implementation plan (Migrations 22 and 23)

**Status (2026-12-23): hands-on tested; Finish Checklist refinement (F1,
Migration 23) awaiting approval.** Decisions T1–T11 and Migration 22 were
approved as recommended on 2026-12-23. Migration 22 is applied to production
(SQL Editor, 2026-12-23, with the same-owner template check). Migration 23 is
written and tested locally, not applied. Item 7f in the [development plan](development-plan.md).

Purpose: reusable packing and preparation checklists for trips, kept in sync
between the phone, the garage screen and any other device, and completely
separate from the snowmobiles, the Maintenance Board and Parts Inventory.

---

## 1. What exists today (review findings)

| Area | Today | Relevance |
|---|---|---|
| Storage | Everything that syncs between devices lives in the Supabase database, private to its owner through Row Level Security | Checklists must sync, so they need database tables: **Migration 22** (T1) |
| Owner-only data | Task library and Parts Inventory belong to the owner (`owner_id`), never shared | Checklists follow the same pattern |
| Deleting | No table can be deleted from directly by a signed-in user (enforced by the database tests). Everything uses Recently Deleted (30 days), registered with the Migration 8 cleanup | Decision T3 |
| Conflicts | Rows carry a `version`; an edit sent with an old version is refused ("changed elsewhere") | Not wanted for ticking boxes: see T6 |
| Refreshing | The Garage Board wall display refreshes itself on a timer and when the screen is shown again | The same approach keeps checklists in step across devices (T6) |
| Navigation | Five items: My Snowmobiles, Garage Board, Tasks & packages, Parts, Parts Fiche. Phones use a bottom bar; tablets and desktops a sidebar | A sixth item doesn't fit the phone bottom bar legibly (T2) |
| Garage Mode | Touch keyboard, larger text and controls on the wall display | The checklist uses the same large controls everywhere |

**Measured (2026-12-23):** with six items in the phone bottom bar, each item is
53–69px wide (320–412px screens) and "Snowmobiles" no longer fits on any phone
width. With five items, as today, it fits.

---

## 2. Decisions that need your approval

| # | Topic | Recommendation |
|---|---|---|
| T1 | **Where checklists are stored** | In the database (Migration 22: three new tables), private to you. This is required for syncing between devices. No links to snowmobiles, maintenance or parts. |
| T2 | **Phone navigation** | Tablets and desktops: Trip Checklist joins the sidebar as a sixth item. Phones: the bottom bar stays at five items so every label stays readable: **My Snowmobiles, Garage Board, Parts, Trip Checklist, More**. More opens a sheet with Tasks & packages and Parts Fiche. (Alternative: keep today's five and put Trip Checklist under More.) |
| T3 | **Deleting** | Permanent, after a confirmation, for templates, active checklists, categories and items. No Recently Deleted or restore, because you asked for no trip history. Signed-in users still can't delete from any table directly: deleting goes through three owner-checked database functions. (Alternative: Recently Deleted with a 30-day restore, like the rest of SledWerx.) |
| T4 | **Templates and active checklists are independent** | Starting a checklist copies the template. Editing, ticking or removing the checklist never changes the template, and editing the template never changes checklists already started from it. The checklist only remembers which template it came from, shown as a label. |
| T5 | **No audit history** | Checklists are not recorded in the audit log, keeping them lightweight and separate from maintenance records. |
| T6 | **Saving and syncing** | Every change saves immediately; there's no Save button. Other devices pick up changes within about 15 seconds while the checklist is open, and right away when the screen is shown again. Ticks and edits are "last change wins", with no conflict messages. If a save fails (no connection), the box goes back and a message asks you to try again. Nothing works offline. |
| T7 | **Reordering** | An **Edit** mode with large ↑ ↓ buttons for categories and items (no dragging, which is unreliable on touchscreens and needs a library). An item moves to another category from its edit window. |
| T8 | **Hide completed** | A Show/Hide completed switch per checklist, remembered on all devices. |
| T9 | **Deleting a category** | The confirmation offers **Keep its items** (they move to the uncategorised items) or **Delete its items too**. |
| T10 | **Removing a finished checklist** | Each active checklist has **Remove checklist** (with confirmation). When every box is ticked it shows "All done" with Remove as the main action. Templates are untouched. |
| T11 | **Limits** (free database plan) | Up to 200 checklists and templates, 50 categories and 500 items per checklist. Well beyond normal use. |

---

## 3. Database changes (Migration 22, additive only)

`supabase/migrations/20261223090000_trip_checklists.sql`. No existing table,
view, function, policy or data changes.

| Table | Purpose |
|---|---|
| `checklists` | Templates and active checklists (`kind`, fixed at creation). Name (required for a template; optional trip name), destination, departure date (active only), hide completed, the template it came from |
| `checklist_categories` | Optional categories, ordered |
| `checklist_items` | Items: label, optional notes, optional category (same checklist only), order, checked and when |

| Function | Purpose |
|---|---|
| `copy_checklist` | Start a checklist from a template, save one as a template, or duplicate a template. Copies categories, items, notes and order, all unchecked. Retrying a request never makes a second copy |
| `set_checklist_order` | Saves a new order of categories and items in one step |
| `delete_checklist`, `delete_checklist_category`, `delete_checklist_item` | Permanent, owner-only deletes (T3, T9) |

Rules enforced by the database: owner only (Row Level Security), owner and
kind never change, a template has a name and no trip details, a category
belongs to the item's own checklist, new entries go to the end, checked dates
follow the checkbox, and the T11 limits.

- Rollback: `supabase/rollback/20261223090000_rollback.sql` (manual only;
  refuses unless confirmed, and refuses again while checklists exist unless
  you confirm discarding them).
- Tests: `supabase/tests/database/028_trip_checklists.test.sql` (74 tests).

---

## 3a. Refinement F1: Finish Checklist (Migration 23, additive only)

Requested after hands-on testing. Finishing is a third option next to Reset
and Remove.

- `checklists.finished_at` (nullable timestamp; null = in use) and a check
  that templates are never finished. Stored, so it syncs across devices like
  every other change. The existing owner-only policies and grants cover it.
- Finish checklist: on the All done banner and in More. With unticked items
  it asks first ("Finish with items unticked?").
- The main screen marks finished checklists "Finished <date>", greys them
  (still readable) and lists them below the ones in use.
- Reopen returns a finished checklist to use, boxes unchanged. Reset unticks
  everything and reopens it. Remove is unchanged.
- Copies never carry finished status: templates are untouched, and a
  checklist started from a template (or saved as one) starts unfinished.
- No trip history or archive: a finished checklist is the same row.

## 4. Interface (after approval)

- **Trip Checklist page** (`/garage/checklists`):
  - **Active checklists:** cards with name, destination, departure date and
    progress ("12 of 30", with a bar).
  - **Start a checklist:** choose a template or "Blank", with an optional trip
    name, destination and date.
  - **Templates:** each one with Start, Edit, Duplicate and Delete, plus New
    template.
- **A checklist:**
  - **Header:** trip details (tap to edit), the progress bar, Show/Hide
    completed, and a ⋯ menu with Reset all (confirm), Save as template and
    Remove checklist (confirm).
  - **Items:** grouped by category, uncategorised items first. Every item is
    a full-width row with a large checkbox (at least 56px; larger in Garage
    Mode). Notes show under the item, and each category shows its count.
  - **Quick Add:** a bar at the bottom: type, optionally pick a category, then
    press Add or Enter. The field stays ready for the next item. The touch
    keyboard works as everywhere else.
  - **Edit mode:** ↑ ↓, edit (label, notes, category) and delete for items
    and categories, plus Add category.
- **A template:** the same screen without checkboxes or trip details.
- **Styling:** existing SledWerx components (cards, sheets, buttons, the
  Garage Mode type scale). Readable on phones, desktops and the garage
  screen.

## 5. Out of scope (not built)

Trip history, archived trips, assignments, due dates, priorities, sharing,
offline use, links to snowmobiles, maintenance or parts.

## 6. Testing

- Database: the tests above, run against every migration from a clean
  database (2,070 tests pass locally).
- Browser tests (desktop and phone):
  - templates: create, edit, duplicate, delete;
  - starting a checklist from a template and from scratch;
  - Quick Add, categories, notes and reordering;
  - ticking, hiding completed items and Reset;
  - Save as template, and Remove;
  - the template staying unchanged throughout;
  - two browser sessions staying in sync;
  - navigation readability at phone widths.

## 7. Delivery

| Step | Content |
|---|---|
| 1 | **Approved (2026-12-23):** plan (T1–T11 as recommended), Migration 22 and database tests |
| 2 | After approval, you apply Migration 22 in the SQL Editor, as with Migrations 20 and 21. It only adds new tables, so nothing existing changes and the live app is unaffected until the interface ships |
| 3 | **Built (2026-12-23):** interface on a Vercel preview for hands-on testing (needs Migration 22 applied first) |
| 4 | **Hands-on tested (2026-12-23).** Refinement F1 (Finish Checklist) requested |
| 5 | F1 built with Migration 23 on the preview; you apply Migration 23 (preflight, transactional apply, verification) after approval |
| 6 | Merge after your final approval |

Project 2 (Master Maintenance Templates) starts after Trip Checklist is
complete, with its own review and plan.
