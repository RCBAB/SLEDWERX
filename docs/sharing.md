# Sharing & Access (Item 7)

Technical reference for sharing: garage-level and individual snowmobile
access, the permission matrix, invitations, the activation switch and the
known limitations. Database objects are in Migration 19
(`supabase/migrations/20261204090000_sharing.sql`); Migration 1 created
individual snowmobile sharing.

**Status: ON HOLD since 2026-12-03** (Item 7a became the only active
priority). The stopping point and the changes required on resume are in
[on-hold/sharing.md](on-hold/sharing.md). Stage 1 (database, Migration 19)
built and tested; not applied to production. Stage 2 (Sharing & Access screens, invitation email)
not started. Sharing invitations are **off in production** until activation
is approved (see [Activation](#activation)).

---

## Two kinds of access

| | Garage access | Individual snowmobile access |
|---|---|---|
| Table | `garage_members` | `sled_shares` (Migration 1) |
| Invitations | `garage_invitations` | `sled_invitations` |
| Covers | Every snowmobile in the garage, including ones added later; the garage's name | That one snowmobile only |
| Roles | Editor, Mechanic, Viewer | Editor, Mechanic, Viewer |
| Snowmobile moved to Recently Deleted | Membership unaffected; that snowmobile is hidden (owner only) | Share **suspended**, pending invitations cancelled |
| Snowmobile restored | Access returns **automatically** | Share stays suspended until the **owner reactivates** it |
| Snowmobile moved to another of the owner's garages | Follows the garage: the old garage's members lose it, the new garage's members gain it | Unchanged |

**Effective role.** When someone has both, the **higher** role applies, per
snowmobile (Editor > Mechanic > Viewer). A lower role never reduces a higher
one, and the lower role's permissions are never also granted separately.
`private.sled_role()`, `private.shared_sled_ids()` and every policy built on
them use the effective role, so garage members get exactly the database
permissions an individual share with the same role grants.

Removing one kind of access leaves the other in place. The owner's screens
use `garage_sharing_overview` / `sled_sharing_overview`, which return the
role held through the other kind of access, so Stage 2 can warn before
removal.

## Permission matrix

Enforced by row-level security and the functions below (never only by the
interface).

| Action | Owner | Editor | Mechanic | Viewer |
|---|:-:|:-:|:-:|:-:|
| View the snowmobile, its records, photos and boards | ✓ | ✓ | ✓ | ✓ |
| See the garage's name (garage access only) | ✓ | ✓ | ✓ | ✓ |
| Edit snowmobile details | ✓ | ✓ | | |
| Add records (service, readings, checks, issues, suspension) | ✓ | ✓ | ✓ | |
| Edit any record | ✓ | ✓ | | |
| Edit records they created | ✓ | ✓ | ✓ | |
| Move records to Recently Deleted / restore records | ✓ | ✓ | | |
| Read snowmobile and maintenance history (audit) | ✓ | ✓ | own records | |
| **Add, delete, restore, permanently delete, move or transfer a whole snowmobile** | ✓ | | | |
| Open a snowmobile in Recently Deleted | ✓ | | | |
| Rename or delete the garage | ✓ | | | |
| Invite, resend, generate a new link, cancel invitations | ✓ | | | |
| Change roles, remove people, reactivate suspended shares | ✓ | | | |
| See members' and invitees' email addresses | ✓ | | | |
| See contributor display names | ✓ | ✓ | ✓ | ✓ |
| Leave a shared garage or snowmobile | — | ✓ | ✓ | ✓ |

Editors cannot add, delete, restore, move or transfer entire snowmobiles: the
sleds guard trigger refuses it (`Only the owner can add snowmobiles to this
garage.`, `Only the owner can delete or restore a snowmobile.`, `Only the
owner can move a snowmobile.`), and `permanently_delete_sled` is owner only.
Stage 2 must say so in the invite form's role descriptions.

## Functions (Migration 19)

All require a signed-in user; none are available to visitors.

| Function | Who | Behind the switch |
|---|---|:-:|
| `create_garage_invitation(garage_id, email, role)` → id, token, expires_at | Owner | yes |
| `create_sled_invitation(sled_id, email, role[, 30])` (Migration 1, now always 30 days) | Owner | yes |
| `reissue_garage_invitation(id)` / `reissue_sled_invitation(id)` → new id, token, expires_at | Owner. **Resend** and **Generate a new link** both use it: a new token and 30 days, the previous link stops working at once | yes |
| `accept_garage_invitation(token)` / `accept_sled_invitation(token)` | The invited person: signed in, email confirmed and matching (any letter case) | yes |
| `preview_invitation(token)` | Anyone signed in. One row for a valid pending invitation (kind, role, expiry, whether it matches this account, whether the email is confirmed); garage/snowmobile and owner names only if it matches. Never an email | no |
| `revoke_garage_invitation(id)` / `revoke_sled_invitation(id)` | Owner (cancel) | **no** |
| `update_garage_member_role(id, role)` / `update_sled_share_role(id, role)` | Owner, up or down | **no** |
| `revoke_garage_member(id)` / `revoke_sled_share(id)` | Owner (remove) or the person (leave) | **no** |
| `reactivate_sled_share(id)` | Owner, after restoring the snowmobile | **no** |
| `record_invitation_email(id, sent)` | Owner; sets `email_sent_at` or `email_failed_at` | no |
| `garage_sharing_overview(garage_id)` / `sled_sharing_overview(sled_id)` | Owner only (they include emails) | no |
| `my_sled_roles()` | Anyone: their effective role on each snowmobile they can use | no |
| `sled_contributors(sled_id)` | Anyone who can view the snowmobile: display names only | no |
| `sharing_invitations_enabled()` | Anyone: whether invitations are on (to hide invite buttons) | no |

Invitation rules (both kinds): 30-day expiry; single use; one pending
invitation per email (re-inviting replaces it); at most 25 pending per garage
or snowmobile; the owner cannot invite themselves; someone who already has
that access cannot be invited again. Only a SHA-256 hash of each token is
stored, the audit log never contains it, and the identifying columns of an
invitation or membership can never be changed (`tg_sharing_guard`).

## Activation

`private.sharing_settings.invitations_enabled` is **false** after Migration 19
in every database. While it is false nobody can send, resend, generate a new
link for, or accept an invitation. Owners can always cancel invitations,
change or reduce roles, remove people and reactivate shares, and members can
always leave.

- Local development and CI turn it on in `supabase/seed.sql` (never run
  against production).
- Production stays off until activation is approved. Activation is one
  statement in the SQL Editor, after its own review:

  ```sql
  update private.sharing_settings set invitations_enabled = true, updated_at = now();
  ```

  and switching it off again is the same with `false` (existing access is
  unaffected either way).

## Invitation links and email (Stage 2, planned)

- Links are `APP_URL/invite#<token>`. The token is in the fragment, so it is
  never sent to the server in a URL, logged by the host or passed in `next=`.
  The invite page reads it, clears it from the address bar and posts it; the
  server keeps it in a short-lived, httpOnly cookie scoped to `/invite` while
  the person signs in or signs up.
- `APP_URL`, the sender address and the email provider key (Resend) are
  server-side environment variables, so the pending domain only changes
  configuration. Production email stays off until approved.
- Generating a new link invalidates the previously emailed one; the screen
  must warn the owner before doing it.
- No analytics package is installed. Tokens must never be logged.

## Contributor history (assessment)

Requirement → what the database already supports → what is still needed.

| Requirement | Supported by | Gap |
|---|---|---|
| Contributor names in maintenance, mileage, suspension and activity history | Every record has `created_by` / `updated_by` (set by the database, unforgeable). `sled_contributors(sled_id)` maps user ids to display names for everyone who can view the snowmobile | Stage 2 screens |
| Names kept after membership ends | `sled_contributors` reads the audit log (kept until the snowmobile is permanently deleted), not current memberships | A deleted **account** has no profile; show "Former member" |
| Original creator and later modifiers | `created_by` (creator), `updated_by` (latest change), `audit_log` (every insert and update, with the actor and changed fields) | The audit log is role-limited: viewers cannot read it and mechanics only for their own records. Showing every modifier to all roles needs a names-and-times-only function (no field values), e.g. `record_history(table, id)`; to be designed in Stage 2 |
| Permission level at the time of the action | `audit_log.actor_role` (approved 2026-12-03, Migration 19): owner / editor / mechanic / viewer, or `system` (no signed-in user) / `none` (no access), written by `tg_audit` from the actor's effective role at the moment of each change; later role changes never alter it | History written before Migration 19 has no value (null) and must be shown as **"Not recorded"**, never inferred from current permissions. Stage 2 screens |
| Never expose member emails to other members | Profiles hold no email. Only the owner overviews return emails; every function open to members returns display names only (tested) | — |

## Photos after access is revoked

Photos are private and served through signed URLs that the app creates for
each page view (`PHOTO_URL_TTL`, 1 hour). Creating a signed URL requires read
access to the file under storage RLS, which follows `has_sled_permission(…,
'view')`, so **after access is removed no new photo URL can be obtained**
(tested). A signed URL issued **before** removal keeps working until it
expires, up to 1 hour, and a browser may keep an image it already displayed
in its cache. Supabase cannot revoke an individual signed URL. If a shorter
window is needed, Stage 2 can issue shorter-lived URLs to shared users.

## Profile visibility

Display names are visible to: the person themselves; the owner of a snowmobile
or garage shared with them; and (for owners) the people they share with.
Members of the same garage do not see each other through profiles; history
names come from `sled_contributors` for the snowmobile they can view.
Profiles contain no email or other private information (tested).

## App notes for Stage 2

- The app currently reads a shared user's role from `sled_shares` only
  (`sledRole`, `sledRoles`). It must use `my_sled_roles()` before activation,
  or garage members are shown as Viewers (the database still enforces the
  real role).
- Garage Mode shows no membership controls.

## Tests

`supabase/tests/database/025_sharing.test.sql`: the permission matrix for
every role through both kinds of access; overlapping access granting only the
higher role; removing one kind leaving the other; revocation across every
snowmobile table and view and the photo bucket; invitations (30 days, single
use, email match and confirmation, letter case, re-invite, resend and new
link invalidating the old link, expiry, limits, preview); the switch off still
allowing cancel, role changes, removal and leaving; profile visibility;
audit scope and token hashes; restore behaviour; leaving keeps records and
names; the permission level recorded with each change (owner, garage roles,
overlapping access, leaving, accepting, system changes, no back-fill); the
cleanup registry. Rollback:
`supabase/rollback/20261204090000_rollback.sql`, tested by
`scripts/test-migration-19-rollback.sh`.
