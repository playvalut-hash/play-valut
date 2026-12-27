-- Site theme colour (branding singleton row). The admin picks one
-- professional colour in Branding; every gold accent on both the
-- admin and player sides changes to it. Default 'gold' preserves
-- today's look. Code tolerates the column missing (public
-- getBranding retries without it, gold stays) until run.
alter table public.branding
  add column if not exists theme_color text not null default 'gold';
