-- Spin & Win (user, 2026-12-27): one free spin per registered
-- player per day. spin_wins is the server-side record that makes
-- the daily limit abuse-proof: unique (player_id, spin_day) means
-- a second spin the same day cannot insert, whatever the client
-- does. Prizes are bonus offers only (bonus % / freeplay), never
-- balance or money; the agent applies the prize in chat.
-- branding.spin_prizes holds the admin-editable prize list
-- [{label, weight}]; code falls back to defaults while absent.
-- RLS on with no public policies: service-role server actions only.

create table if not exists public.spin_wins (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  spin_day date not null,
  prize_label text not null,
  created_at timestamptz not null default now(),
  unique (player_id, spin_day)
);

alter table public.spin_wins enable row level security;

create index if not exists spin_wins_created_at_idx
  on public.spin_wins (created_at desc);

alter table public.branding
  add column if not exists spin_prizes jsonb;
