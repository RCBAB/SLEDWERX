-- =============================================================================
-- SledWerx migration 16: snowmobile photo framing
--
-- Development plan, item 5 (decisions approved 2026-12-01):
--
-- * How a snowmobile's photo is framed on its cards, saved with the
--   snowmobile so it is the same on every device:
--     photo_fit      'fill' (covers the card; the default) or 'fit' (the whole
--                    photo, on the card's background);
--     photo_focus_x  the focal point, 0-100 % across the photo (default 50);
--     photo_focus_y  the focal point, 0-100 % down the photo (default 50);
--     photo_zoom     1 to 3 (default 1), around the focal point, in Fill.
--   The app applies it with CSS only: the uploaded file is never changed,
--   copied or processed, and one framing serves every card shape.
-- * Every existing snowmobile gets the defaults, which are exactly how photos
--   look today (centred, Fill, 1x). No existing value is changed.
-- * A snowmobile without a photo has the default framing (checked), and
--   replacing or removing the photo resets the framing (trigger): a focal
--   point chosen for one photo rarely suits another. The framing of a new
--   photo is saved in its own update after the photo is attached.
-- * Who may change it: owners and editors, as for every other detail of the
--   snowmobile (the existing update policy); the existing version check
--   (tg_stamp) and audit history (tg_audit) apply unchanged.
--
-- Additive. Rollback (manual only): supabase/rollback/20261201090000_rollback.sql
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The framing
-- -----------------------------------------------------------------------------
alter table public.sleds
  add column photo_fit text not null default 'fill'
    constraint sleds_photo_fit_check check (photo_fit in ('fill', 'fit')),
  add column photo_focus_x numeric(5, 2) not null default 50
    constraint sleds_photo_focus_x_check check (photo_focus_x between 0 and 100),
  add column photo_focus_y numeric(5, 2) not null default 50
    constraint sleds_photo_focus_y_check check (photo_focus_y between 0 and 100),
  add column photo_zoom numeric(4, 2) not null default 1
    constraint sleds_photo_zoom_check check (photo_zoom between 1 and 3);

-- No photo, no framing (the trigger below keeps this true when a photo is removed).
alter table public.sleds
  add constraint sleds_photo_framing_needs_photo check (
    photo_path is not null
    or (photo_fit = 'fill' and photo_focus_x = 50 and photo_focus_y = 50 and photo_zoom = 1)
  );

comment on column public.sleds.photo_fit is
  'Migration 16: how the photo is framed on cards: fill (covers the card) or fit (the whole photo).';
comment on column public.sleds.photo_focus_x is
  'Migration 16: the photo''s focal point, 0-100 % across (CSS object-position; the zoom is anchored there).';
comment on column public.sleds.photo_focus_y is
  'Migration 16: the photo''s focal point, 0-100 % down.';
comment on column public.sleds.photo_zoom is
  'Migration 16: zoom in Fill, 1 to 3, around the focal point (never shows empty space).';

-- -----------------------------------------------------------------------------
-- 2. A new or removed photo starts with the default framing
-- -----------------------------------------------------------------------------
create function private.tg_sleds_photo_framing()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.photo_path is distinct from old.photo_path then
    new.photo_fit := 'fill';
    new.photo_focus_x := 50;
    new.photo_focus_y := 50;
    new.photo_zoom := 1;
  end if;
  return new;
end;
$$;

revoke all on function private.tg_sleds_photo_framing() from public, anon, authenticated;

create trigger photo_framing before update of photo_path on public.sleds
  for each row execute function private.tg_sleds_photo_framing();
