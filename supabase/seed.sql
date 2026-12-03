-- Local development and CI only (run by `supabase start` / `supabase db reset`
-- after the migrations). Never run against the live project.
--
-- Migration 19: sharing invitations start OFF in every database. Local and CI
-- databases turn them on so sharing can be developed and tested; production
-- stays off until activation is approved.
update private.sharing_settings set invitations_enabled = true, updated_at = now();
