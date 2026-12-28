import { createClient } from "@/lib/supabase/server";
import { normalizeHeroConfig } from "@/lib/hero";
import { FALLBACK_BRANDING, type Branding } from "./_branding";

/**
 * SERVER-ONLY: fetches the single branding row (id = 1).
 * Must never be imported from a client component (uses next/headers).
 */
let brandingCache: { at: number; value: Branding } | null = null;
let brandingInFlight: Promise<Branding> | null = null;
const BRANDING_TTL_MS = 30_000;

export async function getBranding(): Promise<Branding> {
  if (brandingCache && performance.now() - brandingCache.at < BRANDING_TTL_MS) {
    return brandingCache.value;
  }
  if (brandingInFlight) return brandingInFlight;
  brandingInFlight = fetchBranding()
    .then((value) => {
      brandingCache = { at: performance.now(), value };
      return value;
    })
    .finally(() => {
      brandingInFlight = null;
    });
  return brandingInFlight;
}

async function fetchBranding(): Promise<Branding> {
  try {
    const supabase = await createClient();
    // email_signup_enabled arrives with migration 0041,
    // chat_bubble_color with 0042 and theme_color with 0044.
    // Pre-migration the wider select errors, so retry with fewer
    // columns (sign-up stays on, bubble/theme stay gold, same as
    // today) instead of losing the whole row.
    const selects = [
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled, email_signup_enabled, chat_bubble_color, theme_color, whatsapp_link, whatsapp_enabled, facebook_link, facebook_enabled, telegram_link, telegram_enabled, hero_config",
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled, email_signup_enabled, chat_bubble_color, theme_color, whatsapp_link, whatsapp_enabled, facebook_link, facebook_enabled, telegram_link, telegram_enabled",
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled, email_signup_enabled, chat_bubble_color, theme_color",
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled, email_signup_enabled, chat_bubble_color",
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled, email_signup_enabled",
      "brand_name, logo_path, signin_heading, signin_subtext, guest_mode_enabled, marketing_page_enabled",
    ];
    let data = null;
    for (const columns of selects) {
      const res = await supabase
        .from("branding")
        .select(columns)
        .eq("id", 1)
        .maybeSingle();
      if (!res.error) {
        data = res.data;
        break;
      }
    }
    if (!data) return FALLBACK_BRANDING;
    const row = data as unknown as Partial<Branding> &
      Record<string, unknown>;
    return {
      brand_name: row.brand_name ?? FALLBACK_BRANDING.brand_name,
      logo_path: row.logo_path ?? null,
      signin_heading: row.signin_heading ?? FALLBACK_BRANDING.signin_heading,
      signin_subtext: row.signin_subtext ?? FALLBACK_BRANDING.signin_subtext,
      // Pre-migration the explicit select fails and the catch below
      // returns the fallback (guest mode on) — same as today.
      guest_mode_enabled: row.guest_mode_enabled ?? true,
      // Same pre-migration story as guest_mode_enabled (0030).
      marketing_page_enabled: row.marketing_page_enabled ?? true,
      // Pre-migration (0041) the retry above omits the column.
      email_signup_enabled: row.email_signup_enabled ?? true,
      // Pre-migration (0042) the retry above omits the column.
      chat_bubble_color: row.chat_bubble_color ?? "gold",
      // Pre-migration (0044) the retry above omits the column.
      theme_color: row.theme_color ?? "forest",
      // Pre-migration (0046) the retry above omits these columns:
      // no links, so no floating buttons — same as today.
      contact_links: {
        whatsapp: {
          value: (row.whatsapp_link as string | null) ?? "",
          enabled: (row.whatsapp_enabled as boolean | null) ?? true,
        },
        facebook: {
          value: (row.facebook_link as string | null) ?? "",
          enabled: (row.facebook_enabled as boolean | null) ?? true,
        },
        telegram: {
          value: (row.telegram_link as string | null) ?? "",
          enabled: (row.telegram_enabled as boolean | null) ?? true,
        },
      },
      // Pre-migration (0048) hero_config is absent: built-in
      // defaults render, same hero, just not admin-edited yet.
      hero: normalizeHeroConfig(row.hero_config),
    };
  } catch {
    return FALLBACK_BRANDING;
  }
}
