-- 0038_admin_last_seen.sql — agent presence (2026-12-25):
-- heartbeat stamps last_seen_at; online = seen in last 90 seconds.
alter table public.admin_users
  add column if not exists last_seen_at timestamptz;
