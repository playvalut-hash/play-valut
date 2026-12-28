/**
 * Floating contact buttons (WhatsApp / Facebook page / Telegram).
 *
 * Admin fills a link or number per channel in Branding and can
 * switch each one on/off. A button shows on the player site only
 * when its toggle is on AND its value resolves to a safe https
 * link — empty or invalid values never render, so players never
 * tap a dead button.
 */

export type ContactChannelId = "whatsapp" | "facebook" | "telegram";

export interface ContactChannelSetting {
  value: string;
  enabled: boolean;
}

export interface ContactLinks {
  whatsapp: ContactChannelSetting;
  facebook: ContactChannelSetting;
  telegram: ContactChannelSetting;
}

export const EMPTY_CONTACT_LINKS: ContactLinks = {
  whatsapp: { value: "", enabled: true },
  facebook: { value: "", enabled: true },
  telegram: { value: "", enabled: true },
};

export interface VisibleContactButton {
  id: ContactChannelId;
  label: string;
  href: string;
}

const CHANNEL_LABELS: Record<ContactChannelId, string> = {
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  telegram: "Telegram",
};

/**
 * WhatsApp accepts a phone number in any common format
 * ("+1 555 123 4567", "0092...", "15551234567") or a ready link
 * (wa.me / api.whatsapp.com / chat.whatsapp.com invite).
 * Numbers become https://wa.me/<digits> so the tap opens the
 * WhatsApp app chat directly.
 */
export function whatsappHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value) || /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//i.test(value)) {
    const url = parseHttps(value);
    if (!url) return null;
    const host = url.hostname.toLowerCase();
    if (
      host === "wa.me" ||
      host.endsWith(".whatsapp.com") ||
      host === "whatsapp.com"
    ) {
      return url.toString();
    }
    return null;
  }
  // Phone number: keep digits, drop a leading international 00.
  let digits = value.replace(/[^\d]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length < 7 || digits.length > 15) return null;
  return `https://wa.me/${digits}`;
}

/** Facebook page link: full URL, bare facebook.com/... or fb.com/... */
export function facebookHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const url = parseHttps(value);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (
    host === "facebook.com" ||
    host.endsWith(".facebook.com") ||
    host === "fb.com" ||
    host.endsWith(".fb.com") ||
    host === "m.me" ||
    host.endsWith(".m.me")
  ) {
    return url.toString();
  }
  return null;
}

/**
 * Telegram accepts a full t.me link, a bare t.me/handle, or just
 * the @handle / handle.
 */
export function telegramHref(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (/^@?[A-Za-z0-9_]{3,64}$/.test(value)) {
    return `https://t.me/${value.replace(/^@/, "")}`;
  }
  const url = parseHttps(value);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (host === "t.me" || host.endsWith(".t.me") || host === "telegram.me") {
    return url.toString();
  }
  return null;
}

function parseHttps(value: string): URL | null {
  try {
    const url = new URL(
      /^https?:\/\//i.test(value) ? value : `https://${value}`,
    );
    if (url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

export function contactHref(
  id: ContactChannelId,
  raw: string,
): string | null {
  if (id === "whatsapp") return whatsappHref(raw);
  if (id === "facebook") return facebookHref(raw);
  return telegramHref(raw);
}

/**
 * Validate one admin-entered value. Empty is fine (button stays
 * hidden); a non-empty value must resolve, otherwise the admin
 * gets a plain error at Save instead of a silently dead button.
 */
export function validateContactValue(
  id: ContactChannelId,
  raw: string,
): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.length > 300) {
    return `${CHANNEL_LABELS[id]} link is too long`;
  }
  if (!contactHref(id, value)) {
    if (id === "whatsapp") {
      return "WhatsApp: enter a phone number with country code (for example +1 555 123 4567) or a wa.me link";
    }
    if (id === "facebook") {
      return "Facebook: enter your page link (for example facebook.com/yourpage)";
    }
    return "Telegram: enter your t.me link or @handle";
  }
  return null;
}

/** Buttons to render: toggle on + value resolves, fixed order. */
export function visibleContactButtons(
  links: ContactLinks,
): VisibleContactButton[] {
  const order: ContactChannelId[] = ["whatsapp", "facebook", "telegram"];
  const buttons: VisibleContactButton[] = [];
  for (const id of order) {
    const setting = links[id];
    if (!setting.enabled) continue;
    const href = contactHref(id, setting.value);
    if (!href) continue;
    buttons.push({ id, label: CHANNEL_LABELS[id], href });
  }
  return buttons;
}
