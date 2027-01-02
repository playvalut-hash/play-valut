-- Inbox ordering (user decision 2027-01-02): promotion inbox messages
-- must not bump a customer to the top of the admin inbox or replace
-- the row preview — real conversations keep the top. The promo still
-- lands in the customer's chat thread; only the inbox row follows
-- the latest NON-promo message.
--
-- This redefines player_latest_messages (migration 0020) to skip
-- promo rows (body.promo_id set). The app already repairs promo
-- "latest" rows itself until this runs, so run it any time after
-- the code deploy — the inbox keeps working either way.
--
-- Verify after running:
--   select * from pg_proc where proname = 'player_latest_messages';

create or replace function public.player_latest_messages(player_ids uuid[])
returns table (
  player_id uuid,
  kind text,
  body jsonb,
  created_at timestamptz
)
language sql
stable
as $$
  select distinct on (m.player_id)
    m.player_id, m.kind, m.body, m.created_at
  from public.chat_messages m
  where m.player_id = any (player_ids)
    and m.body->>'promo_id' is null
  order by m.player_id, m.created_at desc;
$$;

grant execute on function public.player_latest_messages(uuid[])
  to authenticated, service_role;
