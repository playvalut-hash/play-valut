-- 0036_shortcut_category_pin.sql — folder/category + pin for
-- shortcuts, managed from the extension popup (2026-12-25).
alter table public.text_shortcuts
  add column if not exists category text not null default '';
alter table public.text_shortcuts
  add column if not exists pinned boolean not null default false;
