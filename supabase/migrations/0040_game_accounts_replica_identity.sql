-- 0040_game_accounts_replica_identity.sql — clear-history realtime
-- (2026-12-27). Run in Supabase Dashboard → SQL Editor.
--
-- WHY: clear history now deletes the player's game_accounts rows, and
-- the player app must empty instantly. Filtered Realtime DELETE
-- subscriptions (player_id = …) only deliver when the OLD row image
-- carries player_id — with the default replica identity it carries
-- only the primary key, so the delete event never matches the filter
-- and the player's account cards linger until a poll/navigation.
-- chat_messages and deposits already got replica identity full in
-- 0008; game_accounts was missed there.

alter table public.game_accounts replica identity full;

-- Verify: relreplident should be 'f' (full) for game_accounts.
-- select relname, relreplident from pg_class
-- where relname in ('chat_messages', 'deposits', 'game_accounts');
