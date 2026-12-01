-- =============================================================================
-- SledWerx migration 17: snowmobile photo zoom range 0.25-3
--
-- Development plan, item 5 (revision approved 2026-12-01 after live
-- acceptance testing): at 1.0x a photo covers its card, which crops many real
-- photos too much. The photo may now also be zoomed OUT, down to 0.25x, in
-- Custom (stored as photo_fit = 'fill'); the uncovered part of the card shows
-- the card's own dark background.
--
-- * Only the zoom check changes: sleds_photo_zoom_check becomes 0.25-3
--   (was 1-3). The column (numeric(4,2), default 1), the other checks, the
--   no-photo rule and the reset trigger are unchanged.
-- * Every existing value stays valid (all existing zooms are 1-3) and nothing
--   is updated: unadjusted photos keep their appearance (default 1.0x).
--
-- Rollback (manual only): supabase/rollback/20261202090000_rollback.sql
-- =============================================================================

alter table public.sleds drop constraint sleds_photo_zoom_check;
alter table public.sleds
  add constraint sleds_photo_zoom_check check (photo_zoom between 0.25 and 3);

comment on column public.sleds.photo_zoom is
  'Migrations 16 and 17: zoom around the focal point in Custom (photo_fit fill), 0.25 to 3; below 1 the card''s background shows around the photo.';
