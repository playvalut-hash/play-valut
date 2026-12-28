-- Player-home hero (user, 2026-12-28): jackpotslots-style top promo
-- ticker, rotating headline variations, slow-moving games row,
-- bottom offers ticker, hero sound with mute. All admin-editable
-- in Branding (add-more lines, exact text, 5 sounds, mute default)
-- stored as one jsonb config. Code fails soft pre-migration
-- (built-in defaults render, save shows a plain run-0048 error).

alter table public.branding
  add column if not exists hero_config jsonb;
