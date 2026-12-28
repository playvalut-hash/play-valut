-- Spin & Win three-spin points wheel (owner rule, 2026-12-27):
-- 3 free spins per registered player per day. Spin 1 adds random
-- 2/3/4/5 points, spin 2 removes the same points (coins back to
-- 0), spin 3 is try-again. Net win always zero; points exist only
-- in the wheel UI, never money or balance elsewhere.
-- spin_number + points columns and a per-spin unique key make the
-- 3/day limit abuse-proof even with parallel requests.

alter table public.spin_wins
  add column if not exists spin_number integer not null default 1,
  add column if not exists points integer not null default 0;

alter table public.spin_wins
  drop constraint if exists spin_wins_player_id_spin_day_key;

create unique index if not exists spin_wins_player_day_number_key
  on public.spin_wins (player_id, spin_day, spin_number);
