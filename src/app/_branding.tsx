import { tokens } from "@/styles/tokens";
import {
  EMPTY_CONTACT_LINKS,
  type ContactLinks,
} from "@/lib/contact-links";
import { DEFAULT_HERO, type HeroConfig } from "@/lib/hero";

/**
 * Client-safe branding helpers (types, logo URL builder, brand lockup).
 * Server-side fetching lives in ./_branding-server (imports next/headers).
 */

export interface Branding {
  brand_name: string;
  logo_path: string | null;
  signin_heading: string;
  signin_subtext: string;
  /** Site-wide guest entry switch (migration 0029, super-admin only).
   *  True = marketing + login offer "continue as guest". Existing
   *  guest sessions keep working when off — they are pushed to
   *  activate, never kicked out (kicking would orphan their chat). */
  guest_mode_enabled: boolean;
  /** Marketing page switch (migration 0030, super-admin only).
   *  True = guests see the marketing page at /. False = every guest
   *  is sent straight to /login (signed-in players still land in
   *  /app). */
  marketing_page_enabled: boolean;
  /** Email/password sign-up switch (migration 0041, super-admin
   *  only). True = login page offers "Create account" with the
   *  email form. False = that form/link is hidden; Continue with
   *  Google, guest entry and existing email sign-in keep working. */
  email_signup_enabled: boolean;
  /** Player chat bubble colour id (migration 0042, admin Branding).
   *  Player message bubbles use it on the player site AND the admin
   *  site. Unknown values resolve to gold in bubble-colors. */
  chat_bubble_color: string;
  /** Site theme colour id (migration 0044, admin Branding). Every
   *  gold accent on both sides uses it. Unknown resolves to gold
   *  in theme-colors. */
  theme_color: string;
  /** Floating contact buttons (migration 0046, admin Branding):
   *  WhatsApp / Facebook page / Telegram link + on/off each.
   *  Empty or switched-off channels never render. */
  contact_links: ContactLinks;
  /** Player-home hero (migration 0048, admin Branding): promo
   *  ticker, rotating headlines, bottom ticker, hero sound/mute.
   *  Built-in defaults pre-migration. */
  hero: HeroConfig;
}

export const FALLBACK_BRANDING: Branding = {
  brand_name: "PlayVault",
  logo_path: null,
  signin_heading: "Welcome Back",
  signin_subtext: "Sign in to continue your lobby journey",
  guest_mode_enabled: true,
  marketing_page_enabled: true,
  email_signup_enabled: true,
  chat_bubble_color: "gold",
  theme_color: "forest",
  contact_links: EMPTY_CONTACT_LINKS,
  hero: DEFAULT_HERO,
};

/** Public URL for the brand logo (brand-logos bucket is public). */
export function brandLogoUrl(logoPath: string | null): string | null {
  if (!logoPath) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base}/storage/v1/object/public/brand-logos/${logoPath}`;
}

/**
 * Split a brand name into [whitePart, goldPart] for the white+gold lockup.
 * "PlayVault" → ["Play", "Vault"]; "My Portal" → ["My", "Portal"].
 */
export function splitBrandName(name: string): [string, string] {
  const spaced = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim();
  const words = spaced.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return [words[0], words.slice(1).join(" ")];
  }
  const single = words[0] ?? "PlayVault";
  const cut = Math.ceil(single.length / 2);
  return [single.slice(0, cut), single.slice(cut)];
}

/** Default diamond mark shown when no logo is uploaded. */
export function BrandMark({ size = 44 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      role="img"
      aria-label="Brand logo"
    >
      <rect
        x="10"
        y="10"
        width="28"
        height="28"
        rx="6"
        transform="rotate(45 24 24)"
        fill="var(--color-gold)"
      />
      <rect
        x="17"
        y="17"
        width="14"
        height="14"
        rx="3"
        transform="rotate(45 24 24)"
        fill={tokens.colors.navy}
      />
    </svg>
  );
}

/** Brand name lockup: first part white, rest gold. */
export function BrandName({
  name,
  className = "",
}: {
  name: string;
  className?: string;
}) {
  const [whitePart, goldPart] = splitBrandName(name);
  return (
    <span className={className}>
      <span className="text-text-primary">{whitePart}</span>
      {goldPart ? <span className="text-gold">{goldPart}</span> : null}
    </span>
  );
}
