-- 0037_shortcut_auto_send.sql — per-shortcut auto-send from the
-- extension popup (2026-12-25): expansion sends itself (Enter).
alter table public.text_shortcuts
  add column if not exists auto_send boolean not null default false;
