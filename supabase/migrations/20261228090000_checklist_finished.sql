-- =============================================================================
-- SledWerx migration 23: Finish Checklist
--
-- Plan: docs/trip-checklist-plan.md (refinement F1).
--
-- * An active checklist can be marked Finished (finished_at is when) and
--   reopened (finished_at back to null). Finished status is stored, so it
--   syncs across devices like every other checklist change.
-- * Templates are never finished. Copying a checklist (start from a
--   template, save as a template) never copies finished_at, so a finished
--   trip never changes its template and a new copy always starts active.
-- * No trip history or archive: a finished checklist is the same row.
--
-- Additive only: one nullable column and one check constraint on
-- public.checklists (Migration 22). The existing owner-only policies, grants,
-- triggers and functions already cover it; nothing else changes.
-- Rollback: supabase/rollback/20261228090000_rollback.sql (manual only).
-- =============================================================================

alter table public.checklists
  add column finished_at timestamptz,
  add constraint checklists_template_not_finished check (kind = 'active' or finished_at is null);
