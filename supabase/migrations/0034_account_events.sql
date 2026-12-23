-- 0034: account_events — permanent created/deleted log for game accounts.
-- Sheet Log reads this so a player-name search shows every account they
-- ever created AND every account that was deleted (game_accounts rows
-- themselves are hard-deleted, so without this table deletions leave
-- no trace). Snapshot columns (names/email) survive player deletion;
-- player_id deliberately has NO foreign key for the same reason.
-- Service-role only: RLS on, no policies.

create table if not exists public.account_events (
  id uuid primary key default gen_random_uuid(),
  player_id uuid,
  player_name text not null,
  player_email text,
  game_id text,
  game_name text not null,
  username text not null,
  event text not null check (event in ('created', 'deleted')),
  created_at timestamptz not null default now()
);

create index if not exists account_events_created_at_idx
  on public.account_events (created_at desc);
create index if not exists account_events_player_name_idx
  on public.account_events (lower(player_name));

alter table public.account_events enable row level security;

-- Backfill: every existing game account gets its 'created' event at
-- its real creation time. Accounts deleted before this migration
-- cannot be recovered — they were never recorded anywhere.
insert into public.account_events
  (player_id, player_name, player_email, game_id, game_name, username, event, created_at)
select
  ga.player_id,
  coalesce(p.display_name, 'Player'),
  p.email,
  ga.game_id,
  coalesce(g.name, ga.game_id),
  ga.username,
  'created',
  ga.created_at
from public.game_accounts ga
left join public.players p on p.id = ga.player_id
left join public.games g on g.id = ga.game_id
where not exists (
  select 1 from public.account_events ae
  where ae.username = ga.username
    and ae.game_id = ga.game_id
    and ae.event = 'created'
    and ae.created_at = ga.created_at
);
