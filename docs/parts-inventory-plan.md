# Parts Inventory: implementation plan (Observation #2, Migration 20)

**Status (2026-12-08): Stage 1 complete.** Migrations 20 and 21 are applied
to production; Stage 1 with its refinements (4a) passed hands-on testing and
is merged. Stage 2 is on a preview for hands-on testing (section 4b); it
needs no database change. (Plan approved 2026-12-07 with the
clarifications D4 and D12.) Parts Fiche integration starts only after Parts Inventory is
complete and approved.

Purpose: know what spare parts I have, how many, where they are, and which
snowmobiles they fit. The plan reuses the existing service records, issue log,
Maintenance Board forms, photo upload, Sheet/Cards/Compact components and the
database's record guard, versioning, audit and Recently Deleted conventions.

---

## 1. What exists today (review findings)

| Area | Today | Relevance |
|---|---|---|
| Garages | One default garage per owner (`garages`), private to the owner | The master inventory belongs to the owner's default garage |
| Service records | `maintenance_entries` + `maintenance_entry_parts` (name, brand, part number, supplier, quantity numeric(10,2), unit cost, note). Totals: parts + labor + other, per record, per season and all time | "Ownership expense tracking" = these totals. Installed parts land here |
| Saving a record | `save_maintenance_entry` (Log service, Mark Done, Complete Package, inspections) with a required idempotency key (`client_request_id`); `update_maintenance_entry` edits | Retried requests already can't create two records; deductions can share the same key |
| Mark Done / Complete Package | Board forms send tasks only, no parts | Parts selection is new there |
| Issues | `sled_issues` + photos; resolve manually or by linking a completed service record | Parts Needed and "deduct parts used" are new |
| Shopping list | **Does not exist.** It is listed as planned in `docs/database.md` (stage 6b) but was never built | See decision D1 |
| Photos | Client-side resize (`resizePhoto`), private buckets per feature | Reused for part and location photos |
| Preferences | `user_preferences.garage_mode` jsonb (Garage Board layout) | Inventory Cards/Compact choice stored the same way |

---

## 2. Decisions that need your approval

| # | Topic | Recommendation |
|---|---|---|
| D1 | **Shopping list doesn't exist** | Build a simple shopping list as part of this assignment (it is required by sections 6, 9 and 13): one garage-wide list with Need to Order / Ordered / Received / Cancelled, partial receiving, and links to a part, a maintenance task (board item) and/or an issue. No suppliers, prices or order tracking beyond that. |
| D2 | **Who can use inventory** | Owner only. Inventory is garage-wide and garages are private to their owner. People a snowmobile is shared with (sharing is on hold) keep today's manual part entry and never see inventory. |
| D3 | **No double counting of costs** | Adding stock (even with a purchase price) is **not** an expense. A part becomes an expense only when it is recorded as installed on a service record: the service record's part line copies the part's unit price (editable) and the existing totals include it once. Deducting without a service record (e.g. resolving an issue manually, "sold", "damaged") records no expense. |
| D4 | **Deleting or editing a service record after a deduction** (approved with clarification) | **Delete:** the delete confirmation offers "Return the parts to inventory" or "Delete without changing inventory". Stock is never returned automatically. A return is a transaction that reverses one deduction; each deduction can be returned only once (database constraint), so repeated or retried returns are refused. **Restore from Recently Deleted:** the record comes back without changing stock; if its parts had been returned, the restore offers "Deduct the parts again", which reverses each return at most once. **Restore interface (approved 2026-12-07):** Stage 1 adds a small Recently Deleted view for service records, with the optional "Deduct the parts again" (shown only when parts were returned; refused without enough stock, changing nothing). **Edit:** stock is not changed; the edit form shows "Inventory was deducted for this record; changes here don't change stock. Use Add Stock or Remove Stock to correct it." |
| D5 | **Quantities** | Decimals allowed (two places, as service records already use: 1.5 quarts of oil). Never negative, enforced in the database. No units of measure (not requested). |
| D6 | **Deleting parts and locations** | Parts and locations go to Recently Deleted (30-day restore), like everything else; zero-quantity parts are kept and never removed automatically. A location that still holds stock can't be deleted until its stock is moved or set to unassigned. **Adjusted during development (approved 2026-12-07):** the cleanup system's own safety check requires every Recently Deleted table and photo bucket to be registered, otherwise it reports "registry incomplete" and blocks itself. The inventory tables and the `part-photos` bucket are therefore registered, exactly like issues and suspension photos. Deletion and retention stay **off**, so nothing is ever purged; no change to the cleanup system itself. |
| D7 | **Part numbers** | One table of part numbers per part: primary (one), alternates, and manual relationships labelled OEM, aftermarket, supersedes or superseded by. Matching ignores case, spaces and hyphens only (as specified); the original text is shown. Duplicates are warned about, never merged. |
| D8 | **Year/Make/Model compatibility** | Manual records with a year range (from/to, either optional), make and model, next to links to owned snowmobiles; plus a "Universal" flag. No catalog lookups (Parts Fiche later). |
| D9 | **CSV import** | Built in without a new library (a small CSV parser with tests). Imports parts, quantities and locations only; photos, compatibility and part-number relationships are added afterwards. Preview, validation and duplicate detection before saving; nothing is saved until confirmed. Unknown location names create new locations; the preview lists every location that will be created (approved 2026-12-07). Up to 500 rows per import. |
| D10 | **Deduction is atomic with the service record** | A new version of `save_maintenance_entry` (in Migration 20, earlier migrations untouched) takes optional inventory lines and deducts them in the same transaction under the record's existing idempotency key. A retried completion returns the first result and never deducts twice. |
| D11 | **Storage limits** | Photos resized as today (Supabase Free: 1 GB storage). Up to 6 photos per part and per location, like issues. |
| D12 | **Two stages, no fixed calendar** (approved) | Stage 1 gives a fully usable inventory, locations, stock actions, shopping list and receiving, and Log service integration. Stage 2 adds issue Parts Needed, Mark Done / Complete Package parts selection and CSV import, and starts as soon as Stage 1 passes hands-on testing. All database changes ship in Migration 20 first, so there is one production SQL step. |

---

## 3. Database changes (Migration 20, additive only)

`supabase/migrations/20261208090000_parts_inventory.sql`. Inventory rows are
keyed to their owner (`owner_id`, like the task library: one garage-wide
inventory per owner, private to them). Every table uses the existing
conventions: record guard, `version` conflict checks, audit log, Recently
Deleted (30 days), no hard deletes.

| Table | Purpose |
|---|---|
| `parts` | name (required), manufacturer, category, condition (new / used / rebuilt, optional), unit_price ≥ 0, min_quantity ≥ 0, is_universal, notes |
| `part_numbers` | number as entered, `normalized` (generated: lower case, spaces and hyphens removed), kind (primary / alternate / oem / aftermarket / supersedes / superseded_by), note. One primary per part; a number once per part; never unique across parts (duplicates are warned about, never merged) |
| `part_locations` | name (unique per owner, ignoring case), description, notes. Can't be deleted while it holds stock |
| `part_stock` | part, location (null = unassigned), quantity > 0. Empty rows are removed; total = sum. Written only by the inventory functions |
| `part_transactions` | Append-only history: add / remove / transfer / receive / install / return, quantity, from/to location, reason (purchased / installed / sold / damaged / correction / other), notes, date, links to service record and part line, issue, shopping item; idempotency key; `reverses_id` (each deduction returned at most once, each return re-deducted at most once) |
| `part_sled_fits` | owned snowmobiles a part fits |
| `part_vehicle_fits` | year_from, year_to (optional), make, model |
| `inventory_photos` | photos of a part or a location (6 each), private bucket `part-photos` |
| `shopping_items` | optional part, name, part number, quantity, quantity_received, status (need_to_order / ordered / received / cancelled), notes, links to a board item and/or issue |
| `issue_parts_needed` | issue, optional part, name, part number, quantity, note (sled record: visible to people the sled is shared with, follows the issue to Recently Deleted and back) |
| `maintenance_entry_parts.part_id` | new optional column: the inventory part a line came from |
| view `part_inventory` | parts with total on hand, primary number and stock status: **out** (0), **low** (minimum set and on hand at or below it), **ok** |

Functions: `save_part` (create/edit with numbers, compatibility and initial
stock), `adjust_part_stock` (add / remove with reason), `transfer_part_stock`,
`find_part_matches`, `issue_parts_availability` (sufficient / partial / out,
by location, always live), `receive_shopping_item` (partial; into stock or
"installed immediately"), `delete_service_record` (optional return),
`restore_service_record` (optional deduct again), `resolve_issue_with_parts`,
`import_parts` (CSV batch, all or nothing, creates missing locations by
name), and a new `save_maintenance_entry` (same signature; lines may carry
`part_id`, `location_id`, `deduct`).

Safeguards: every stock change locks the part first, so two devices can't
take stock below zero; every stock-changing call has an idempotency key;
stock always equals the sum of its history; owner-only RLS; low-level stock
helpers can't be called directly.

Tests: `supabase/tests/database/026_parts_inventory.test.sql` (162 checks),
`scripts/test-migration-20-concurrency.sh` (two real sessions at once),
`scripts/test-migration-20-rollback.sh` with
`supabase/rollback/20261208090000_rollback.sql`.

---

## 4. Interface

- **New navigation tab "Parts"** (desktop sidebar and phone bottom bar).
- **Inventory page:** Cards and Compact (remembered per account); search by
  name and any part number; filters for manufacturer, category,
  compatibility (snowmobile / Y/M/M / universal / unassigned), location,
  condition and stock status (in stock / low / out). Restock alerts at the
  top (low and out of stock) with "Add to shopping list" (confirmation and
  duplicate warning).
- **Part page:** details, total and per-location stock, Add Stock / Remove
  Stock / Transfer (large touch targets in Garage Mode), part numbers and
  relationships, compatibility, photos, history.
- **Quick Add** (name, part number, quantity, location; optional "remember
  location"; Save & Add Another) and **Detailed Entry** (all fields). Typing a
  part number shows likely duplicates: "Add stock to this part" or "Create a
  separate part".
- **Locations page:** reusable locations with photos and notes; each shows
  its parts and quantities; Unassigned is listed too.
- **Shopping list page:** by status; mark ordered, receive (full or partial,
  pick location or "installed now"), cancel; links back to the issue or task.
- **Existing workflows:** Log service and edit (stage 1), issue Parts Needed
  and resolve-with-deduction (stage 2), Mark Done and Complete Package on the
  board and the Garage Board (stage 2): "Add from inventory" picks a part,
  quantity and source location, with "Deduct from inventory" on by default;
  manual parts remain as today.

Styling: existing components (Sheet, Button, Field, cards, PriorityBadge-style
status chips, Garage Mode sizes). Phone, tablet, desktop and Garage Mode are
checked for every screen.

---

## 4a. Stage 1 refinements (after hands-on testing, Migration 21)

Requested 2026-12-08 after the first Stage 1 preview. Migration 21
(`20261209090000_parts_conditions_and_sled_orders.sql`) is additive only:

- **Duplicate part numbers:** the number comes first in Quick Add and
  Detailed Entry and is checked as it is typed and again on save (primary and
  alternate numbers, ignoring case, spaces and hyphens). Matches show each
  part's conditions, quantities and locations, with "Add stock to this part"
  (condition and a recommended location, or any other) or "Create a separate
  part". Editing a part's numbers and receiving into a new part are checked
  too. A failed check stops the save with a message instead of saving
  silently. Nothing is ever merged automatically.
- **New / Used / Rebuilt:** each condition stays its own part record (so
  stock, history and service deductions are unchanged), linked to the part by
  `parts.variant_of` and shown on one inventory card with the total and each
  condition's quantities and locations. Records are grouped only when stock of
  another condition is added to a part, never because numbers match. Stock is
  added, removed and moved by condition; the service picker lists New first,
  then not set, Rebuilt and Used, and the service record's part line keeps
  the condition ("Drive belt (Used)").
- **Shopping list purpose:** "Replenish garage inventory" or "For a specific
  snowmobile" (`shopping_items.sled_id`, the owner's own snowmobiles), without
  a task or issue; task and issue links are unchanged.
- **Parts on order:** My Snowmobiles, the Garage Board (Garage Mode and the
  wall display) and each snowmobile page list Need to order, On order and
  Received — awaiting installation, each linking to its shopping list item.
  "Mark installed" (`shopping_items.installed_on`) ends it; cancelled items
  disappear. Informational only: ride readiness is unchanged. Owner only.

### Stage 2 addition: inventory from the Maintenance Board

When **Replaced** (or Done on an applicable task) is used on the Maintenance
Board, the existing completion window offers an optional inventory selection
and deduction, without going to Log service: several parts, each with its
condition, quantity and storage location. With no parts selected, completion
works exactly as today. Delivered in Stage 2 (4b).

## 4b. Stage 2 (preview, 2026-12-08; no database change)

Everything uses the Migration 20 functions already in production.

- **Completion windows** (Mark Done, Replaced and Complete Package; the
  snowmobile's Maintenance Board and the Garage Board, including Garage
  Mode): an optional "Parts from inventory" section, owner only. Each part:
  condition and place (New first), quantity, and "Deduct from inventory"
  (on by default when in stock). Several parts per completion; the picker
  offers only what is left after the parts already chosen. The parts are the
  record's part lines (the part's unit price copied once, D3) and are
  deducted with the record in one transaction under its key (D10). With no
  parts chosen, nothing changes.
- **Issues, Parts Needed:** in the issue's details, lines with name, part
  number, quantity and note, added by whoever may report issues, edited and
  removed by whoever may edit the issue; the owner can pick a part from the
  inventory. For the owner, live availability (In stock / Not enough / Out of
  stock, matched by linked part or any part number, with where it is) and
  the shortage, with "Add to shopping list" (the missing quantity, linked to
  the issue and snowmobile, once). Others see the lines only.
- **Resolving an issue:** resolved manually, the owner can tick "Deduct" for
  each needed part in stock (place and quantity), deducted in the same
  transaction as the resolve, once per key. Nothing is deducted unless
  ticked; resolving by a linked service record deducts nothing here (the
  record deducts its own parts, D3/D10). Without ticks the resolve is exactly
  as before.
- **CSV import** (Parts > Import CSV, D9): choose or paste a file (template
  download); loose header names; preview with errors per line, the summary,
  repeated numbers in the file and every location that will be created.
  Nothing is saved until Import; all or nothing; a retried import changes
  nothing.
- **CSV import and conditions (refinement after hands-on testing, consistent
  with Quick Add and Detailed Entry):** a part number already in the
  inventory adds stock to that card's record of the same condition, or
  "Create a separate part". When the card has no record of that condition,
  nothing is assumed: the line waits until "Group under <card> as
  <condition>" or "Create a separate part" is chosen. Grouping creates the
  condition record as Add Stock does (numbers and compatibility copied, the
  row's unit price). If the import then fails (the import itself is one
  transaction, so its stock, locations and history are never partly saved),
  the condition records it made are moved to deleted again (only records it
  made, still empty). Should that cleanup itself fail (tried twice), the
  error names the card: the leftover is an empty condition (0 on hand, no
  history) that the next import or Add Stock of that condition reuses, never
  duplicates (one record per condition, enforced by the database). Only
  matching part numbers are offered for grouping; parts are never grouped by
  name. Verified by a browser test that makes the import fail after grouping.

### Future enhancement: barcode scanning (deferred, not started)

Phone camera barcode scanning in Quick Add and Detailed Entry, deferred until
Parts Fiche Integration works. The goal is one workflow: scan, look up the
parts catalog, and find or add the part in the inventory. Not developed now.

---

## 5. Out of scope (not built)

Parts Fiche/OEM catalog integration, inventory valuation, financial reports,
cost averaging, suppliers and order tracking, units of measure, barcode
scanning (a deferred future enhancement, see 4a), automatic merging, sharing
inventory with other users.

---

## 6. Testing

- **Database tests (pgTAP, new `026_parts_inventory.test.sql`):** RLS (owner
  only; other users and shared roles see nothing), no negative stock (also
  under concurrent removals), transfers keep totals, idempotent transactions,
  receiving and deduction, matching normalization, duplicate primary numbers
  per part, location deletion blocked with stock, `save_maintenance_entry`
  unchanged for calls without inventory lines.
- **Unit tests:** normalization, CSV parsing and validation, availability
  (sufficient / partial / out), expense totals unchanged.
- **Browser tests:** quick and detailed entry, duplicates, stock actions,
  locations, shopping list and receiving, Log service deduction with a retry,
  Cards/Compact, filters, phone and Garage Mode; stage 2 adds issues, Mark
  Done/Complete Package and CSV import.
- All existing tests keep passing unchanged.

---

## 7. Delivery

| Step | Content |
|---|---|
| 1 | Plan approved (2026-12-07) |
| 2 | **Done (2026-12-08):** Migration 20 with database tests, tested locally and presented for approval; you then apply it in the SQL Editor |
| 3 | **Done (2026-12-08):** Stage 1 interface on a preview for hands-on testing: inventory, locations, stock actions, matching, Quick/Detailed entry, low stock (at or below the minimum), shopping list and receiving, Log service integration (including delete/return, and the service record restore view with optional deduct again, D4) |
| 4 | **On a preview (2026-12-08):** Stage 2: issue Parts Needed and deduction, Mark Done / Replaced / Complete Package, CSV import (4b) |

No fixed dates: each step starts when the previous one is approved, and each
stage is merged only after your hands-on approval.
