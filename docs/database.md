# SledWerx database

SledWerx uses Supabase Postgres. The schema is defined by version-controlled
SQL migrations in `supabase/migrations/` and tested with pgTAP tests in
`supabase/tests/`. Migrations are applied to the live project **manually**,
after review and approval (see [Applying a migration](#applying-a-migration)).

## Migration plan

The database is built in small, reviewable stages. Each later stage depends on
the helpers created in stage 1.

| # | Migration | Status |
|---|---|---|
| 1 | Foundation: profiles, preferences, garages, sleds, per-sled sharing, audit log, Recently Deleted, row versioning | Applied |
| 2 | Personal maintenance logbook: mileage and engine-hour history (with meter resets and engine replacements), user-created tasks and packages, maintenance schedules (miles, engine hours, days), logbook entries with tasks, parts and USD costs, version restore | Applied |
| 3 | Snowmobile photos (private Storage bucket, `sleds.photo_path`, storage policies that follow sled sharing), atomic `create_sled()`, and no future-dated readings | Applied |
| 4 | Service records: categories, `edited_at`, no future service dates, `save_maintenance_entry` with a category, atomic `update_maintenance_entry()`, items that follow their record (mechanics can fix their own records) | Applied |
| 5 | Maintenance Board: a calculated `maintenance_board` view (last done, next due, status) for mileage, **engine-hour**, calendar and once-a-season schedules; plans without an interval; no future "done before" dates. Replaces the planned stored reminders | Applied |
| 6 | Issue log (Phase 6.1): `sled_issues` (priority, open/resolved, mileage copy, link to the completed service record that fixed it), `sled_issue_photos`, private `issue-photos` bucket | Applied (manually, SQL Editor, 2026-11-18) |
| 6b | Repairs; installed parts and modifications with install/removal history (can link to logbook parts); shopping list | Planned |
| 7 | Suspension setup & tuning (Phase 6.2): a custom settings list per sled (no defaults), named setups with one active setup, append-only revisions with restore, ride feedback, reference and adjustment photos in a private `suspension-photos` bucket | Applied (manually, SQL Editor, 2026-11-18) |
| 8 | Recently Deleted & storage cleanup ([cleanup.md](cleanup.md)): purge of every table past its 30-day recovery period (issues and suspension included), cascade-aware limits, report-only runs, orphaned-photo detection with file claims; deletion off by default | Applied to production; the daily job runs report-only (deletion and retention off; release runbook in [cleanup-release-runbook.md](cleanup-release-runbook.md)) |
| 9 | Attachments: private Storage bucket, file metadata, size/type validation, storage RLS, cleanup with Recently Deleted and account deletion | Planned |
| 10 | Community library: opt-in rider profiles, published setup copies, reviews, moderation | Planned |
| 11 | Offline sync: change feed, conflict records and resolution | Planned |
| Future | Suspension test sessions and manual ride logs (moved out of Phase 6.2) | Planned |

## Ownership model

- Each user has one or more **garages**. A default garage is created at sign-up.
  Garages are private to their owner and never visible to anyone else.
- Each **sled** (snowmobile) belongs to one garage. Its owner is the garage
  owner (`sleds.owner_id`, kept in sync by trigger).
- Sleds are shared **individually** through `sled_shares`. Sharing one sled
  gives no access to the garage or to any other sled.
- Every record in later modules carries a `sled_id`, and its RLS policies call
  `private.has_sled_permission(sled_id, '<permission>')`. See
  [Building a record table](#building-a-record-table-for-a-later-module).
- **Ownership transfer** is deferred until after 1.0. The schema is ready for
  it: ownership is a single column (`sleds.owner_id`) derived from the garage,
  history is keyed by sled, and shares are per sled. A later migration will
  add a transfer function that moves the sled into the recipient's garage.
  Today the guard trigger refuses any change to `owner_id`.

## Roles and permissions

The owner role is implicit (garage owner). Shares grant `editor`, `mechanic`,
or `viewer`. `private.has_sled_permission()` is the single source of truth:

| Permission | Owner | Editor | Mechanic | Viewer |
|---|:-:|:-:|:-:|:-:|
| `view` – see the sled and its records | ✓ | ✓ | ✓ | ✓ |
| `edit_sled` – edit sled details | ✓ | ✓ | | |
| `add_records` – add maintenance/service records and notes | ✓ | ✓ | ✓ | |
| `edit_records` – edit any existing record | ✓ | ✓ | | |
| edit records **they created** – `can_modify_sled_record(sled_id, created_by)` | ✓ | ✓ | ✓ | |
| `soft_delete_records` / `restore_records` – move records to Recently Deleted and restore them | ✓ | ✓ | | |
| `manage_sled` – delete/restore/permanently delete the sled, sharing, ownership | ✓ | | | |

While a sled is in Recently Deleted, only `view` and `manage_sled` apply.

- **Owners** can delete and restore whole sleds and individual records.
- **Editors** (Decision 2, option A) can delete and restore individual
  records, but cannot move a whole sled to Recently Deleted, restore it,
  permanently delete it, or manage sharing.
- **Mechanics** (Decision 3) can create records and edit the records they
  created (`created_by` is set by the database and cannot be changed). They
  cannot delete or restore records (even their own), edit other people's
  records, delete or restore the sled, manage sharing, or transfer ownership.
- **Viewers** are read-only: no edits, deletions or restores.
- Every record deletion is a soft delete into Recently Deleted, restorable for
  30 days and audited (who deleted or restored it, and when).

Shares and invitations can only be changed through these functions, so
nobody can grant themselves access or raise their own role:

| Function | Who |
|---|---|
| `create_sled_invitation(sled_id, email, role, expires_in_days)` | Owner. Returns a one-time token; only its SHA-256 hash is stored. |
| `revoke_sled_invitation(invitation_id)` | Owner |
| `accept_sled_invitation(token)` | The invited person. Their account email must match and be confirmed. |
| `update_sled_share_role(share_id, role)` | Owner |
| `revoke_sled_share(share_id)` | Owner, or the shared user (to leave) |
| `reactivate_sled_share(share_id)` | Owner, after restoring a sled (see below) |
| `permanently_delete_sled(sled_id)` | Owner, only from Recently Deleted |

**Invitation emails** (Decision 7): 1.0 sends invitations by email and also
offers a copyable link. Email delivery belongs in a server-side route (or Edge
Function) that calls `create_sled_invitation` as the signed-in owner and sends
the returned token through a transactional email provider. The provider's API
key lives only in server environment variables, never in browser code. The
database design does not change: the token is returned once and only its hash
is stored. The provider is chosen when the sharing interface is built.

### Deleted sleds and sharing (Decision 6)

- Moving a sled to Recently Deleted immediately **suspends** every active share
  (`sled_shares.suspended_at`) and revokes pending invitations. Shared users
  lose all access through the API at once.
- Suspended shares are kept during the 30-day recovery period, so the owner
  can see who had access and with which role. Each shared user can see that
  their own share is suspended, so their devices can clear cached data.
- Restoring the sled does **not** reactivate anyone. The owner chooses who
  regains access with `reactivate_sled_share`, and can still change roles or
  revoke suspended shares. Shared users cannot reactivate themselves.
- If the sled is permanently deleted, its shares are deleted with it.

## Recently Deleted

- User-facing records have `deleted_at`/`deleted_by`. Setting `deleted_at`
  moves a record to Recently Deleted; clearing it restores it.
- Restores are allowed for 30 days (`private.recovery_window()`), and the
  database refuses them afterwards.
- Deleted sleds are hidden from shared users and are read-only until restored:
  `has_sled_permission` allows only `view` and `manage_sled` on them, so later
  modules cannot add or change their records.
- A sled cannot be restored into a garage that is itself in Recently Deleted.
  Restore the garage first, or restore the sled into another garage.
- In the app, the owner deletes a whole snowmobile with **Delete snowmobile**
  at the bottom of Edit details (after a confirmation), and restores it from
  the **Recently deleted** section of My Snowmobiles (shown only to the owner,
  only when there is one), using the rules above. Nothing is permanently
  deleted from the app.
- A garage row can never be removed while it still has sleds (no cascade), so
  a mistaken garage delete cannot wipe out sleds and their history.
- Permanent removal after 30 days (every Recently Deleted table, resolved
  invitations, revoked shares) is done by the Migration 8 cleanup, described
  in [cleanup.md](cleanup.md): report-only first, limited per run, and
  deletion only once separately authorized. `private.purge_expired_records()`
  runs the same guarded engine manually. Nothing is scheduled yet.
- Until Migration 8 is applied and deletion is authorized, rows past 30 days
  stay in the database (hidden, no longer restorable) and their Storage files
  stay too.

## Audit history

- `audit_log` records every insert and update (including deletes and restores)
  on garages, sleds, shares and invitations: who, when, which fields, and the
  previous and new values. Invitation token hashes are never recorded.
- It is written only by triggers. The API cannot insert, update or delete
  audit rows.
- Each row has a `category`, set by the table's trigger, which controls who
  can read it (Decision 5):

  | Category | Tables | Owner | Editor | Mechanic | Viewer |
  |---|---|:-:|:-:|:-:|:-:|
  | `garage` | garages | ✓ | | | |
  | `sharing` | invitations, shares (emails, user ids) | ✓ | | | |
  | `sled` | sleds | ✓ | ✓ | | |
  | `maintenance` | maintenance tables (migration 2) | ✓ | ✓ | own records | |

  "Own records" means rows whose `record_created_by` is the mechanic. This is
  copied from the record's `created_by`, which nobody can change. Editors and
  mechanics see history only while their share is active and the sled is not
  in Recently Deleted.
- **Personal library rows** (library tasks, packages and their items) belong
  to no sled. They are stored with `library_owner_id` and only that user can
  read them. Shared users never see the owner's library history.
- Retention: a sled's history is removed when the sled is permanently deleted
  or the owner's account is deleted. A user's library history is removed when
  their account is deleted.
- **Restoring a previous version** (Decision 6):
  `restore_record_version(audit_id)` puts back the values a reading,
  schedule, entry, entry task or entry part had before the change recorded in
  that audit row. Only people allowed to edit the record can use it (mechanics:
  their own records), deleted records must be restored first, and the restore
  is itself an audited update.

## Building a record table for a later module

Every table that stores records for a sled (service records, issues, parts,
setups, ride logs, ...) must follow this pattern, which
`supabase/tests/database/001_foundation.test.sql` exercises on a stand-in
table:

1. Columns: `id uuid`, `sled_id uuid not null references public.sleds (id) on
   delete cascade`, `deleted_at`, `deleted_by`, `created_at`, `created_by`,
   `updated_at`, `updated_by`, `version`.
2. Triggers:
   - `before insert or update`: `private.tg_sled_record_guard()`. Requires
     `add_records` to create and `can_modify_sled_record` to edit. Allows
     soft delete and restore only to owners and editors, within 30 days. Stops
     records moving to another sled, and makes deleted records read-only until
     restored.
   - `before insert or update`: `private.tg_stamp()`. Fills in the metadata
     and enforces the version check.
   - `after insert or update`: `private.tg_audit('maintenance')`, or another
     category if one is added.
3. Revoke all privileges from `anon` and `authenticated`, then grant
   `select, insert, update` to `authenticated`. Never grant `delete`.
4. RLS policies:
   ```sql
   -- select
   using (private.has_sled_permission(sled_id, 'view')
          and (deleted_at is null or private.has_sled_permission(sled_id, 'restore_records')))
   -- insert
   with check (private.has_sled_permission(sled_id, 'add_records'))
   -- update
   using (private.can_modify_sled_record(sled_id, created_by))
   with check (private.can_modify_sled_record(sled_id, created_by))
   ```

## Offline sync contract

- Every table has a `uuid` primary key that the device may generate, so records
  can be created offline.
- `version` starts at 1 and is incremented by the database whenever a row
  actually changes. Updates that change nothing keep the version, so they
  never create false conflicts. `updated_at` is set by the server.
- **Conflict detection:** every update must include the version the device
  last saw, for example `.update({ nickname, version: knownVersion })`. If the
  row has changed since, the database rejects the update with error code
  `PT409` (HTTP 409 through the API). The device then keeps both versions and
  asks the user; conflict records and resolution arrive in migration 8.
  Nothing is overwritten silently. An update that omits `version` cannot be
  checked, so the app's data layer must always send it.
- **Retries:** if a device's update succeeded but the response was lost, the
  retry gets `PT409`. The device should re-read the row: if it already matches
  the local edit, there is no conflict.
- **Revocation and deletion:** a revoked share stays visible to the affected
  user (with `revoked_at`) for 30 days. A suspended share stays visible (with
  `suspended_at`) until the owner reactivates or revokes it. On every sync, devices should also
  fetch the list of sled ids they can currently read (`select id from sleds`)
  and delete cached data for any sled not in it. This covers revoked access
  and sleds moved to Recently Deleted. The server refuses all access
  immediately either way.
- **Long offline periods:** permanently removed records leave no trace, so a
  device that has not synced for more than 30 days must do a full resync
  rather than an incremental one.
- **Incremental pulls:** `updated_at` is set when a transaction starts, so a
  slow transaction can commit a row with an `updated_at` older than a cursor a
  device has already used. Migration 8 must use an overlap window or a
  commit-ordered change feed, not a plain `updated_at > cursor` query.
- Indexes on `(owner_id, updated_at)` and `(user_id, updated_at)` support
  "changes since" queries.

## Maintenance logbook (Migration 2)

SledWerx is a personal maintenance book for owners of one or more sleds, not
repair-shop software: no work orders, assignments or shop scheduling.

| Table | Belongs to | Purpose |
|---|---|---|
| `sled_readings` | sled | Odometer miles and/or engine hours on a date. `odometer_reset` / `hour_meter_reset` mark a replaced or reset meter; `engine_event` marks an engine replacement or rebuild. |
| `maintenance_tasks` | user library **or** one sled | User-created tasks. Library tasks are reusable across the user's sleds; sled tasks let owners and editors add a task to one sled without touching the owner's library. There are **no built-in tasks or preset intervals**. |
| `maintenance_packages`, `maintenance_package_tasks` | user library | Reusable task lists. Private to their owner. |
| `maintenance_plans` | sled | The owner's interval for a task: **miles, engine hours and/or days**, any combination (at least one). Optional "last done" starting point. Owners and editors only. |
| `maintenance_entries` | sled | Logbook entry: date, title, done by (free text), notes, labor and other cost, completed (unticked = open checklist), and the reading logged with it. |
| `maintenance_entry_tasks` | entry | What was done: a task or free text. The task name is copied so history survives renames and deletions. |
| `maintenance_entry_parts` | entry | Parts used: name, brand, part number, supplier, quantity, unit cost. |

### Saving an entry: `save_maintenance_entry`

The app should save logbook entries with one call to
`save_maintenance_entry`, which saves the reading (optional), the entry, its
checklist tasks and its parts **in one transaction**. If anything fails
(validation, a reading lower than the history, a task the user may not use,
missing permission), **nothing is saved**.

```ts
const { data, error } = await supabase.rpc("save_maintenance_entry", {
  p_idempotency_key: key,            // crypto.randomUUID(), generated once per new entry
  p_sled_id: sledId,
  p_performed_on: "2026-08-01",
  p_title: "Chaincase service",
  p_done_by: "Me",                   // optional
  p_notes: null,                     // optional
  p_labor_cost: 30,                  // optional, USD
  p_other_cost: null,                // optional, USD
  p_completed: true,                 // false = open checklist
  p_reading: { odometer_mi: 1500, engine_hours: 60 },  // optional; also odometer_reset,
                                     // hour_meter_reset, engine_event, note, read_on
  p_tasks: [{ task_id }, { task_name: "Adjusted track tension", note: "Two turns" }],
  p_parts: [{ name: "Chaincase oil", part_number: "CC-1", quantity: 2, unit_cost: 11.25 }],
});
// data: { entry_id, reading_id, duplicate }
```

- **Permissions are not bypassed.** The function runs with the caller's own
  permissions (`SECURITY INVOKER`). Every row goes through the same RLS
  policies, guards, reading validation, versioning and audit triggers as a
  direct insert.
- **Duplicates.** Generate the idempotency key once per new entry and reuse
  it for retries (for example after a timeout or a double tap). A repeat
  returns the existing entry with `duplicate: true` and saves nothing. The key
  is stored as `maintenance_entries.client_request_id`, cannot be changed, and
  a unique index on `(created_by, client_request_id)` blocks duplicates even
  when two submissions arrive at the same moment. Keys are per user. Reusing
  a key for a different sled is rejected.
- **Limits.** At most 100 tasks and 100 parts per entry. Each task needs a
  `task_id` or a `task_name`.

Views (callers' RLS applies): `sled_reading_history` adds `total_mi` and
`total_engine_hours`. These are calculated, never stored, and continue
across meter resets. `maintenance_entry_costs` gives labor + other + parts
totals.

**Rules**
- Readings on the same meter never go down. A lower value must be recorded as
  a reset. A back-dated reading must fit the existing history. Reading
  changes are serialized per sled (a transaction-level advisory lock), so two
  simultaneous saves cannot each pass the check and together break it.
- Adding tasks or parts to an entry counts as changing that entry. Mechanics
  can add them only to entries they created; owners and editors can add them
  to any entry on the sled.
- An entry cannot be restored while its reading is in Recently Deleted.
  Restore the reading first.
- Deleting an entry sends its tasks and parts to Recently Deleted with it
  (restoring brings them back) but **never deletes its reading**. A reading
  used by an active entry cannot be deleted on its own.
- Deleting a task that is in use is allowed (the app shows a warning first).
  The task's active schedules and package memberships are deleted with it
  atomically, and restoring the task within 30 days restores them. Completed
  maintenance history keeps the task name. Schedules on a sled that is itself
  in Recently Deleted stay frozen with that sled.
- Shared users see the sled's tasks plus only those library tasks of the
  owner that are used on the shared sled. The rest of the owner's library and
  all packages stay private. Mechanics log work with existing tasks or free
  text, and cannot create tasks or schedules.
- Costs are USD. There is no currency setting.
- Engine hours: Decision 1 of Migration 2 approves engine-hour intervals.
  This replaces the original 1.0 note "no hour-based service reminders".
  The Maintenance Board (Migration 5) supports hours as well as miles and days.

## Snowmobile photos and `create_sled` (Migration 3)

`supabase/migrations/20261117150000_sled_photos_and_create_sled.sql`. Additive
only; Migrations 1 and 2 are unchanged.

- **`sleds.photo_path`**: the sled's photo in the private `sled-photos`
  bucket, named `<sled id>/<random uuid>.jpg` (or `.webp`). A check
  constraint requires the first segment to be the sled's own id, so a sled
  can never point at another sled's photo. Changes are audited like any
  other sled field.
- **Bucket `sled-photos`**: private, 5 MB per file, JPEG and WebP only. The
  app resizes photos in the browser (longest side 1600 px, re-encoded as
  JPEG, which also strips EXIF data such as GPS) and uploads them with the
  user's own session. Photos are shown through signed URLs valid for one
  hour.
- **Storage policies** (signed-in users only) reuse the sled permissions:

  | Action on a photo | Allowed for |
  |---|---|
  | View (and create signed URLs) | Anyone who can view the sled: owner, editor, mechanic, viewer |
  | Upload, replace, remove | Owner and editors (`edit_sled`), and not while the sled is in Recently Deleted |

  `private.photo_sled_id(name)` reads the sled id from an object name and
  returns null for anything that isn't a valid photo path, so such objects
  match no policy. Revoking or suspending a share removes photo access
  immediately.
- **`create_sled(p_make, p_model, p_model_year, p_odometer_mi, p_engine_hours,
  p_nickname, p_vin, p_read_on, p_garage_id)`** creates a sled and its first
  odometer/engine-hour reading in one transaction: both or neither. It runs
  as the caller (`SECURITY INVOKER`), so RLS and every existing trigger
  (ownership, audit, reading checks) apply unchanged. It defaults to the
  caller's oldest garage. The odometer is required (0 allowed); engine hours
  are optional; the date defaults to today and may be at most one day ahead
  (time zones ahead of UTC).
- **No future-dated readings** (`date_check` trigger on `sled_readings`):
  every write path (Update mileage, Fix last reading, `create_sled`,
  `save_maintenance_entry`, direct API calls) refuses a `read_on` more than
  one day past the database's UTC date. Migration 2 had no such rule, and a
  far-future reading would become the "latest" one and block every later
  real reading. The one day of slack covers time zones ahead of UTC; the app
  additionally checks against the user's own local date (browser time zone),
  so in practice no reading is dated after the user's today. Only new dates
  are checked: editing other fields of an existing reading is unaffected.
- **Reading corrections** in the app ("Fix last reading") use Migration 2's
  existing rules: owners and editors can correct or remove any reading,
  mechanics can correct only readings they added and cannot remove them.
  Removal is a soft delete. Every correction keeps the old values in the
  audit history and uses the row version (conflicts are refused).
- **Known limitation:** when a sled is permanently deleted (after 30 days in
  Recently Deleted, or by `permanently_delete_sled`), its photo file stays in
  the bucket until the Migration 8 cleanup, which removes files through the
  Storage API. Such files are unreachable: no sled matches their path.

## Service records (Migration 4)

`supabase/migrations/20261118090000_service_records.sql`. No new tables:
Phase 3 builds on Migration 2's logbook. Migrations 1-3 are unchanged.

- **Category** (`maintenance_entries.category`, optional): engine, drivetrain,
  track_suspension, fuel_oil, cooling, electrical, brakes, steering_skis,
  body_accessories, inspection, other.
- **No future service dates**: `performed_on` at most one day past the
  database's UTC date (same rule as readings).
- **`save_maintenance_entry(..., p_category)`**: Migration 2's function with a
  category added at the end. The old signature is dropped (the app is its
  only caller); everything else is identical.
- **`update_maintenance_entry(p_entry_id, p_version, ...)`** edits a whole
  record in one transaction, as the caller (RLS, guards, audit):
  - the record is version-checked; every edit sets `edited_at`, so the
    version changes even when only items or mileage changed;
  - the linked reading is **corrected in place** and follows the service
    date, so mileage history never gains stray readings;
  - tasks and parts with an id are updated, without an id added, and missing
    ones soft-deleted;
  - `p_reading => null` unlinks and soft-deletes the reading (owners and
    editors only).
- **Historical services**: a service's mileage is an ordinary reading dated
  with the service date. Readings are validated in date order (then entry
  time), so a 1,200 mi service from last season fits before today's 2,000
  mi reading, the current mileage stays 2,000, and a value that doesn't fit
  its neighbours is refused. Readings on the same day are ordered by when
  they were entered (accepted limitation).
- **Items follow their record**: tasks and parts of a service record can be
  edited, removed (soft delete), seen when removed and restored by anyone
  who may modify the record: owners, editors, and the mechanic who created
  it. The item guard is `private.tg_entry_items_guard()`; the view and edit
  policies use `private.entry_created_by(entry_id)`. Deleting a record, and
  deleting readings, keep Migration 1's rule (owners and editors only).

| Action on a service record | Owner / editor | Mechanic (own record) | Mechanic (other's) | Viewer |
|---|---|---|---|---|
| View, including costs | ✅ | ✅ | ✅ | ✅ |
| Log a new service | ✅ | ✅ | — | ❌ |
| Edit details, tasks, parts, costs | ✅ | ✅ | ❌ | ❌ |
| Correct mileage / hours | ✅ | ✅ | ❌ | ❌ |
| Remove the mileage (reading) | ✅ | ❌ | ❌ | ❌ |
| Delete the record | ✅ | ❌ | ❌ | ❌ |

## Maintenance Board (Migration 5)

`supabase/migrations/20261119090000_maintenance_board.sql`. No new tables:
the board is **calculated** from the schedules (`maintenance_plans`) and the
service history every time it is read, so there is nothing to keep in sync
and no stored reminders. Editing, deleting or backdating a service updates the
board automatically. Migrations 1-4 are unchanged.

- **Schema changes to `maintenance_plans`:**
  - `season_due_month`, `season_due_day` (both or neither): "once a season,
    due by Nov 1". Seasons run July to June. Feb 29 is accepted and treated
    as Feb 28 in years without it.
  - Migration 2's rule "at least one interval" (`maintenance_plans_check`) is
    replaced by `maintenance_plans_season_check`: a plan may now have no
    interval at all, which keeps the task on the board as "Not scheduled".
  - `last_done_on` (the "done before SledWerx" starting point) cannot be in
    the future (trigger `date_check`, same one-day margin as readings).
- **`public.maintenance_board`** (view, `security_invoker = true`, so the
  caller's RLS applies; `select` for `authenticated` only). One row per active
  plan with: last done (date, mileage, hours and whether it came from a
  service or the "done before" starting point), next due (date, mileage,
  hours), remaining, the warning window used, `status`, `status_rank` and
  `urgency`.
- **What counts as done**: a task linked to the board task (`task_id`) and
  ticked done, on a completed, non-deleted service record. The newest by
  service date wins; a "done before SledWerx" date counts only if no service
  is newer. Free-text tasks with the same name do not count.
- **Mileage is never estimated.** A completion's mileage and hours are the
  service's own reading (lifetime totals, so meter resets and engine
  replacements are handled). A service without mileage shows "Mileage
  unknown" (`mileage_unknown = true`); a nearby reading is never used.
- **Status** (`status_rank` sorts the board; `urgency`, the share of the
  interval left on the closest dimension, sorts within a rank):

  | Status | Colour | Rank |
  |---|---|---|
  | `overdue` | red | 0 |
  | `no_record` (scheduled, never done, no starting point) | yellow, first | 1 |
  | `upcoming` (inside the warning window) | yellow | 1 |
  | `mileage_unknown` (nothing else to measure) | yellow | 1 |
  | `good` | green | 2 |
  | `unscheduled`, `paused` | grey | 3 |

- **Warning window**: 10% of the interval, at least 50 mi, 2 hrs or 7 days,
  and at most 30 days. Seasonal items warn 30 days before their date. The
  values come from `private.maintenance_warning_settings(user_id)`, so
  per-user settings can be added later by changing only that function (and a
  settings table) without changing the view or the app.
- **Mark Done** is an ordinary service record created with
  `save_maintenance_entry` (Migration 4). Completing several tasks, or a
  package, creates one record. All the usual rules apply: RLS, audit,
  idempotency key, no future dates, mileage validated against the history.

| Action on the board | Owner / editor | Mechanic | Viewer |
|---|---|---|---|
| See the board | ✅ | ✅ | ✅ |
| Mark tasks done (creates a service record) | ✅ | ✅ | ❌ |
| Add, schedule, pause, remove | ✅ | ❌ | ❌ |

## Garage Board (Phase 5, no migration)

The Garage Board (`/garage/board`) shows every sled the user can see and its
maintenance, like a dry-erase board on the garage wall. It adds **no tables,
views, functions or policies**:

- It reads `maintenance_board` (Migration 5) for all visible sleds in one
  query (`sled_id in (...)`). The view is `security_invoker`, so RLS returns
  exactly the sleds the user owns or that are shared with them.
- Done and Complete package call the same `completeTasks` action as the
  sled's own Maintenance Board, which saves an ordinary service record with
  `save_maintenance_entry`. There is no second maintenance system.
- Garage Board settings are kept in `user_preferences.garage_mode`
  (Migration 1), private to the user (RLS). The app merges each change into
  the existing object:
  - `layout`: `"cards"` (default) or `"compact"`;
  - `keyboard`: the Wall Display on-screen keyboard, `true` (default) or
    `false` (Phase 5.1).

Tests: `supabase/tests/database/007_garage_board.test.sql` (multi-sled reads
follow sharing, a mechanic's completion updates the shared sled's board, the
preference is private).

## Mileage and engine-hour updates (Phase 5.1, no migration)

"Update mileage / hours" (sled page and Garage Board) inserts an ordinary
`sled_readings` row through the `updateMeters` server action, as the user, so
RLS, the audit log and Migration 2's reading rules all apply. Earlier readings
are never changed.

- A value equal to the current reading is treated as unchanged and not saved
  again, so an hours-only update stores only hours (`odometer_mi` null). If
  nothing changed, nothing is saved.
- A normal update can't be lower than the current reading. The action says so
  next to the field; the rule itself is the database's reading-order trigger
  (`private.tg_sled_readings_order`), which checks each meter on its own,
  across the whole history (backdated readings must fit between their
  neighbours) and for every caller.
- A lower value is only possible as a meter reset or replacement
  (`odometer_reset` / `hour_meter_reset`, Migration 2), which the dialog
  requires the user to confirm explicitly. Lifetime totals carry on.
- Done and Complete package can save optional notes, in the service record's
  existing `notes` field (`save_maintenance_entry`'s `p_notes`).

Tests: `supabase/tests/database/008_meter_updates.test.sql`.

## Issue log (Migration 6)

**Status: applied to production manually on 2026-11-18** through the SQL
Editor, in one transaction, with the history row
`20261120090000 sled_issues` added to `supabase_migrations.schema_migrations`
so the Supabase CLI sees it as applied. Verified afterwards: both tables
exist with RLS enabled, the `issue-photos` bucket is private, the migration
is recorded, the API schema cache was reloaded, and Security Advisor showed
0 errors (11 warnings).

`supabase/migrations/20261120090000_sled_issues.sql`. Additive only:
Migrations 1-5 are unchanged, except that `restore_record_version` also
accepts the two new tables.

- **`sled_issues`**: title (1-200), description (10,000), `priority` (`low`,
  `medium`, `high`, `critical`), `status` (`open`, `resolved`), `reported_on`
  (no future dates), `odometer_mi` (a **copy** of the reading when noticed,
  editable; it never creates a reading), and the resolution: `resolved_on`
  (not before `reported_on`, no future dates), `resolution_notes`,
  `resolved_by` (set by the database) and `resolved_entry_id`.
- **Resolving by a service record** stores only a link
  (`resolved_entry_id`). When the link is set, the record must be on the
  same sled, completed and not deleted. Nothing about the service is copied;
  the service history shows "Resolved issue: …" by looking the issues up. If
  the linked record is deleted later, the issue stays resolved (and the link
  works again if the record is restored).
- **`sled_issue_photos`**: up to 6 active photos per issue, files in the
  private **`issue-photos`** bucket at `<sled id>/<issue id>/<uuid>.jpg`
  (5 MB, JPEG/WebP, resized in the browser like sled photos, GPS removed).
  Photos follow their issue into Recently Deleted and back.
- Both are record tables (see "Building a record table"): sharing RLS,
  Migration 1's record guard, version checks, audit (`maintenance`
  category), Recently Deleted. Nobody can hard-delete them.

| Action on an issue | Owner / editor | Mechanic | Viewer |
|---|---|---|---|
| See issues, photos and history | ✅ | ✅ | ✅ |
| Report an issue | ✅ | ✅ | ❌ |
| Edit, resolve, reopen, add photos | ✅ any | own issues | ❌ |
| Delete / restore issues, remove photos | ✅ | ❌ | ❌ |

Storage policies (`issue-photos`): view = anyone who can view the sled;
upload = whoever may edit that issue (`private.can_add_issue_photo`); remove
= owners and editors. Like sled photos, files of permanently deleted records
stay until the planned storage cleanup (unreachable by anyone).

On the Garage Board an unresolved **Critical** issue shows a red "Not ready
to ride" warning. It does not change the maintenance status or calculations.

Tests: `supabase/tests/database/009_issues.test.sql`; rollback test
`scripts/test-migration-6-rollback.sh`.

## Suspension setup & tuning (Migration 7)

**Status: applied to production manually on 2026-11-18** through the SQL
Editor, in one transaction, with the history row
`20261121090000 suspension_tuning` added to
`supabase_migrations.schema_migrations` so the Supabase CLI sees it as
applied. Verified afterwards: all five tables exist with RLS enabled, the
`suspension-photos` bucket is private (5 MB, JPEG/WebP) with its three
storage policies, the migration is recorded, the API schema cache was
reloaded, anonymous users cannot execute `save_suspension_revision`, and
Security Advisor showed 0 errors (11 warnings).

`supabase/migrations/20261121090000_suspension_tuning.sql`. Additive only:
no existing table, column, policy, trigger or function is changed.

- **`suspension_settings`**: the sled's one master list of settings. Every
  sled starts **empty**: there are no templates and no factory values. Each
  setting has a `name` (1-80, unique per zone), a diagram `zone`
  (`front_left_shock`, `front_right_shock`, `front_general`,
  `rear_front_shock`, `rear_rear_shock`, `rear_springs_limiter`,
  `rear_general`), a `value_type` (`number` or `text`), an optional free-text
  `unit` (clicks, turns, mm, in, PSI or anything else), `position` and notes.
- **`suspension_setups`**: named setups (unique per sled). At most one
  active setup per sled (`suspension_setups_one_active`). A new setup is not
  activated automatically. The active setup cannot be deleted; another
  setup must be activated first, and nothing is activated for you.
- **`suspension_revisions`**: append-only snapshots of a setup's values.
  `setting_values` is `{setting id: {value, name, zone, unit, type}}`, so
  history still reads correctly after a setting is renamed or deleted. The
  database numbers revisions, checks every value against its setting (numbers
  only for number settings, 200 characters at most, settings of the same
  sled only), and refuses any change to a saved revision. Mileage and engine
  hours are **copies** (prefilled by the app, editable) and never create or
  change a reading. Revisions are deleted and restored only together with
  their setup.
- **`suspension_feedback`**: any number of entries per revision: ride date
  (not in the future), `improved` / `worse` / `no_change`, optional note.
- **`suspension_photos`**: reference photos on a setting or adjustment photos
  on a revision (exactly one), at most 6 active per parent. Files are in the
  private **`suspension-photos`** bucket at
  `<sled id>/<setting or revision id>/<uuid>.jpg` (5 MB, JPEG/WebP). It is
  separate from `issue-photos` and `sled-photos`.
- All five are record tables (see "Building a record table"): sharing RLS,
  the record guard, version checks, audit (`maintenance` category), Recently
  Deleted. Nobody can hard-delete them. Deleting a setup takes its revisions,
  feedback and adjustment photos along (and restoring brings them back);
  deleting a setting takes its reference photos along.

Functions (signed-in users only; each re-checks permission):

| Function | What it does |
|---|---|
| `create_suspension_setup(sled, name, notes?, copy_from_revision?)` | New setup with revision 1 (blank, or a copy of a revision of the same sled) |
| `activate_suspension_setup(setup)` | Makes this setup the only active one on its sled |
| `save_suspension_revision(setup, base_revision, changes, note?, odometer?, hours?, idempotency_key)` | Records an adjustment: unchanged values carry forward, `null`/blank clears. Refuses with `PT409` if someone saved since `base_revision`, and with "Nothing changed." if nothing did. Repeating a key returns the saved revision |
| `restore_suspension_revision(revision, note?, odometer?, hours?, idempotency_key)` | Saves a **new** revision with an earlier revision's values (settings that were deleted since are left out). Nothing is erased |

| Action | Owner / editor | Mechanic | Viewer |
|---|---|---|---|
| See settings, setups, history, feedback, photos | ✅ | ✅ | ✅ |
| Add, rename, reorder, delete settings; reference photos | ✅ | ❌ | ❌ |
| Create, rename, activate, delete, restore setups | ✅ | ❌ | ❌ |
| Record adjustments, restore a revision | ✅ | ✅ | ❌ |
| Add feedback and adjustment photos | ✅ | ✅ | ❌ |
| Edit feedback and photo details | ✅ any | own | ❌ |
| Remove feedback and photos | ✅ | ❌ | ❌ |

People the sled is not shared with, and signed-out visitors, see nothing.
Storage policies (`suspension-photos`): view = anyone who can view the sled;
upload = whoever may add that kind of photo (`private.can_add_suspension_photo`);
remove = owners and editors.

### Photo uploads and leftover files

Photos are added by the app in this order (`addSuspensionPhotos` in
`src/lib/suspension/photo-upload.ts`):

1. **Check first** (server): the setting or revision still exists, the user
   may add this kind of photo, and how many more fit (6). If not, nothing is
   uploaded.
2. **Resize** in the browser (non-images are refused here, before upload).
3. **Upload** the file, then **save its record**. A failed save is tried
   once more (a repeat of a save that did go through is recognised).
4. If the record still can't be saved, **owners and editors** remove the file
   again. **Mechanics can't**: the storage policy lets only owners and editors
   delete files, and that is deliberately not widened. Their file stays in
   the bucket, unlisted and unreachable from the app, and the app says so.

A record without a file can't happen (the record is saved only after the
upload). A file without a record (a mechanic's, after step 4, or any file
whose record was later purged) is removed by the Migration 8 cleanup
([cleanup.md](cleanup.md); decision: option A, no storage policy change). Tests:
`src/lib/suspension/photo-upload.test.ts` (order, retry, cleanup by role) and
the photo tests in `e2e/suspension.spec.ts` (real storage policies: the
owner/editor cleanup works, a mechanic's file stays unreferenced).

Restoring removed photos from the app is deferred to a future release
(Checkpoint 7 decision); removed photos stay in Recently Deleted in the
database for 30 days. The features, roles and screens are described in
[suspension-tuning.md](suspension-tuning.md).

Not included (future phase): test sessions and manual ride logs. See also
the purge gap under "Recently Deleted".

Tests: `supabase/tests/database/010_suspension.test.sql`; rollback test
`scripts/test-migration-7-rollback.sh`.

## Suspension Quick Tune (Migration 9)

`20261123090000_suspension_quick_tune.sql`, additive, **not applied to
production** (needs approval; the app shows a notice until it is). Product
behaviour: [suspension-tuning.md](suspension-tuning.md).

| Object | What |
|---|---|
| `suspension_revisions.config_number` | Sled-wide number ("Trail N"), assigned by the `number` trigger under a per-sled lock; unique per sled; never reused. Existing revisions are numbered in save order by the migration. |
| `suspension_revisions.ski_model`, `carbide_length` | Equipment snapshot (`ca_pro_xpt` / `ca_pro_xcs`; `6` / `7.5` / `9`); null = not recorded. Defaults to the installed equipment. Immutable like the rest of a revision. |
| `suspension_revisions.based_on_revision_id` | What a configuration was made from (no foreign key, so purges never touch history). |
| `sled_suspension_state` | One row per sled: `active_revision_id` and the installed `ski_model` / `carbide_length`. RLS: everyone on the sled reads it; nobody writes it directly. Backfilled for existing sleds (active setup's latest revision). |
| `suspension_feedback.conditions`, `high_temp_f` | Trail conditions (subset of five) and the day's high in °F (−60 to 120). Rating check widened to `liked`/`neutral`/`disliked` plus the earlier three. |
| `save_suspension_configuration(sled, base, changes, ski, carbide, note, odometer, hours, key)` | Next configuration from the active one (must equal `base`, else PT409); refuses "Nothing changed."; idempotent by key; updates the state. Owners, editors, mechanics. |
| `activate_suspension_configuration(revision, equipment_installed)` | Makes an existing configuration active; never creates one; other equipment needs `equipment_installed = true` (else error hint `equipment_mismatch`), then the installed equipment follows. Owners, editors, mechanics. |
| `quick_tune` trigger on `suspension_setups` | The setup holding the active configuration can't go to Recently Deleted. |

Both functions are `SECURITY DEFINER` (mechanics may record and switch
configurations but may not write the state row or setups directly): each
checks `auth.uid()` and the sled permission first, and the revision triggers,
Migration 1's guard included, still run for the caller. `anon` can execute
neither. Migration 7's functions keep working (their revisions are numbered
too). Migration 8: `sled_suspension_state` gets the `cleanup_count_deletes`
trigger, so the cleanup registry stays complete.

Tests: `supabase/tests/database/014_suspension_quick_tune.test.sql`; rollback
`supabase/rollback/20261123090000_rollback.sql` and
`scripts/test-migration-9-rollback.sh` (also checks the numbering of existing
data on re-apply).

## Measurement photos (Migration 10)

`20261124090000_suspension_measurement_photos.sql`, additive, **not applied
to production** (needs approval). Product behaviour:
[suspension-tuning.md](suspension-tuning.md#measurement-photos-migration-10).

| Object | What |
|---|---|
| `sled_measurement_photos` | One row per (configuration `revision_id`, `setting_id`, `slot` 1/2); `path` of an immutable file in `suspension-photos` (`<sled>/<revision it was uploaded to>/<uuid>.jpg`; several rows may share it); `carried_from_id` (informational). Record-table pattern; unique active slot per measurement. |
| `add_suspension_measurement_photo(revision, setting, path)` | Next free slot; refuses a third (`At most 2 photos per measurement.`); a repeat with the same file returns the saved row. Owners, editors, mechanics. |
| `replace_suspension_measurement_photo(photo, version, path)` | Old row to Recently Deleted, new row in the same slot; other configurations untouched. Owners and editors. |
| `save_suspension_configuration` (re-created) | Same as Migration 9, plus: copies the base configuration's active photo rows to the new configuration. |
| `cascade_measurement_photos` trigger | A configuration moved to Recently Deleted with its setup takes its photo rows along (and back). |
| Migration 8 registries | `sled_measurement_photos` is purged (expiry `deleted_at`), counted, and its `path` is a reference column with the claim guard. |

Storage policies are unchanged: uploads use the configuration's folder, which
the existing policies already allow (everyone on the sled views; owners,
editors and mechanics upload; owners and editors remove). Tests:
`supabase/tests/database/015_measurement_photos.test.sql`; rollback
`supabase/rollback/20261124090000_rollback.sql` and
`scripts/test-migration-10-rollback.sh`.

## Measurement photo access (Migration 11)

`20261125090000_measurement_photo_access.sql`, applied to production. Replaces two functions; no table, policy or data changes.

- `private.suspension_photo_sled_id(name)` (used by the suspension-photos
  storage policies) also resolves a file that a measurement photo row of the
  same snowmobile refers to. Without it, a file carried forward from a
  configuration that is later purged could no longer be opened. Access is
  not widened: still that snowmobile, still its sharing permissions.
- `private.tg_sled_measurement_photos_check()` accepts such a file too.
  Without it, carrying photos forward from that configuration would make
  every later save of the snowmobile fail.

Reachable today only through direct API calls (the app always saves a new
configuration into its base's setup, and a setup's configurations are only
ever deleted together); fixed before photo uploads and cleanup deletion are
turned on. Tests: `016_measurement_photo_cleanup.test.sql` (fails without
this migration), `src/lib/cleanup/measurement-photos.integration.test.ts`;
rollback `supabase/rollback/20261125090000_rollback.sql` and
`scripts/test-migration-11-rollback.sh`.

## Suspension Measurement / Turns (Migration 12)

`20261126090000_suspension_turns.sql`, applied to production. Additive; compatible with the app before and after it (apply it
before merging the code that uses it). Plan and decisions:
[development-plan.md](development-plan.md).

- `suspension_settings.input_methods`: `measurement` (default, every
  existing setting) | `turns` | `both`; turns need a number setting. Trigger
  `turns_guard`: a setting can't go back to Measurement only while its active
  Trail shows turns instead of a measurement (Turns only → Both → record the
  measurement → Measurement only works, keeping the history).
- `sled_turn_adjustments` (one signed amount per Trail per setting, never
  changed), `sled_trail_settings` (per Trail, per turns-tracked setting:
  cumulative turns, documented measurement, Measurement Needed, photo
  required), `sled_measurement_records` (each documented measurement and
  correction, never changed). Readable by everyone on the snowmobile;
  written only by the functions below; no anonymous access. Removed with
  their Trail, setting or snowmobile (counted by the Migration 8 cleanup).
- `sled_measurement_photos.outdated`: set on a photo carried forward for a
  setting whose value changed (measurement or turns) in that save.
- `save_suspension_configuration(…, p_turns)` (new 10-argument function;
  the 9-argument one now calls it with no turns). Turns: setting → signed
  amount, two decimals, 0 = no change. Refuses a value and turns for the same
  setting, turns on Measurement only settings, values for Turns only
  settings, and a new value while turns are outstanding. A turned setting's
  value is blank; cumulative turns add up (restarting after a documented
  measurement); Both settings get Measurement Needed and a photo
  requirement. Unchanged settings carry their status forward (a photo
  requirement only while unmet); a documented measurement becomes the next
  Trail's value.
- `record_suspension_measurement(trail, setting, value)`: the active Trail
  only, Both settings with turns on that Trail; adds a record, clears
  Measurement Needed; corrections allowed; never creates or changes another
  Trail. Owners, editors and mechanics.
- `suspension_trail_status(trail ids)` (SECURITY INVOKER): per setting,
  cumulative turns, measurement, Measurement Needed and Photo Needed. Photo
  Needed is derived: a photo requirement and no active photo of the Trail's
  own (not carried forward) for that setting, so removing the last one
  brings it back and restoring or replacing clears it.
- `add_suspension_measurement_photo`: when both slots are full, a new photo
  takes the place of an outdated inherited photo, through
  `private.add_photo_in_outdated_slot`, which removes that row and adds the
  new one together (never a removal on its own). Only that Trail's reference
  copy goes; the Trail it came from, any Trail carried from it
  (`carried_from_id` has no foreign key) and the file are untouched.
  Otherwise unchanged; still at most 2 photos per measurement.

Tests: `017_suspension_turns.test.sql`; rollback
`supabase/rollback/20261126090000_rollback.sql` and
`scripts/test-migration-12-rollback.sh`.

## Maintenance inspection & replacement tracking (Migration 13)

`20261127090000_maintenance_inspections.sql`, **applied to production**
(PR #24). Additive; every existing schedule keeps tracking
replacement only and is calculated exactly as before. Plan and decisions:
[development-plan.md](development-plan.md#2-maintenance-inspection--replacement-tracking).

- **A Check is a service record** (Decision A): category `inspection`,
  title "Inspection", whose items carry `maintenance_entry_tasks.outcome`
  (`good` / `needs_replacement`; only on done items). An item without an
  outcome is done / **Replaced**, as before. `save_maintenance_inspection(key,
  sled, date, checks, reading, notes, done_by)` saves one record for one or
  many checks (Quick Check) through `save_maintenance_entry`, as the caller:
  readings, idempotency, RLS, audit, editing and Recently Deleted all apply.
- **`maintenance_plans`**: `tracks` (`replacement` default / `inspection` /
  `both`); the inspection schedule `inspect_interval_mi/hours/days`,
  `inspect_season_month/day` with `inspect_season_kind`, and
  `inspect_each_reading` (Every Mileage Update, Decision C: due once a
  mileage reading newer than the last check exists; engine-hours-only
  readings don't count); the existing
  interval columns stay the replacement schedule, with `replace_as_needed`
  and `season_kind` (`season` / `preseason` / `postseason`, Decision B); an
  inspection starting point `inspect_baseline_on/mi/hours`; and a kind for
  both starting points (`known` / `tracking`: a tracking start is never shown
  as a replacement).
- **`maintenance_board`** keeps its columns and adds: `replace_status`
  (`as_needed` when replaced as needed), `last_checked_*`,
  `last_check_outcome`, `needs_replacement` (a check said Needs Replacement
  and nothing was replaced since; a later Good check does not clear it), the inspection schedule's due and remaining
  values, `inspect_due_on_reading`, `inspect_status` (`overdue`, `due`,
  `initial_check`, `upcoming`, `mileage_unknown`, `good`, `unscheduled`,
  `paused`), `item_rank` (Needs Replacement first) and `component_mi` /
  `component_since`. Replaced resets both schedules; Checked only the
  inspection one. For an inspection only item, earlier completions count as
  checks (Decision D). Everything is calculated when read; nothing is stored.

Tests: `018_maintenance_inspections.test.sql`; rollback
`supabase/rollback/20261127090000_rollback.sql` and
`scripts/test-migration-13-rollback.sh`.

## Inspection starting point time (Migration 14)

`20261128090000_inspection_baseline_time.sql`, **applied to production**
(PR #26). Additive, and limited to Every Mileage Update:

- **`maintenance_plans.inspect_baseline_at`**: when the inspection starting
  point (`inspect_baseline_on/mi/hours/kind`) was last set. A trigger
  (`inspect_baseline_time`) sets it to the transaction time whenever the
  starting point is set or changed, keeps it on any other edit (schedule,
  pausing, notes, re-saving the same starting point) and clears it when the
  starting point is removed. Clients cannot set it.
- **`maintenance_board`** is re-created with exactly the same 73 columns; the
  only change is that the inspection starting point uses
  `inspect_baseline_at` as its time. So Every Mileage Update counts a mileage
  reading recorded after a starting point, even on the same day; a reading
  recorded before it does not, and engine-hours-only readings still don't
  count. A check still resets it (its record's time is newer).
- Existing starting points keep `inspect_baseline_at` empty and are compared
  by date only, exactly as before. No existing data is changed.

Tests: `020_inspection_baseline_time.test.sql`; rollback
`supabase/rollback/20261128090000_rollback.sql` and
`scripts/test-migration-14-rollback.sh`.

## Suspension setup management (Migration 15)

`20261130090000_suspension_setup_management.sql`, **applied to production**
(PR #31). Development plan item 4. Existing Trails and setups are not changed:
every existing Trail stays a finalized Trail with its number.

- **Initial setup draft.** `suspension_revisions.is_draft`: while a
  snowmobile has no Trails, its first configuration can be a draft, with no
  Trail number (`config_number` is now empty for drafts only). It may be
  incomplete and is updated in place (values, note, meters, skis and
  carbides); measurement photos attach to it as to any Trail. It is never
  active, takes no ride evaluations and creates no Trails. At most one per
  snowmobile, none once it has Trails, and no Trail can be saved while one
  exists.
  - `save_suspension_draft(sled, changes, ski, carbide, note, odometer,
    hours, version)`: creates the draft (and the hidden setup) or merges into
    it; stale `version` → `PT409`. Note `''` clears it; empty arguments keep
    what was there. Also records the installed skis and carbides. Owners,
    editors and mechanics (a mechanic only on a draft they started).
  - `finalize_suspension_draft(revision, version, confirm)`: needs
    `confirm`; gives it the next number (Trail 1 on a new setup) and makes it
    active.
- **Deleting one Trail.** `delete_suspension_trail(revision, version,
  next_active, equipment_installed)` (owners and editors; also discards a
  draft): the Trail goes to Recently Deleted with its ride evaluations,
  photos and measurement photos. The active Trail needs `next_active` (hint
  `choose_next_active`), which is activated first with the usual equipment
  check. The last Trail can't be deleted on its own (hint `last_trail`).
  Restoring it brings everything back and never changes the active Trail.
  Later Trails are untouched; numbers are never reused, even after a deleted
  Trail is permanently removed: `private.suspension_setup_numbers` keeps each
  setup's highest number given (filled from the existing Trails, written only
  by the numbering trigger, not readable by users).
- **Deleting the setup.** `delete_suspension_setup(sled, confirm)` (owners and
  editors): every Trail, the draft, evaluations, photos and turns history go
  to Recently Deleted with the setup; the settings list and the installed
  skis and carbides stay. Without `confirm` it is refused (the app shows the
  counts itself before asking). The next
  initial setup starts again at Trail 1 (numbers are unique per setup now).
- **Accepted limitation:** `save_suspension_configuration` still accepts a
  first Trail while the snowmobile has no Trails and no draft. The app never
  does this (Trail 1 comes from finalizing the initial setup, and its server
  action refuses a first Trail); closing it in the database would need a
  migration, which was not added (approved 2026-11-30).
- **Restoring a setup** is refused (hint `setup_conflict`) while a newer
  setup has Trails or their numbers would clash, and while a draft exists
  (`draft_exists`). Then its newest Trail becomes active if none is. Setups
  deleted before Migration 15 restore as before.
- **Two devices at once.** Everything that changes which Trails exist or
  which one is active (draft saves, finalizing, deleting or restoring a
  Trail, activating, deleting or restoring a setup) holds the snowmobile's
  suspension lock and reads the Trail again under it, so a device that had to
  wait never acts on what it read before (tested with two real sessions in
  `scripts/test-suspension-concurrency.sh`).
- **Cleanup.** `restored_from_revision_id` loses its foreign key (like
  `based_on_revision_id`), so permanently deleting a Trail that a surviving
  Trail was restored from never fails. Files stay while any row of any Trail
  refers to them (Migrations 8 and 11, unchanged); a later Trail's inherited
  measurement photos are its own rows.

Tests: `021_suspension_setup_management.test.sql`,
`scripts/test-suspension-concurrency.sh`; rollback
`supabase/rollback/20261130090000_rollback.sql` and
`scripts/test-migration-15-rollback.sh`.

## Snowmobile photo framing (Migration 16)

`20261201090000_sled_photo_framing.sql`, **applied to production** (PR #35).
Development plan item 5. Additive: every existing snowmobile gets the
defaults, which are exactly how photos look today.

- **`sleds.photo_fit`** (`fill`, the default, or `fit`),
  **`photo_focus_x` / `photo_focus_y`** (the focal point, 0–100 %, default
  50) and **`photo_zoom`** (1–3, default 1, around the focal point in Fill).
  The app applies them with CSS (`object-position` and a scale anchored at
  the focal point), so the uploaded file is never changed, copied or
  processed, one framing serves every card shape, and Fill never shows empty
  space.
- A snowmobile without a photo has the default framing (check
  `sleds_photo_framing_needs_photo`), and the `photo_framing` trigger resets
  the framing whenever the photo is replaced or removed. The framing of a new
  photo is saved in its own update after the photo is attached (Add
  snowmobile: create, upload, attach, then framing).
- Who may change it: owners and editors (the existing update policy on
  `sleds`); the version check and audit history apply as for any edit.

Tests: `022_sled_photo_framing.test.sql`; rollback
`supabase/rollback/20261201090000_rollback.sql` and
`scripts/test-migration-16-rollback.sh`.

## Snowmobile photo zoom range (Migration 17)

`20261202090000_sled_photo_zoom_range.sql`, **applied to production**
2026-12-01 (five-step process; verification 47/47; #38).
After live acceptance testing showed 1.0x (the photo covering the card) was
too tight for real photos, the zoom range becomes **0.25–3** (was 1–3), so a
photo can be zoomed out in Custom (stored as `photo_fit` `fill`); the
uncovered part of the card shows the card's own dark background. Only
`sleds_photo_zoom_check` changes. Every existing value stays valid and
nothing is updated, so unadjusted photos keep their appearance; the focal
point stays 0–100 %, so a zoomed-out photo stays within its card.

Tests: `023_sled_photo_zoom_range.test.sql` (`022` checks whichever lowest
zoom applies); rollback `supabase/rollback/20261202090000_rollback.sql` and
`scripts/test-migration-17-rollback.sh`.

## Every Mileage Update counts mileage increases (Migration 18)

`20261203090000_every_mileage_update.sql`, **applied to production**
2026-12-02 (five-step process; verification 27/27; #46); live acceptance
testing approved 2026-12-02.
Fixes a bug found in live acceptance testing (2026-12-02): with two Every
Mileage Update checks due at 10 mi, checking the first and then the second at
the same 10 mi made the first due again.

- **Cause.** Every service record or check saved with a mileage stores its own
  reading (Migration 2; unchanged), and Migration 13's rule counted any mileage
  reading newer *in time* than the last check, even at the same mileage.
- **Fix.** `maintenance_board` is re-created with exactly the same 73 columns.
  Every Mileage Update is due only once the snowmobile's cumulative mileage
  (`sled_reading_history.total_mi`, across odometer resets and replacements)
  is greater than the mileage the schedule counts from:
  - a check, replacement or service: the total mileage of its own reading;
  - "Start tracking now": the total of the latest reading at or before that
    moment;
  - a known starting point: the miles entered;
  - nothing recorded with it (e.g. a check saved with the mileage unknown):
    the total of the latest reading at or before it;
  - no mileage at all yet: the first newer mileage reading (as before).
  Several checks or records saved at the same mileage, re-saved or edited
  records at an unchanged mileage, backdated records and engine-hours-only
  updates don't make it due. Correcting or removing a reading recalculates it.
  Every other schedule (mileage, engine hours, days, season, replacement) is
  calculated exactly as before.
- **Existing data.** Nothing is changed or rewritten, and readings are stored
  exactly as before (several records at the same mileage still each keep
  their own reading). The board is calculated, so snowmobiles already showing
  a check due from same-mileage readings are corrected as soon as it's
  applied, without completing anything again.
- **Known limitation.** A starting point entered by hand ("Known", with
  miles) stores the odometer as typed. After an odometer reset or replacement
  that number is the new meter's reading, not the cumulative total, so the
  check can show as due early until it is next checked. Replacement schedules
  with a hand-entered starting mileage already work the same way.

Tests: `024_every_mileage_update.test.sql` (the reported steps, a service
record saved and edited at the same mileage, engine-hours-only updates, a
check at a higher mileage, a corrected and a removed reading, an odometer
replacement, a backdated record, a check with the mileage unknown, and other
schedules); `e2e/inspections.spec.ts` (the reported steps on the Maintenance
Board and the Garage Board, Compact, the Wall Display and Garage Mode);
rollback `supabase/rollback/20261203090000_rollback.sql` and
`scripts/test-migration-18-rollback.sh`.

## Maintenance package templates (Migration 19)

`20261205090000_maintenance_package_templates.sql`, **not applied to
production** (Item 7a, PR A; awaiting the five-step process). Plan:
[maintenance-packages-plan.md](maintenance-packages-plan.md). The paused
sharing migration (`20261204090000`, draft PR #50) is not part of it.

- **Template settings.** `maintenance_package_tasks` gains the board's 15
  schedule columns (`tracks`, the replacement and inspection intervals,
  seasons and kinds, `replace_as_needed`, `inspect_each_reading`). Their
  types, defaults and check constraints are identical to
  `maintenance_plans`; a test compares every check definition, so the two
  cannot drift apart. Starting points, `paused` and `notes` are not template
  settings. `settings_updated_at` is set by a trigger. At most 200 active
  tasks per package, whenever a task becomes active: added, restored on its
  own, or restored with its package. The trigger locks the package row before
  counting, so concurrent adds and restores wait for each other (two requests
  at 199 can't both pass).
- **Package link on board items.** `maintenance_plans.source_package_id`,
  `source_package_task_id`, `source_settings` (the template as last applied
  or synchronized) and `source_synced_at`. Only the package functions can
  write them (`package_link_guard` refuses signed-in users and visitors).
  Plain ids without foreign keys: deleting or purging a package never changes
  a board item ("Package removed"). Customized = the item's settings differ
  from `source_settings`; out of date = the package task's settings differ
  from it.
- **Functions** (owner only; `security definer` with explicit checks: the
  signed-in user owns the package and every snowmobile, none in Recently
  Deleted; at most 50 snowmobiles and 200 tasks per call):
  - `preview_package_application(package, sleds[], tasks[]?)`: per snowmobile
    and task, the outcome (`new`, `on_board`, `recently_deleted`,
    `same_name`), the proposed settings, the existing or deleted item's
    settings and version, the same-name task.
  - `apply_maintenance_package(package, choices)`: `add` (with starting
    points: known / start tracking now / unknown, per choice),
    `update` (settings only), `restore_previous`, `restore_package`, `skip`.
  - `preview_package_sync(package, sleds[]?)`: linked items (`in_sync`,
    `out_of_date`, `not_in_package`, customized) and additions (package tasks
    not on that snowmobile from this package, flagged `newly_added` when
    added since its last synchronization) with the same duplicate outcomes.
  - `sync_maintenance_package(package, choices)`: `sync` plus every apply
    action.
  - `duplicate_maintenance_package(package, name)`,
    `copy_board_to_package(package, sled, plans[])`, and
    `package_link_status(sled)` (security invoker; package names and states
    for the owner only).
- **All or nothing; stale previews refused.** Each call is one transaction.
  A choice carries the board item's version and the package task's version
  from the preview; if either changed (another device, an editor, a package
  edit) the whole request is refused with `PT409` (`preview_stale`) and
  nothing is saved. A unique-index race is reported the same way. The board
  item is locked `for update` and the package task `for share` before their
  versions are compared, so an edit made at the same moment either is seen
  (and refused as stale) or waits until the request has committed; the
  settings applied are always those of the version checked. Requests for the
  same package are serialized by a lock on the package.
- **Preserved.** Updating or synchronizing changes schedule settings only:
  starting points, pause, notes, service records, checks, readings and
  history stay. Nothing is ever deleted. Due status is calculated by
  `maintenance_board` (unchanged), so it follows new settings at once.
  Every insert and update runs the existing triggers, so the audit history
  records each change (actor and changed fields).
- **Unchanged.** `save_maintenance_entry` (Complete Package),
  `maintenance_board`, `tg_audit`, the cleanup registry (no new tables) and
  every function the paused sharing work replaces.
- **Existing data.** Not rewritten: existing package tasks start unscheduled
  (tracks replacement) and existing board items have no package link.
- **Client note (PR B).** In a multi-row insert through `supabase-js`, a
  column missing from some rows is sent as null, not its default; send every
  template column (as the smoke test does).

Also fixed (test only): `012_cleanup_dashboard.test.sql` picked the "latest"
cleanup run by text order, so it failed once run ids crossed 999 → 1000. It
now uses `max(id)`; the test is otherwise unchanged.

Tests: `025_maintenance_package_templates.test.sql` (schema parity, package
configuration and limits, preview, all-or-nothing, apply to several
snowmobiles with bulk starting points and overrides, duplicates, stale
previews, permissions for every role, synchronization including customized
items and newly added tasks, duplicate and copy, Complete Package, removed and
purged packages, cleanup); `scripts/db-api-smoke-test.mjs` (apply and
synchronize through `supabase-js`); `scripts/test-migration-19-concurrency.sh`
(two real sessions at once: adds and restores at 199, an apply and a sync
racing a package edit, the same task applied from two devices); rollback
`supabase/rollback/20261205090000_rollback.sql` and
`scripts/test-migration-19-rollback.sh`.

## Migration 8: cleanup (built; see cleanup.md)

The Recently Deleted & storage cleanup is described in [cleanup.md](cleanup.md)
and released with [cleanup-release-runbook.md](cleanup-release-runbook.md).
It covers the expired issue and suspension records, the files of purged
records, and unreferenced photo files such as a mechanic's upload whose record
couldn't be saved, without widening any storage permission.

> **Release (Decision 10, amended again 2026-11-24):** measurement photo
> uploads are on in production (`SUSPENSION_PHOTO_UPLOADS`, see
> [suspension-tuning.md](suspension-tuning.md#photo-uploads-feature-flag)) with
> the cleanup in report-only mode; they don't wait for deletion. No schema or
> storage policy changes.

## Units

1.0 uses US units, stored in the unit named by the column: `*_mi` (miles),
`*_in` (inches), `*_f` (°F), and engine hours as shown on the hour meter.
Values are stored once in that unit and never converted on write. A future
metric display converts on read. Costs are USD.

## Account deletion

Deleting a user through the Supabase Auth admin API (server side, never from
the browser) cascades through `auth.users` foreign keys and removes their
profile, preferences, garages, sleds, shares, invitations for their sleds, and
those sleds' audit history. Actor columns (`created_by`, `updated_by`, etc.)
are plain ids without foreign keys, so deletion never rewrites other owners'
records. Once the account is gone, those ids no longer identify anyone.
Their Storage files (snowmobile, issue and suspension photos) are no longer
referenced afterwards; the Migration 8 cleanup finds and removes them as
orphans once they are at least 24 hours old ([cleanup.md](cleanup.md)).

## Testing

```bash
npm run db:start   # local Supabase stack (requires Docker)
npm run db:test    # pgTAP tests in supabase/tests
npm run db:stop
```

CI runs the same tests on every pull request against a throwaway local
Supabase stack:
- the pgTAP tests in `supabase/tests/database/`, one file per migration
  (plus `007_garage_board` and `008_meter_updates`, which test Phases 5 and
  5.1 against existing objects)
- `scripts/db-api-smoke-test.mjs`, which signs up real users through Supabase
  Auth and exercises sharing, RLS, the maintenance logbook and conflict
  detection through the REST API with `supabase-js`
- `scripts/test-cleanup-concurrency.sh`, which checks the Migration 8
  cleanup's locking with two real database sessions
- the rollback tests, newest first: 19, 18, 17, … 2, 1. After each rollback, the
  tests of the remaining migrations run again on the result

CI never connects to the live project.

## Applying a migration

Only after the pull request has been reviewed and approved:

1. In the Supabase dashboard, under **Authentication → Sign In / Providers →
   Email**, check that **Confirm email** and **Secure email change** are both
   **on**. Sharing invitations are matched to confirmed email addresses. With
   either setting off, someone could claim another person's address and
   accept an invitation meant for them.
2. From a local checkout of the approved branch (or `main` after merge):

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push --dry-run
   npx supabase db push
   ```

   `link` asks for the database password (from the Supabase dashboard). It is
   stored only on your computer. `--dry-run` lists the migrations that would
   be applied, without changing anything.
3. Verify in the dashboard: **Table Editor** shows the new tables with RLS
   enabled, and **Advisors → Security** reports no issues.

### If something goes wrong

- If `db push` fails, the migration is undone automatically as one
  transaction. Nothing needs rolling back; re-run the read-only checks and
  investigate.
- If Migration 1 was applied but a post-deployment check fails **and no real
  users exist yet**, follow [`supabase/rollback/README.md`](../supabase/rollback/README.md).
  The rollback script requires explicit confirmation, refuses to run if any of
  the seven tables has data, and is never run by the CLI or CI.
- Once real users exist, never roll back. Fix forward with a new migration.
