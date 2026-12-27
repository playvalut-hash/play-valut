-- Player chat bubble colour (branding singleton row). The admin
-- picks a professional colour in Branding; player message bubbles
-- use it on both the player site and the admin site. Default 'gold'
-- preserves today's look. Code tolerates the column missing
-- (public getBranding retries without it, gold stays) until run.
alter table public.branding
  add column if not exists chat_bubble_color text not null default 'gold';
