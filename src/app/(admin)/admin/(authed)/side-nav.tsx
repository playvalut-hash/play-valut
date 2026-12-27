"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { AdminRole } from "../../_actions";
import { cn } from "@/lib/utils";
import { unreadBadgeLabel } from "@/lib/unread-badge";
import {
  BellIcon,
  ChartIcon,
  CardIcon,
  ChatIcon,
  GamepadIcon,
  NoteIcon,
  ShieldIcon,
  SendIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
  UsersIcon,
} from "@/components/icons";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  exact?: boolean;
}

const ITEMS: NavItem[] = [
  { href: "/admin", label: "Inbox", icon: ChatIcon, exact: true },
  { href: "/admin/games", label: "Games Library", icon: GamepadIcon },
  { href: "/admin/methods", label: "Payment Methods", icon: CardIcon },
  { href: "/admin/offers", label: "Offers", icon: TagIcon },
  { href: "/admin/promotions", label: "Promotions", icon: BellIcon },
  { href: "/admin/branding", label: "Branding", icon: SparklesIcon },
];

const SHEET_LOG_ITEM: NavItem = {
  href: "/admin/sheet-log",
  label: "Sheet Log",
  icon: NoteIcon,
};

const DASHBOARD_ITEM: NavItem = {
  href: "/admin/dashboard",
  label: "Dashboard",
  icon: ChartIcon,
};

const AGENTS_ITEM: NavItem = {
  href: "/admin/agents",
  label: "Agent Management",
  icon: UsersIcon,
};

const AUDIT_ITEM: NavItem = {
  href: "/admin/audit-log",
  label: "Audit Log",
  icon: ShieldIcon,
};

const STORAGE_ITEM: NavItem = {
  href: "/admin/storage",
  label: "Storage",
  icon: TrashIcon,
};

const SHORTCUTS_ITEM: NavItem = {
  href: "/admin/shortcuts",
  label: "Text Shortcuts",
  icon: SendIcon,
};

/** Left nav for the admin shell. Agents link only renders for super_admins.
 *  `collapsed` (desktop rail) hides labels at md+ only — the mobile drawer
 *  always shows full labels. */
export default function SideNav({
  role,
  collapsed = false,
  canShortcuts = false,
  canSheetLog = false,
  inboxUnreadCount = 0,
}: {
  role: AdminRole;
  collapsed?: boolean;
  canShortcuts?: boolean;
  canSheetLog?: boolean;
  inboxUnreadCount?: number;
}) {
  const pathname = usePathname();
  const items = [
    ...(role === "super_admin" ? [DASHBOARD_ITEM] : []),
    ...ITEMS,
    ...(canSheetLog ? [SHEET_LOG_ITEM] : []),
    ...(canShortcuts ? [SHORTCUTS_ITEM] : []),
    ...(role === "super_admin" ? [AGENTS_ITEM, STORAGE_ITEM, AUDIT_ITEM] : []),
  ];

  return (
    <nav
      aria-label="Admin sections"
      className={cn("flex flex-col gap-1 p-3", collapsed && "md:p-2")}
    >
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        const badge =
          item.href === "/admin" ? unreadBadgeLabel(inboxUnreadCount) : null;
        const label = badge
          ? `${item.label}, ${inboxUnreadCount} unread messages`
          : item.label;
        return (
          <Link
            key={item.href}
            href={item.href}
            title={label}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "admin-focus flex min-h-[44px] items-center gap-3 rounded-xl border px-3 text-[13px] font-semibold transition-colors md:min-h-[38px]",
              collapsed && "md:justify-center md:px-2",
              active
                ? "border-gold/30 bg-gold/15 text-gold"
                : "border-transparent text-text-secondary hover:bg-gold/10 hover:text-text-primary",
            )}
          >
            <span className="relative shrink-0">
              <Icon className="h-[18px] w-[18px]" />
              {badge && collapsed && (
                <span
                  aria-hidden
                  className="absolute -right-2.5 -top-2 hidden min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[9px] font-bold leading-4 text-gold-ink md:flex"
                >
                  {badge}
                </span>
              )}
            </span>
            <span className={cn("min-w-0 flex-1 truncate", collapsed && "md:hidden")}>
              {item.label}
            </span>
            {badge && (
              <span
                aria-hidden
                className={cn(
                  "ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gold px-1.5 text-[10px] font-bold text-gold-ink",
                  collapsed && "md:hidden",
                )}
              >
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
