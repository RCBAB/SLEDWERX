# Sharing (Item 7): on hold

**Paused 2026-12-03 by the owner's decision.** Advanced Maintenance Packages
(Item 7a) became the only active priority. Nothing here is lost: this branch
(`claude/sharing-migration-19`, draft PR #50) keeps all of the work, unmerged.

## State when paused

| | State |
|---|---|
| Last commit before the pause | `de2cbf2` (Migration 19 with `audit_log.actor_role`) |
| CI on `de2cbf2` | All six required checks passed (Lint, Typecheck, Unit tests, Build, Database tests, Browser tests) |
| Five-step production process | **Step 1 drafted, not run.** Steps 2–5 not started |
| Production | Migrations 1–18 applied. The sharing migration has **not** been applied, and nothing from it exists in production |
| Sharing invitations | Off. Production has no switch yet; it arrives off with the migration |
| Email delivery (Resend) | Not built or configured |
| Cleanup deletion and retention | Off (unchanged) |
| Stage 2 (Sharing & Access screens, invitation email) | Not started |

### Approved decisions carried forward
- **Roles and access:** garage and individual snowmobile sharing, with the Editor, Mechanic and Viewer roles. Only the owner adds, deletes, restores or transfers snowmobiles. Members can leave, and their records remain.
- **Invitations:** they last 30 days, are single-use, and need a verified, matching email. Resend is the email provider, and the domain and app URL are configurable.
- **Restore and Recently Deleted:** when a snowmobile is restored, garage members regain access automatically, but individual shares stay suspended until the owner reactivates them. Only the owner can use Recently Deleted.
- **Names and emails:** contributor names are shown and kept after membership ends. Emails are never shown to other members.
- **Disabling invitations:** turning invitations off never blocks revoking, cancelling, reducing a role or leaving.
- **`audit_log.actor_role`:** approved and built. History from before it shows "Not recorded".

### What is built (on this branch)
- **Migration:** `supabase/migrations/20261204090000_sharing.sql`.
- **Rollback:** `supabase/rollback/20261204090000_rollback.sql`.
- **Tests:**
  - `supabase/tests/database/025_sharing.test.sql` (187 tests);
  - `scripts/test-migration-19-rollback.sh` (37 checks);
  - `scripts/function-source-md5.py`.
- **CI:** steps for the rollback test and for tests 001–024 after the rollback.
- **Local setup:** `supabase/seed.sql` turns invitations on, for local development and CI only.
- **Types:** `src/lib/supabase/database.types.ts` is regenerated.
- **Docs:** `docs/sharing.md`, plus the sharing sections of `docs/database.md`, `docs/development-plan.md` and `supabase/rollback/README.md`.
- **Test fix:** `supabase/tests/database/012_cleanup_dashboard.test.sql`, a test-only fix for text ordering of cleanup run ids. **`main` still has this bug.** See "Shared with Item 7a" below.
- **Preflight draft:** `docs/on-hold/sharing-step-1-preflight-draft.sql`, the Step 1 read-only preflight. It is valid **only against a Migration 18 production**, so it must be regenerated on resume.

## Changes required on resume

Item 7a's migration is expected to reach production first. When sharing resumes:

1. **Renumber and re-date.**
   - Rename the migration to a timestamp later than every applied migration, so migrations apply in order. Supabase applies them in filename order, and `20261204090000` would then sort before an applied migration.
   - It becomes Migration 20 (or the next free number).
   - Update everything tied to the version:
     - the rollback file name;
     - the `sledwerx.confirm_rollback` value;
     - the rollback guard and its verification;
     - the rollback test script name and strings;
     - the CI step names;
     - `supabase/rollback/README.md`;
     - the docs.
2. **Test file number.** If Item 7a uses `025_*.test.sql`, rename `025_sharing.test.sql` to the next free number. The after-rollback CI step then runs every earlier test file.
3. **Merge `main` into this branch**, then:
   - regenerate `database.types.ts`;
   - re-check `docs/database.md` and `docs/development-plan.md`;
   - drop the `012` test fix if Item 7a already brought it to `main`.
4. **Re-check overlap with Item 7a's migration.** Sharing replaces these functions:
   - `private.shared_sled_ids`, `private.sled_role`, `private.connected_user_ids`;
   - `private.tg_sharing_guard`, `private.tg_sleds_guard`, `private.tg_audit`;
   - `public.create_sled_invitation`, `public.accept_sled_invitation`.

   Sharing also claims cleanup registry sort orders **32 and 33**. If Item 7a changed any of these:
   - rebuild the sharing versions on top of Item 7a's;
   - make the rollback restore Item 7a's versions, not those of Migrations 1 and 2;
   - update the rollback test's `same_source` checks.
5. **Package actions and `actor_role`.** Item 7a's package actions will run before `actor_role` exists, so they will show "Not recorded" like all other earlier history.
6. **Regenerate the Step 1 preflight** against the then-current production:
   - the latest migration;
   - the function hashes;
   - the registry row count and fingerprint;
   - the `audit_log` columns;
   - the baseline rows.

   Then run the five-step process from Step 1.
7. **Run everything again:** CI (all six checks), the rollback chain, and the full pgTAP suite.
8. **Then Stage 2.** Before activation, the app must read roles through `my_sled_roles()`.
