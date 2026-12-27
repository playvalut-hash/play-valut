-- Branding realtime: bubble colour (and other branding) changes reach
-- open player/admin chats instantly, no refresh. Idempotent.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public' and tablename = 'branding'
     ) then
    alter publication supabase_realtime add table public.branding;
  end if;
end $$;
