"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { installNotifyAudioUnlock, playNotifySound } from "@/lib/notify-sounds";
import { chatAlertTag, messagePreviewText, shouldAlert } from "@/lib/alert-decision";
import { setAdminAlertStatus, shouldLatestUnreadAlert } from "@/lib/admin-alert-status";
import { autoEnableDesktopAlerts, desktopAlertsAllowed } from "@/lib/desktop-alerts";
import { ChevronDownIcon, XIcon } from "@/components/icons";
import type { AdminInfo, NotificationView } from "../../_actions";
import {
  adminHeartbeat,
  getLatestPlayerMessage,
  getNotifications,
  getUnreadMessageCount,
  getUnreadNotificationCount,
} from "../../_actions";
import { adminTabTitle } from "@/lib/unread-badge";
import { AdminProvider } from "./admin-context";
import SideNav from "./side-nav";
import TopBar from "./top-bar";
import dynamic from "next/dynamic";

// Speed: Ctrl+K palette loads on demand, not in every admin page.
const CommandPalette = dynamic(() => import("./command-palette"), {
  ssr: false,
});
import { cn } from "@/lib/utils";

function HamburgerIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function PanelIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9.5 4v16" />
    </svg>
  );
}

// First page of the bell: newest 30 unread + exact unread count. Shared by
// the mount effect and the poll/open refresh so the two stay identical.
async function fetchFirstNotificationPage() {
  const [rows, count] = await Promise.all([
    getNotifications({ limit: 30 }),
    getUnreadNotificationCount(),
  ]);
  return { rows, count };
}


/** Desktop alert via the service worker when available — it shows
 *  reliably while minimized/behind. Same tag per player + renotify
 *  off: a burst replaces the one notification silently instead of
 *  buzzing per message (Chrome "Possible spam", 2026-12-26).
 *  Falls back to the Notification constructor. */
async function showDesktopAlert(
  title: string,
  body: string,
  tag: string,
  playerId: string,
  router: { push: (href: string) => void },
) {
  // Toggle Off in Settings silences desktop alerts even when the
  // browser permission itself stays granted.
  if (!desktopAlertsAllowed()) return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration("/");
    if (reg) {
      await reg.showNotification(title, {
        body,
        tag,
        renotify: true,
        icon: "/icons/icon-192.png",
        data: { url: playerId ? `/admin?player=${playerId}` : "/admin" },
      } as NotificationOptions);
      return;
    }
  } catch { /* fall through */ }
  try {
    const n = new Notification(title, { body, tag, icon: "/icons/icon-192.png" });
    n.onclick = () => {
      window.focus();
      if (playerId) router.push(`/admin?player=${playerId}`);
      n.close();
    };
  } catch { /* permission raced away — sound already played */ }
}

export default function AdminShell({
  session,
  children,
}: {
  session: AdminInfo;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Notifications (v2 Phase 1, audit H3): the bell was hardcoded empty —
  // no loader existed at all. It now fetches on mount, polls every 30s,
  // and pages through older alerts instead of capping at 30.
  const [notifications, setNotifications] = useState<NotificationView[]>([]);
  // Bell count: notification alerts only.
  const [unreadCount, setUnreadCount] = useState(0);
  // Sidebar Inbox + tab-title count: unread player messages only. Keeping
  // the two definitions separate prevents a deposit/moderation alert from
  // looking like an unread chat message (and vice versa).
  const [inboxUnreadCount, setInboxUnreadCount] = useState(0);
  const [notifHasMore, setNotifHasMore] = useState(false);
  const [notifLoadingMore, setNotifLoadingMore] = useState(false);

  const refreshNotifications = useCallback(async () => {
    try {
      const { rows, count } = await fetchFirstNotificationPage();
      setNotifications(rows);
      setUnreadCount(count);
      setNotifHasMore(rows.length >= 30);
    } catch {
      // keep current bell state on transient errors
    }
  }, []);

  // Alert dedupe + last known unread count, shared by the realtime
  // handler and the poll fallback below.
  const alertedRef = useRef<Set<string>>(new Set());
  const tabOpenedAtRef = useRef<number | null>(null);
  const unreadCountRef = useRef<number | null>(null);
  const refreshInboxUnreadCount = useCallback(async () => {
    try {
      const count = await getUnreadMessageCount();
      const previous = unreadCountRef.current;
      unreadCountRef.current = count;
      setInboxUnreadCount(count);
      // Poll fallback (2026-12-28 v2): alert on the newest unread
      // message id created after this tab opened — even when the
      // unread COUNT did not rise (one read + one new = same count,
      // the count-only check missed exactly that). Deduped against
      // realtime by id; silent only in that exact chat foreground,
      // and the reason is recorded for Settings diagnostics.
      void previous;
      // tabOpenedAt is stamped on mount (below), NOT on the first
      // poll — stamping it 5s late made messages sent during tab
      // load look "old" and stay silent.
      const latest = await getLatestPlayerMessage().catch(() => null);
      if (
        latest &&
        shouldLatestUnreadAlert({
          latestId: latest.id,
          latestCreatedAt: latest.createdAt,
          tabOpenedAt: tabOpenedAtRef.current ?? Date.now(),
          alreadyAlerted: alertedRef.current.has(latest.id),
        })
      ) {
        alertedRef.current.add(latest.id);
        setAdminAlertStatus({ lastEventAt: new Date().toISOString() });
        const here = (window as { __pvAdminOpenPlayerId?: string | null }).__pvAdminOpenPlayerId
          ?? new URLSearchParams(window.location.search).get("player");
        if (shouldAlert({ hidden: document.hidden, focused: document.hasFocus(), viewingThatChat: here === latest.playerId })) {
          playNotifySound();
          setAdminAlertStatus({ lastAlertAt: new Date().toISOString(), lastSilentReason: null });
          void refreshNotifications();
          if ("Notification" in window && Notification.permission === "granted") {
            void showDesktopAlert(
              "PlayVault — new message",
              latest.preview ?? "New message from a customer",
              chatAlertTag(latest.playerId),
              latest.playerId,
              router,
            );
          }
        } else {
          setAdminAlertStatus({
            lastSilentReason: "That exact chat was open in front of you",
          });
        }
      }
    } catch {
      // keep current badge on transient errors
    }
  }, [refreshNotifications, router]);

  const loadMoreNotifications = useCallback(async () => {
    if (notifLoadingMore || !notifHasMore) return;
    setNotifLoadingMore(true);
    try {
      const rows = await getNotifications({
        limit: 30,
        offset: notifications.length,
      });
      setNotifications((prev) => {
        const seen = new Set(prev.map((n) => n.id));
        return [...prev, ...rows.filter((n) => !seen.has(n.id))];
      });
      setNotifHasMore(rows.length >= 30);
    } catch {
      // keep current list on transient errors
    } finally {
      setNotifLoadingMore(false);
    }
  }, [notifLoadingMore, notifHasMore, notifications.length]);

  const handleNotificationOpened = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    setUnreadCount((c) => Math.max(0, c - 1));
  }, []);

  const handleNotificationsCleared = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    setNotifHasMore(false);
  }, []);

  // Initial load lives in the effect as an inner async function (the
  // standard fetch-then-set pattern) so the compiler lint accepts it;
  // refreshNotifications above stays the single handler for poll/open.
  useEffect(() => {
    if (tabOpenedAtRef.current === null) tabOpenedAtRef.current = Date.now();
    let cancelled = false;
    async function initial() {
      try {
        const [{ rows, count }, messageCount] = await Promise.all([
          fetchFirstNotificationPage(),
          getUnreadMessageCount(),
        ]);
        if (cancelled) return;
        setNotifications(rows);
        setUnreadCount(count);
        unreadCountRef.current = messageCount;
        setInboxUnreadCount(messageCount);
        setNotifHasMore(rows.length >= 30);
      } catch {
        // Keep empty counts on transient errors; polls below reconcile.
        void refreshInboxUnreadCount();
      }
    }
    void initial();
    const bellIv = setInterval(() => void refreshNotifications(), 10_000);
    // Exact-count safety net for reads/deletes by another admin or a
    // missed realtime event. Realtime below is the instant path.
    const inboxIv = setInterval(() => void refreshInboxUnreadCount(), 3_000);
    const onInboxRead = (event: Event) => {
      const cleared = Number(
        (event as CustomEvent<{ count?: number }>).detail?.count ?? 0,
      );
      if (cleared > 0) {
        if (unreadCountRef.current !== null) {
          unreadCountRef.current = Math.max(0, unreadCountRef.current - cleared);
        }
        setInboxUnreadCount((c) => Math.max(0, c - cleared));
      }
      // Reconcile after markThreadRead lands server-side.
      window.setTimeout(() => void refreshInboxUnreadCount(), 600);
    };
    window.addEventListener("pv:inbox-read", onInboxRead);
    return () => {
      cancelled = true;
      clearInterval(bellIv);
      clearInterval(inboxIv);
      window.removeEventListener("pv:inbox-read", onInboxRead);
    };
  }, [refreshNotifications, refreshInboxUnreadCount]);
  // New-message alerts (2026-12-25): sound + desktop notification
  // even when this window is minimized or behind another profile.
  // Clicking the notification lands straight on that player's chat.
  useEffect(() => installNotifyAudioUnlock(), []);
  // Desktop alerts auto ON (2026-12-28): preference defaults On;
  // browsers only prompt from a gesture, so the first click or
  // keypress anywhere in admin asks for permission automatically.
  useEffect(() => {
    const ask = () => void autoEnableDesktopAlerts();
    window.addEventListener("pointerdown", ask);
    window.addEventListener("keydown", ask);
    return () => {
      window.removeEventListener("pointerdown", ask);
      window.removeEventListener("keydown", ask);
    };
  }, []);
  useEffect(() => {
    // SW registration for reliable minimized desktop alerts.
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    }
  }, []);
  useEffect(() => {
    let channel: { unsubscribe: () => void } | null = null;
    let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;
    const scheduleInboxReconcile = () => {
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => {
        reconcileTimer = null;
        void refreshInboxUnreadCount();
      }, 700);
    };
    async function setup() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        channel = supabase
          .channel(`admin-message-alerts-${Date.now()}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "chat_messages" },
            (payload: { new?: Record<string, unknown> }) => {
              const rec = payload.new;
              if (!rec || rec.sender !== "player") return;
              const msgId = String(rec.id ?? "");
              if (msgId && alertedRef.current.has(msgId)) return;
              if (msgId) alertedRef.current.add(msgId);
              setAdminAlertStatus({ lastEventAt: new Date().toISOString() });
              // Badge moves instantly, even minimized/on another section.
              // If this exact chat is open, InboxShell's read-clear event
              // and the exact reconcile below settle it back down.
              if (rec.is_read_by_admin !== true) {
                if (unreadCountRef.current !== null) unreadCountRef.current += 1;
                setInboxUnreadCount((c) => c + 1);
              }
              scheduleInboxReconcile();
              const playerId = String(rec.player_id ?? "");
              // Already looking at this chat? No alert needed.
              const here = (window as { __pvAdminOpenPlayerId?: string | null }).__pvAdminOpenPlayerId
                ?? new URLSearchParams(window.location.search).get("player");
              if (!shouldAlert({ hidden: document.hidden, focused: document.hasFocus(), viewingThatChat: here === playerId })) {
                setAdminAlertStatus({
                  lastSilentReason: "That exact chat was open in front of you",
                });
                return;
              }
              playNotifySound();
              setAdminAlertStatus({ lastAlertAt: new Date().toISOString(), lastSilentReason: null });
              void refreshNotifications();
              if ("Notification" in window && Notification.permission === "granted") {
                const body = messagePreviewText(rec) ?? "New message from a customer";
                void showDesktopAlert("PlayVault — new message", body, chatAlertTag(playerId), playerId, router);
              }
            },
          )
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "chat_messages" },
            () => scheduleInboxReconcile(),
          )
          .on(
            "postgres_changes",
            { event: "DELETE", schema: "public", table: "chat_messages" },
            () => scheduleInboxReconcile(),
          )
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "deposits" },
            (payload: { new?: Record<string, unknown> }) => {
              const rec = payload.new;
              if (!rec) return;
              // Deposit gets its own sound (Coin by default) so it
              // is recognisable without looking.
              let depositSound = "coin";
              try {
                depositSound = window.localStorage.getItem("pv-deposit-sound") || "coin";
              } catch { /* ignore */ }
              playNotifySound(depositSound);
              void refreshNotifications();
              const playerId = String(rec.player_id ?? "");
              if ("Notification" in window && Notification.permission === "granted") {
                void showDesktopAlert("PlayVault — new deposit", `Deposit request $${String(rec.amount ?? "")} — screenshot waiting`, `pv-deposit-${playerId}`, playerId, router);
              }
            },
          )
          .subscribe((status: string) => {
            setAdminAlertStatus({
              channel:
                status === "SUBSCRIBED"
                  ? "subscribed"
                  : status.toLowerCase().replaceAll("_", " "),
            });
            // A silently dead channel = admin hears nothing
            // (2026-12-28). Reconnect instead of staying deaf;
            // the unread poll fallback covers the gap.
            if (
              !disposed &&
              (status === "CHANNEL_ERROR" || status === "TIMED_OUT")
            ) {
              if (reconnectTimer) clearTimeout(reconnectTimer);
              reconnectTimer = setTimeout(() => {
                channel?.unsubscribe();
                channel = null;
                void setup();
              }, 3000);
            }
          }) as unknown as { unsubscribe: () => void };
      } catch {
        // realtime unavailable — poll fallback still alerts
        if (!disposed) {
          reconnectTimer = setTimeout(() => void setup(), 5000);
        }
      }
    }
    void setup();
    return () => {
      disposed = true;
      if (reconcileTimer) clearTimeout(reconcileTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      channel?.unsubscribe();
    };
  }, [refreshInboxUnreadCount, refreshNotifications, router]);

  // Tab title carries the same unread-message count as the sidebar
  // Inbox badge, so a background tab matches what the admin sees inside.
  // The bell keeps its own notification-alert count.
  useEffect(() => {
    document.title = adminTabTitle(inboxUnreadCount);
  }, [inboxUnreadCount]);

  // Agent presence heartbeat (migration 0038, fail-soft).
  useEffect(() => {
    const beat = () => void adminHeartbeat().catch(() => {});
    beat();
    const iv = setInterval(beat, 30_000);
    return () => clearInterval(iv);
  }, []);

  // Desktop: collapsible icon rail (persisted). Mobile keeps the drawer.
  // Lazy init (same pattern as the inbox snapshot) — no effect needed.
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("pv-admin-collapsed") === "1";
    } catch {
      return false;
    }
  });

  // Top bar minimize (Build 52) — default OPEN; hiding it gives the
  // inbox/chat the full height. Choice persists like the other prefs.
  const [topBarHidden, setTopBarHidden] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("pv-topbar-hidden") === "1";
    } catch {
      return false;
    }
  });

  function toggleTopBar() {
    setTopBarHidden((v) => {
      const next = !v;
      try {
        window.localStorage.setItem("pv-topbar-hidden", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  function toggleCollapsed() {
    setCollapsed((v) => {
      const next = !v;
      try {
        window.localStorage.setItem("pv-admin-collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  // Listen for sidebar open requests from mobile inbox
  useEffect(() => {
    const handler = () => setSidebarOpen(true);
    window.addEventListener("open-admin-sidebar", handler);
    return () => window.removeEventListener("open-admin-sidebar", handler);
  }, []);

  return (
    <AdminProvider value={session}>
      <div className="pv-admin pv-top-safe flex h-dvh flex-col overflow-hidden bg-bg">
        <CommandPalette />
        {topBarHidden ? (
          /* Pull-tab: hangs at the top edge, right above the inbox —
             takes zero layout space; click to bring the bar back. */
          <div className="relative z-30 h-0">
            <button
              type="button"
              onClick={toggleTopBar}
              aria-label="Show top bar"
              title="Show top bar"
              className="admin-focus absolute left-1/2 top-0 flex h-5 -translate-x-1/2 items-center rounded-b-xl border border-t-0 border-gold/50 bg-navy px-4 text-gold shadow-lg shadow-black/40 transition hover:bg-surface-elevated"
            >
              <ChevronDownIcon className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
        <div className="pv-bar relative z-30 flex h-14 shrink-0 items-center border-b border-surface-border md:h-[52px]">
          {/* Mobile menu button */}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="ml-1.5 flex h-11 w-11 items-center justify-center rounded-lg text-text-primary hover:text-gold md:hidden"
            aria-label={sidebarOpen ? "Close menu" : "Open menu"}
          >
            {sidebarOpen ? <XIcon className="h-5 w-5" /> : <HamburgerIcon className="h-5 w-5" />}
          </button>
          {/* Desktop sidebar collapse toggle */}
          <button
            type="button"
            onClick={toggleCollapsed}
            className="ml-2 hidden rounded-lg p-2 text-text-secondary transition hover:text-gold md:block"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <PanelIcon className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <TopBar
              admin={session}
              notifications={notifications}
              unreadCount={unreadCount}
              hasMoreNotifications={notifHasMore}
              loadingMoreNotifications={notifLoadingMore}
              onLoadMoreNotifications={() => void loadMoreNotifications()}
              onNotificationsOpen={() => void refreshNotifications()}
              onNotificationOpened={handleNotificationOpened}
              onNotificationsCleared={handleNotificationsCleared}
            />
          </div>
          {/* Minimize the top bar — more room for the inbox */}
          <button
            type="button"
            onClick={toggleTopBar}
            className="mr-2 shrink-0 rounded-lg p-2 text-text-secondary transition hover:text-gold"
            aria-label="Hide top bar"
            title="Hide top bar (more room for the inbox)"
          >
            <ChevronDownIcon className="h-4 w-4 rotate-180" />
          </button>
        </div>
        )}
        <div className="flex min-h-0 flex-1">
          {/* Sidebar — hidden on mobile unless open */}
          <aside
            className={cn(
              "pv-side pv-top-safe shrink-0 border-r border-surface-border transition-transform duration-150 will-change-transform md:pt-0",
              "fixed inset-y-0 left-0 z-50 w-72 max-w-[84vw] md:static md:z-auto",
              collapsed ? "md:w-[68px]" : "md:w-[clamp(176px,15vw,220px)]",
              sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
            )}
          >
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between p-3 md:hidden">
                <span className="pl-2 text-base font-bold text-text-primary">PlayVault Admin</span>
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary"
                  aria-label="Close menu"
                >
                  <XIcon className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto" onClick={() => setSidebarOpen(false)}>
                <SideNav
                  role={session.role}
                  collapsed={collapsed}
                  inboxUnreadCount={inboxUnreadCount}
                  canShortcuts={
                    session.role === "super_admin" ||
                    session.permissions.shortcuts_manage
                  }
                  canSheetLog={
                    session.role === "super_admin" ||
                    session.permissions.sheet_log
                  }
                />
              </div>
              {/* Desktop collapse control (bottom of the rail) */}
              <button
                type="button"
                onClick={toggleCollapsed}
                className="hidden items-center gap-2.5 border-t border-surface-border px-5 py-3 text-[13px] text-text-secondary transition hover:text-gold md:flex"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                <span aria-hidden className="text-base leading-none">
                  {collapsed ? "»" : "«"}
                </span>
                {!collapsed ? <span>Collapse</span> : null}
              </button>
            </div>
          </aside>
          {/* Overlay for mobile */}
          {sidebarOpen && (
            <div
              className="fixed inset-0 z-40 bg-black/65 md:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden
            />
          )}
          <main className="min-w-0 flex-1 overflow-y-auto">{children}</main>
        </div>
      </div>
    </AdminProvider>
  );
}
