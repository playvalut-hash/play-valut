-- Floating contact buttons (user, 2026-12-27): WhatsApp, Facebook
-- page and Telegram icons float on the player site (mobile above
-- the tab bar, desktop bottom right), WhatsApp-Gemini style.
-- Admin fills each link/number in Branding and can switch each
-- channel on/off. Empty or off = no button. Code fails soft
-- pre-migration (no buttons, save shows a plain run-0046 error).

alter table public.branding
  add column if not exists whatsapp_link text,
  add column if not exists whatsapp_enabled boolean not null default true,
  add column if not exists facebook_link text,
  add column if not exists facebook_enabled boolean not null default true,
  add column if not exists telegram_link text,
  add column if not exists telegram_enabled boolean not null default true;
