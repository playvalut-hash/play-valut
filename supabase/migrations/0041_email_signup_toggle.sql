-- Super-admin email/password sign-up on/off toggle (branding
-- singleton row). Default true preserves today's behaviour (Create
-- account email form open) until the super admin flips it off.
-- Off hides the Create account form/link on the player sign-in
-- page; Continue with Google, guest entry and existing email
-- sign-in keep working. Code tolerates the column missing (public
-- getBranding retries without it, sign-up stays on) until run.
alter table public.branding
  add column if not exists email_signup_enabled boolean not null default true;
