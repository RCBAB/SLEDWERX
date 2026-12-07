# Parts Inventory: implementation plan (Observation #2, Migration 20)

**Status: draft for approval (2026-12-07). No database or application changes
have been made.** Parts Fiche integration is out of scope.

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
| D4 | **Editing or deleting a service record after a deduction** | Stock is not changed automatically. The deduction stays as its own transaction (linked to the record), and the edit form says "Inventory was deducted for this record; changes here don't change stock." Use Add Stock (reason: inventory correction) to return parts. Automatic reversal can come later if wanted. |
| D5 | **Quantities** | Decimals allowed (two places, as service records already use: 1.5 quarts of oil). Never negative, enforced in the database. No units of measure (not requested). |
| D6 | **Deleting parts and locations** | Parts and locations go to Recently Deleted (30-day restore), like everything else; zero-quantity parts are kept and never removed automatically. A location that still holds stock can't be deleted until its stock is moved or set to unassigned. Inventory tables are **not** registered with the cleanup purge (deletion and retention stay off; no change to the cleanup system). |
| D7 | **Part numbers** | One table of part numbers per part: primary (one), alternates, and manual relationships labelled OEM, aftermarket, supersedes or superseded by. Matching ignores case, spaces and hyphens only (as specified); the original text is shown. Duplicates are warned about, never merged. |
| D8 | **Year/Make/Model compatibility** | Manual records with a year range (from/to, either optional), make and model, next to links to owned snowmobiles; plus a "Universal" flag. No catalog lookups (Parts Fiche later). |
| D9 | **CSV import** | Built in without a new library (a small CSV parser with tests). Imports parts, quantities and locations only; photos, compatibility and part-number relationships are added afterwards. Preview, validation and duplicate detection before saving; nothing is saved until confirmed. Up to 500 rows per import. |
| D10 | **Deduction is atomic with the service record** | A new version of `save_maintenance_entry` (in Migration 20, earlier migrations untouched) takes optional inventory lines and deducts them in the same transaction under the record's existing idempotency key. A retried completion returns the first result and never deducts twice. |
| D11 | **Storage limits** | Photos resized as today (Supabase Free: 1 GB storage). Up to 6 photos per part and per location, like issues. |
| D12 | **Delivery in two stages** | See section 7. Stage 1 (target: before the weekend) gives a fully usable inventory, locations, stock actions, shopping list and receiving, and Log service integration. Stage 2 (following week) adds issue Parts Needed, Mark Done / Complete Package parts selection and CSV import. All database changes ship in Migration 20 at the start, so there is one production SQL step. |

---

## 3. Database changes (Migration 20, additive only)

All tables: owner RLS through the garage, the existing record guard
(`created_by/updated_by`, `version`), audit log, and soft delete where noted.
Business changes go through `security invoker` RPCs with row locks.

| Table | Purpose |
|---|---|
| `parts` | garage_id, name (required), manufacturer, category, condition (new / used / rebuilt, optional), unit_price numeric(10,2) ≥ 0, min_quantity ≥ 0, is_universal, notes, soft delete, version |
| `part_numbers` | part_id, number (as entered), `normalized` (generated: lower case, spaces and hyphens removed), kind (primary / alternate / oem / aftermarket / supersedes / superseded_by), note. One primary per part. Indexed on `normalized` for search and matching |
| `part_locations` | garage_id, name (unique per garage, case-insensitive), description, notes, soft delete |
| `part_stock` | part_id, location_id (null = unassigned), quantity ≥ 0. One row per part and location. Total = sum (calculated, never stored twice) |
| `part_transactions` | Append-only history: part, kind (add / remove / transfer / receive / install / correction), quantity, from/to location, reason (purchased / installed / sold / damaged-discarded / inventory correction / other), notes, date, links to service record / issue / shopping item, `client_request_id` (unique per user: no duplicate transactions) |
| `part_sled_fits` | part_id, sled_id (owner's snowmobiles) |
| `part_vehicle_fits` | part_id, year_from, year_to, make, model |
| `part_photos`, `part_location_photos` | Private bucket `part-photos`, same pattern as issue photos |
| `shopping_items` | garage_id, part_id (optional), name, part number, quantity, quantity_received, status (need_to_order / ordered / received / cancelled), notes, links to a maintenance plan and/or issue, soft delete |
| `issue_parts_needed` | issue_id, part_id (optional), name, part number, quantity |
| `maintenance_entry_parts` (+ column) | `part_id` (optional link to inventory; existing rows untouched) |

RPCs: `adjust_part_stock` (add / remove with reason), `transfer_part_stock`,
`save_part` (with numbers, fits, initial stock; Save & Add Another uses it),
`find_part_matches(number)`, `receive_shopping_item` (partial; to an existing
or new part, a location, or "installed immediately" with no stock change),
`import_parts` (CSV batch, all-or-nothing), new `save_maintenance_entry`
version (D10), `resolve_issue_with_parts` (deduct parts used after
confirmation). Stock availability for issues and shortages is computed in
queries, so it always reflects current stock.

Safeguards: `quantity >= 0` checks plus locked updates (no negative stock even
with two tabs), transfers never change the total, idempotency keys on every
stock-changing call, a version check on edits, owner-only RLS, limits (500
CSV rows, 100 lines per service record as today).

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

## 5. Out of scope (not built)

Parts Fiche/OEM catalog integration, inventory valuation, financial reports,
cost averaging, suppliers and order tracking, units of measure, barcode
scanning, automatic merging, sharing inventory with other users.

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

| Step | Content | When |
|---|---|---|
| 1 | Plan approval (this document) | — |
| 2 | Migration 20 PR with database tests; you apply it in the SQL Editor | Tue–Wed |
| 3 | Stage 1 interface on a preview: inventory, locations, stock actions, matching, Quick/Detailed entry, low stock, shopping list and receiving, Log service integration | Thu–Fri, for weekend testing |
| 4 | Stage 2 on a preview: issue Parts Needed and deduction, Mark Done / Complete Package, CSV import | Following week |

Each stage is merged only after your hands-on approval.
