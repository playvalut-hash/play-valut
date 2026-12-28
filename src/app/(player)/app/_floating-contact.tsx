"use client";

import { usePathname } from "next/navigation";

import {
  visibleContactButtons,
  type ContactChannelId,
  type ContactLinks,
} from "@/lib/contact-links";
import { FacebookIcon, TelegramIcon, WhatsAppIcon } from "@/components/icons";

/**
 * Floating contact buttons, WhatsApp-Gemini style: a small stack
 * of round brand icons pinned above the mobile tab bar (bottom
 * right on desktop too), stacked above the floating green chat
 * button. Each opens the external app/site.
 * Hidden on the support chat screen itself — the composer and
 * scroll-to-bottom arrow live there, and support is already open.
 * A channel renders only when admin switched it on AND filled a
 * valid link/number (see contact-links).
 */

const CHANNEL_STYLE: Record<
  ContactChannelId,
  { bg: string; Icon: typeof WhatsAppIcon }
> = {
  whatsapp: { bg: "#25D366", Icon: WhatsAppIcon },
  facebook: { bg: "#1877F2", Icon: FacebookIcon },
  telegram: { bg: "#229ED9", Icon: TelegramIcon },
};

export default function FloatingContactButtons({
  links,
}: {
  links: ContactLinks;
}) {
  const pathname = usePathname();
  const buttons = visibleContactButtons(links);
  if (buttons.length === 0) return null;
  if (pathname === "/app/chat") return null;

  return (
    <div
      className="fixed bottom-[calc(9.75rem+env(safe-area-inset-bottom))] right-3 z-40 flex flex-col gap-2.5 md:bottom-24 md:right-5"
    >
      {buttons.map(({ id, label, href }) => {
        const { bg, Icon } = CHANNEL_STYLE[id];
        return (
          <a
            key={id}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Chat on ${label}`}
            title={label}
            className="flex h-11 w-11 items-center justify-center rounded-full text-white shadow-lg shadow-black/40 ring-1 ring-white/25 transition-transform hover:scale-105 active:scale-95 md:h-12 md:w-12"
            style={{ backgroundColor: bg }}
          >
            <Icon className="h-6 w-6" />
          </a>
        );
      })}
    </div>
  );
}
