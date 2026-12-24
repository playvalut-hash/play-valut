-- 0035_shortcut_trigger_mode.sql — per-shortcut trigger (2026-12-24)
-- 'instant': typing the key alone expands it (extension + admin chat).
-- 'space': expansion only after key + space.
alter table public.text_shortcuts
  add column if not exists trigger_mode text not null default 'instant'
  check (trigger_mode in ('instant', 'space'));
