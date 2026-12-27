-- 0039_promotions_notifications.sql — promotion + notification system
-- (2026-12-26). Push subscriptions, per-player permission history,
-- bulk promotions with per-recipient delivery/open/chat stats, and
-- denormalised notify state on players for fast admin reads.
-- Service-role only: RLS on, no policies (same pattern as 0034).
-- The app fails soft until this runs: reads return empty, writes
-- return a plain "run migration 0039" error.

-- =====================================================================
-- players — notification state snapshot (history lives in events)
-- notify_status: unknown | granted | denied | default | off
-- =====================================================================
alter table public.players
  add column if not exists notify_status text not null default 'unknown',
  add column if not exists pwa_installed boolean not null default false,
  add column if not exists notify_on_count integer not null default 0,
  add column if not exists notify_off_count integer not null default 0,
  add column if not exists last_notify_change timestamptz,
  add column if not exists email_unsubscribed boolean not null default false,
  add column if not exists unsubscribe_token text;

alter table public.players
  drop constraint if exists players_notify_status_check;
alter table public.players
  add constraint players_notify_status_check
  check (notify_status in ('unknown', 'granted', 'denied', 'default', 'off'));

-- One unsubscribe token per player (email footer link). Backfilled
-- here; new players get one lazily from the app before first email.
update public.players
  set unsubscribe_token = encode(gen_random_bytes(24), 'hex')
  where unsubscribe_token is null;

create unique index if not exists players_unsubscribe_token_idx
  on public.players (unsubscribe_token)
  where unsubscribe_token is not null;

-- =====================================================================
-- push_subscriptions — one row per browser/device endpoint
-- =====================================================================
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_subscriptions_player_idx
  on public.push_subscriptions (player_id);

alter table public.push_subscriptions enable row level security;

-- =====================================================================
-- notification_permission_events — full per-player history:
-- granted / denied / off / on / installed / install_dismissed
-- =====================================================================
create table if not exists public.notification_permission_events (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  type text not null
    check (type in ('granted', 'denied', 'off', 'on', 'installed', 'install_dismissed')),
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists notify_events_player_idx
  on public.notification_permission_events (player_id, created_at desc);

alter table public.notification_permission_events enable row level security;

-- =====================================================================
-- promotions — one bulk send (inbox / push / email channels)
-- =====================================================================
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null default '',
  body text not null,
  audience text not null default 'all_registered'
    check (audience in ('all_registered', 'regulars', 'inactive_7d', 'notify_on')),
  channels jsonb not null default '{}'::jsonb,
  created_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists promotions_created_at_idx
  on public.promotions (created_at desc);

alter table public.promotions enable row level security;

-- =====================================================================
-- promotion_recipients — one row per player per promotion.
-- status: queued | sent | opened | chatted |
--         email_queued | email_sent | email_failed | unsubscribed
-- push_status / email_status carry the per-channel detail.
-- =====================================================================
create table if not exists public.promotion_recipients (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid not null references public.promotions(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'sent', 'opened', 'chatted',
                      'email_queued', 'email_sent', 'email_failed',
                      'unsubscribed')),
  push_status text,
  email_status text,
  opened_at timestamptz,
  chatted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (promotion_id, player_id)
);

create index if not exists promotion_recipients_promotion_idx
  on public.promotion_recipients (promotion_id);
create index if not exists promotion_recipients_player_idx
  on public.promotion_recipients (player_id, created_at desc);
create index if not exists promotion_recipients_email_queue_idx
  on public.promotion_recipients (email_status)
  where email_status = 'queued';

alter table public.promotion_recipients enable row level security;
