"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  AdminInfo,
  ChatMessageView,
  PlayerDetailView,
  PlayerOverview,
} from "../../_actions";
import {
  deletePlayer,
  getInboxOverview,
  getPlayerDetail,
  getThread,
  markThreadRead,
} from "../../_actions";
import { cn, titleCaseName } from "@/lib/utils";
import { useBubbleColor } from "@/lib/use-bubble-color";
import { mergeThreadMessages } from "@/lib/thread-merge";
import { compareInboxPlayers } from "@/lib/inbox-order";
import { displayTagLabel, tagColor } from "@/lib/tag-colors";
import {
  appendRealtimeMessage,
  patchOverviewForRealtime,
  realtimeRowToAdminMessage,
  type RealtimeChatRow,
} from "@/lib/admin-realtime";
import { ChatIcon, ChevronDownIcon, SearchIcon } from "@/components/icons";
import ThreadView from "./thread";
import DetailsPanel from "./details-panel";
import { Avatar, timeAgo } from "./ui-bits";

type Filter = "all" | "unread" | "action" | "active";

/** Single-flight refresh: one run at a time + one queued trailing
 *  run, so a slow server delays but never starves an update. */
function useSingleFlight(run: () => Promise<void>): () => Promise<void> {
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  }, [run]);
  const stateRef = useRef<{ inFlight: Promise<void> | null; queued: boolean }>({
    inFlight: null,
    queued: false,
  });
  return useCallback(() => {
    const state = stateRef.current;
    if (state.inFlight) {
      state.queued = true;
      return state.inFlight;
    }
    const start = (): Promise<void> => {
      state.inFlight = (async () => {
        try {
          await runRef.current();
        } finally {
          state.inFlight = null;
          if (state.queued) {
            state.queued = false;
            void start();
          }
        }
      })();
      return state.inFlight;
    };
    return start();
  }, []);
}


const PlayerRow = memo(function PlayerRow({
  player,
  selected,
  onSelect,
  onPrefetch,
}: {
  player: PlayerOverview;
  selected: boolean;
  onSelect: (id: string) => void;
  onPrefetch: (id: string) => void;
}) {
  const actionNeeded = player.pendingDeposits > 0 || player.creatingAccounts > 0;
  return (
    <button
      type="button"
      onClick={() => onSelect(player.id)}
      onMouseEnter={() => onPrefetch(player.id)}
      aria-current={selected ? "true" : undefined}
      className={cn(
        "admin-focus admin-lift block w-full border-b border-surface-border/50 px-3 py-2.5 text-left",
        selected ? "bg-gold/10" : "hover:bg-surface-card/60",
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="relative shrink-0">
          <Avatar name={player.displayName} />
          {player.isOnline && (
            <span
              aria-label="Active now"
              className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-bg-2 bg-emerald-400"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            {/* Hierarchy (2026-12-28): ONLY the player name is bold
                white in the row. The global bold-white lift maps
                font-normal to 650 and buttons to 800 uppercase, so
                the preview/date below pin a true 400 weight and
                natural case explicitly. */}
            <p className="truncate text-[14px] font-bold normal-case text-white">
              {titleCaseName(player.displayName)}
            </p>
            <span className="shrink-0 text-[10px] normal-case text-text-muted [font-weight:400]">
              {/* No-message rows show signup age ("now" for a fresh
                  registration) so the top row explains itself. */}
              {timeAgo(player.lastMessageAt ?? player.createdAt)}
            </span>
          </div>
          <p className="truncate text-[11px] normal-case text-text-muted [font-weight:400]">
            {player.lastPreview ?? "No messages yet"}
          </p>
          <div className="mt-1 flex items-center gap-1">
            {player.isOnline && (
              <span className="rounded-full bg-emerald-400/15 px-1.5 py-px text-[10px] [font-weight:600] text-emerald-400">
                Active
              </span>
            )}
            {player.unreadCount > 0 && (
              <span className="rounded-full bg-gold px-1.5 py-px text-[10px] [font-weight:700] text-gold-ink">
                {player.unreadCount}
              </span>
            )}
            {actionNeeded && (
              <span className="rounded-full bg-gold/15 px-1.5 py-px text-[10px] [font-weight:600] text-gold">
                Action needed
              </span>
            )}
            {player.email === null && player.returningGuest && (
              <span className="rounded-full bg-gold/15 px-1.5 py-px text-[10px] [font-weight:600] text-gold">
                Returning
                {player.returningVisits != null && player.returningVisits > 1
                  ? ` ×${player.returningVisits}`
                  : ""}
              </span>
            )}
            {player.tags.slice(0, 3).map((t) => {
              const c = tagColor(t);
              return (
                <span
                  key={t}
                  style={{ color: c.text, backgroundColor: c.bg, borderColor: c.border }}
                  className="truncate rounded-full border px-1.5 py-px text-[10px] [font-weight:600]"
                >
                  {displayTagLabel(t)}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </button>
  );
});

/* ── Inbox state persistence ──────────────────────────────────────────────
 * Navigating to another admin section and back REMOUNTS this shell, which
 * used to wipe the conversation cache and the open player (live-test find,
 * Build 37). A small sessionStorage snapshot (open player + a few cached
 * threads) is restored on mount and silently revalidated, so coming back
 * to the inbox is instant and keeps your place. */
const INBOX_SNAP_KEY = "pv-inbox-v1";
type InboxSnap = {
  v: 1;
  selectedId: string | null;
  entries: Array<
    [string, { thread: ChatMessageView[]; detail: PlayerDetailView | null }]
  >;
};
function loadInboxSnapshot(): InboxSnap | null {
  try {
    const raw = sessionStorage.getItem(INBOX_SNAP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as InboxSnap;
    if (parsed.v !== 1 || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Business Inbox: flexible player list · flexible WhatsApp-style thread ·
 * 336px details panel. Uses Supabase Realtime for instant updates.
 */
export default function InboxShell({
  admin,
  overview: initialOverview,
  selectedId: initialSelectedId,
  thread: initialThread,
  detail: initialDetail,
  games,
  gamesCount,
  methods,
  methodsCount,
  tagOptions,
  bubbleColorId: initialBubbleColorId = "gold",
}: {
  admin: AdminInfo;
  overview: PlayerOverview[];
  selectedId: string | null;
  thread: ChatMessageView[];
  detail: PlayerDetailView | null;
  games: Array<{ id: string; name: string }>;
  gamesCount: number;
  methods: Array<{
    id: string;
    name: string;
    brandColor: string | null;
    accountName: string;
    handle: string;
    note: string | null;
    payLink: string | null;
  }>;
  methodsCount: number;
  tagOptions: string[];
  bubbleColorId?: string;
}) {
  const bubbleColorId = useBubbleColor(initialBubbleColorId);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [tag, setTag] = useState<string>("");

  // Snapshot from a previous mount of this shell (section navigation
  // remounts it) — restores the open conversation + cache instantly.
  const [restored] = useState<InboxSnap | null>(loadInboxSnapshot);
  const restoredEntry = (id: string | null) =>
    id ? restored?.entries.find(([k]) => k === id)?.[1] : undefined;

  // Client-side selection: instant, no page reload
  // Overview lives in state so Realtime can update it WITHOUT
  // router.refresh() (a full page re-render per event was a top speed killer).
  const [overview, setOverview] = useState<PlayerOverview[]>(initialOverview);
  // Bumped when a game_accounts row changes for the open player, so
  // credential cards drop cached passwords and show the new one
  // without a hard refresh (user rule, 2026-12-23).
  const [accountsLiveNonce, setAccountsLiveNonce] = useState(0);
  // Pagination (v2 Phase 1, audit H2): the list is a window, not the whole
  // base. Search runs server-side; Load more pages through older players.
  const [hasMore, setHasMore] = useState(initialOverview.length >= 100);
  const [loadingMore, setLoadingMore] = useState(false);
  const queryRef = useRef("");
  const overviewRef = useRef<PlayerOverview[]>(initialOverview);
  useEffect(() => {
    queryRef.current = query;
  }, [query]);
  useEffect(() => {
    overviewRef.current = overview;
  }, [overview]);
  // Desktop details-panel collapse (Build 50) — persisted, same pattern
  // as the sidebar rail in admin-shell.
  const [panelCollapsed, setPanelCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("pv-details-collapsed") === "1";
    } catch {
      return false;
    }
  });

  function togglePanel() {
    setPanelCollapsed((v) => {
      const next = !v;
      try {
        window.localStorage.setItem("pv-details-collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

  // Mouse-drag resize for the details panel (Build 51) — drag its left
  // edge; width persists like the collapse choice. Desktop only.
  const PANEL_MIN_W = 280;
  const PANEL_MAX_W = 560;
  const PANEL_DEFAULT_W = 336;
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const v = Number(window.localStorage.getItem("pv-details-width"));
      return Number.isFinite(v) && v >= PANEL_MIN_W && v <= PANEL_MAX_W
        ? v
        : PANEL_DEFAULT_W;
    } catch {
      return PANEL_DEFAULT_W;
    }
  });
  const panelRef = useRef<HTMLDivElement | null>(null);

  function persistPanelWidth(w: number) {
    try {
      window.localStorage.setItem("pv-details-width", String(Math.round(w)));
    } catch {
      // ignore
    }
  }

  function onPanelDragStart(e: { clientX: number; preventDefault: () => void }) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelRef.current?.offsetWidth ?? panelWidth;
    const onMove = (ev: MouseEvent) => {
      const w = Math.min(
        PANEL_MAX_W,
        Math.max(PANEL_MIN_W, startW + (startX - ev.clientX)),
      );
      setPanelWidth(w);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
      const w = panelRef.current?.offsetWidth;
      if (w) persistPanelWidth(w);
    };
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function resetPanelWidth() {
    setPanelWidth(PANEL_DEFAULT_W);
    persistPanelWidth(PANEL_DEFAULT_W);
  }
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialSelectedId ?? restored?.selectedId ?? null,
  );
  const [thread, setThread] = useState<ChatMessageView[]>(() => {
    if (initialThread.length > 0) return initialThread;
    return (
      restoredEntry(initialSelectedId ?? restored?.selectedId ?? null)
        ?.thread ?? initialThread
    );
  });
  // Mirror of the displayed thread for the poll refresh callback, plus
  // whether the user loaded older pages (audit M3 merge gate).
  const threadRef = useRef<ChatMessageView[]>([]);
  const hasOlderRef = useRef(false);
  const [detail, setDetail] = useState<PlayerDetailView | null>(() => {
    if (initialDetail) return initialDetail;
    return (
      restoredEntry(initialSelectedId ?? restored?.selectedId ?? null)
        ?.detail ?? initialDetail
    );
  });
  const [loadingThread, setLoadingThread] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"details" | null>(null);
  const selectedIdRef = useRef<string | null>(initialSelectedId);
  useEffect(() => {
    selectedIdRef.current = selectedId;
    // AdminShell alert rule: silent only when this exact chat is open
    // foreground. URL ?player= is absent for restored selections, so
    // publish the open chat id for the shell to read.
    (window as { __pvAdminOpenPlayerId?: string | null }).__pvAdminOpenPlayerId = selectedId;
    return () => {
      (window as { __pvAdminOpenPlayerId?: string | null }).__pvAdminOpenPlayerId = null;
    };
  }, [selectedId]);

  // Conversation cache: reopening a player is INSTANT (stale-while-revalidate).
  // Stable Map held in state (never re-set), seeded with the server-loaded
  // conversation so the initially open player reopens instantly too.
  const [cache] = useState(() => {
    const m = new Map<
      string,
      { thread: ChatMessageView[]; detail: PlayerDetailView | null }
    >();
    if (restored) {
      for (const [id, entry] of restored.entries) m.set(id, entry);
    }
    if (initialSelectedId) {
      m.set(initialSelectedId, { thread: initialThread, detail: initialDetail });
    }
    return m;
  });

  // Silent refetch of the open conversation — actions (approve, send, tags…)
  // call this instead of router.refresh() so updates appear INSTANTLY
  // without a manual page refresh.
  // An OPEN conversation is a READ conversation (Build 48): clear the
  // player's unread badge in the list instantly, don't wait for the
  // overview refetch / realtime cycle to catch up.
  const clearUnreadLocal = useCallback((id: string) => {
    const cleared =
      overviewRef.current.find((p) => p.id === id)?.unreadCount ?? 0;
    if (cleared === 0) return;
    const next = overviewRef.current.map((p) =>
      p.id === id ? { ...p, unreadCount: 0 } : p,
    );
    overviewRef.current = next;
    setOverview(next);
    // Sidebar badge/tab title clear in the same instant as the row badge;
    // AdminShell also reconciles against the exact server count.
    window.dispatchEvent(
      new CustomEvent("pv:inbox-read", { detail: { count: cleared } }),
    );
  }, []);

  /* ── Optimistic UI (instant sends / tags / creating accounts) ─────────
   * Server actions take seconds on a cold start, and the user saw NOTHING
   * until the round trip finished. So sends append a local echo instantly,
   * tags patch the detail instantly, and a creating account shows a
   * placeholder row instantly. Server truth always wins on refresh:
   * echoes whose real message arrived are pruned below, and detail
   * patches are overwritten by the refetched detail. Failures revert
   * (the caller drops its echo / re-patches the snapshot). */
  const [optimisticMsgs, setOptimisticMsgs] = useState<ChatMessageView[]>([]);
  const appendOptimistic = useCallback((msg: ChatMessageView) => {
    setOptimisticMsgs((prev) => [...prev, msg]);
  }, []);
  const dropOptimistic = useCallback((id: string) => {
    setOptimisticMsgs((prev) => prev.filter((m) => m.id !== id));
  }, []);
  /* Optimistic clear (2026-12-27 rule): history blanks the instant
     the admin confirms — thread, game accounts, pending deposits,
     notes/tags and the inbox row — even though the server delete
     (rows + storage objects) takes seconds. The cache entry is
     filtered too, so reopening the player cannot resurrect cleared
     rows while the delete is still running. Full clear keeps
     nothing; a scoped clear keeps rows newer than the cutoff. On
     failure the caller refetches (server truth restores the view). */
  const clearThreadOptimistic = useCallback(
    (playerId: string, olderThanDays?: number) => {
      const cutoff =
        olderThanDays === undefined
          ? null
          : Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
      const keepAt = (createdAt: string) =>
        cutoff !== null && Date.parse(createdAt) >= cutoff;
      const keep = (m: ChatMessageView) => keepAt(m.createdAt);
      const clearDetail = (
        detail: PlayerDetailView | null,
      ): PlayerDetailView | null =>
        detail
          ? {
              ...detail,
              tags: cutoff === null ? [] : detail.tags,
              notes: detail.notes.filter((n) => keepAt(n.createdAt)),
              accounts: detail.accounts.filter((a) => keepAt(a.createdAt)),
              pendingDeposits: detail.pendingDeposits.filter((d) =>
                keepAt(d.createdAt),
              ),
            }
          : detail;
      const entry = cache.get(playerId);
      if (entry) {
        cache.set(playerId, {
          thread: entry.thread.filter(keep),
          detail: clearDetail(entry.detail),
        });
      }
      if (selectedIdRef.current === playerId) {
        const next = threadRef.current.filter(keep);
        threadRef.current = next;
        setThread(next);
        setDetail((prev) =>
          prev && prev.player.id === playerId ? clearDetail(prev) : prev,
        );
        if (cutoff === null) hasOlderRef.current = false;
      }
      setOptimisticMsgs((prev) =>
        prev.filter((m) => m.playerId !== playerId || keep(m)),
      );
      if (cutoff === null) {
        setOverview((prev) =>
          prev.map((p) =>
            p.id === playerId
              ? {
                  ...p,
                  tags: [],
                  unreadCount: 0,
                  pendingDeposits: 0,
                  creatingAccounts: 0,
                  lastMessageAt: null,
                  lastPreview: null,
                }
              : p,
          ),
        );
      }
    },
    [cache],
  );
  const patchDetailOptimistic = useCallback(
    (
      playerId: string,
      patch: {
        tags?: string[];
        accounts?: PlayerDetailView["accounts"];
        notes?: PlayerDetailView["notes"];
        pendingDeposits?: PlayerDetailView["pendingDeposits"];
        isBlocked?: boolean;
      },
    ) => {
      if (selectedIdRef.current !== playerId) return;
      const { isBlocked, ...rest } = patch;
      setDetail((prev) =>
        prev && prev.player.id === playerId
          ? {
              ...prev,
              ...rest,
              player:
                isBlocked === undefined
                  ? prev.player
                  : { ...prev.player, isBlocked },
            }
          : prev,
      );
      if (patch.tags) {
        const tags = patch.tags;
        setOverview((prev) =>
          prev.map((p) => (p.id === playerId ? { ...p, tags } : p)),
        );
      }
    },
    [],
  );

  const refreshSelectedRef = useRef<() => Promise<void>>(async () => {});
  // Delete player: row + selection clear INSTANTLY; on failure the
  // overview snapshot and selection come back and the error rethrows
  // for the panel to show (speed rule 2026-12-24).
  const deletePlayerOptimistic = useCallback(
    async (playerId: string) => {
      const prevOverview = overviewRef.current;
      const prevSelected = selectedIdRef.current;
      setOverview((prev) => prev.filter((p) => p.id !== playerId));
      if (prevSelected === playerId) {
        setSelectedId(null);
        setThread([]);
        threadRef.current = [];
        setDetail(null);
      }
      cache.delete(playerId);
      try {
        await deletePlayer(admin.id, playerId);
      } catch (err) {
        setOverview(prevOverview);
        if (prevSelected === playerId) {
          setSelectedId(playerId);
          void refreshSelectedRef.current();
        }
        throw err;
      }
    },
    [admin.id, cache],
  );

  // Single-flight + one queued trailing run (2026-12-26 late bug):
  // the old sequence guard dropped every result when a round trip
  // took longer than the 5s poll, so player messages never appeared
  // in the open thread. A slow server may delay an update now, but
  // can never starve it. Thread applies as soon as it lands; the
  // heavier detail fetch no longer blocks message display.
  const refreshSelectedOnce = useCallback(async () => {
    const id = selectedIdRef.current;
    if (!id) return;
    try {
      const t = await getThread(id);
      if (selectedIdRef.current !== id) return;
      // Merge keeps user-loaded older pages across polls (audit M3); a
      // short window means the full history fits, so stale older pages
      // drop and pagination resets. The cache keeps the fresh window.
      const merged = hasOlderRef.current
        ? mergeThreadMessages(threadRef.current, t, 200, (m) => m.createdAt)
        : t;
      if (t.length < 200) hasOlderRef.current = false;
      const cachedDetail = cache.get(id)?.detail ?? null;
      cache.set(id, { thread: t, detail: cachedDetail });
      // Prune confirmed echoes: a local echo whose real message is in
      // this fresh thread drops out (the real one renders instead).
      setOptimisticMsgs((prev) =>
        prev.filter(
          (e) =>
            e.playerId !== id ||
            !t.some(
              (m) =>
                m.sender === e.sender &&
                m.kind === e.kind &&
                (m.text ?? null) === (e.text ?? null) &&
                Date.parse(m.createdAt) >= Date.parse(e.createdAt) - 10000,
            ),
        ),
      );
      threadRef.current = merged;
      setThread(merged);
      // The admin is looking at this thread: anything in it — including
      // messages that arrived while it was open — counts as read.
      markThreadRead(admin.id, id).catch(() => {});
      clearUnreadLocal(id);
    } catch {
      // keep current view on transient errors
      return;
    }
    try {
      const d = await getPlayerDetail(id);
      const entry = cache.get(id);
      if (entry) cache.set(id, { thread: entry.thread, detail: d });
      if (selectedIdRef.current === id) setDetail(d);
    } catch {
      // detail is secondary; the thread already updated
    }
  }, [cache, admin.id, clearUnreadLocal]);
  const refreshSelected = useSingleFlight(refreshSelectedOnce);
  useEffect(() => {
    refreshSelectedRef.current = refreshSelected;
  }, [refreshSelected]);

  // Persist a compact snapshot whenever the open conversation changes,
  // so a remount (section navigation and back) restores it instantly.
  useEffect(() => {
    try {
      const entries = [...cache.entries()]
        .slice(-6)
        .map(
          ([id, v]) =>
            [
              id,
              { thread: v.thread.slice(-150), detail: v.detail },
            ] as InboxSnap["entries"][number],
        );
      const snap: InboxSnap = { v: 1, selectedId, entries };
      sessionStorage.setItem(INBOX_SNAP_KEY, JSON.stringify(snap));
    } catch {
      // storage full / unavailable — persistence is best-effort
    }
  }, [cache, selectedId, thread, detail]);

  // If this mount restored a conversation the server did not load, silently
  // revalidate it once so the restored view is also fresh.
  const restoredOnceRef = useRef(false);
  useEffect(() => {
    if (restoredOnceRef.current) return;
    restoredOnceRef.current = true;
    if (!initialSelectedId && restored?.selectedId) {
      void refreshSelected();
    }
  }, [initialSelectedId, restored, refreshSelected]);

  // Background prefetch — THREAD ONLY, after a 200ms hover pause, one
  // pending slot (sweeping the mouse across rows no longer fires a query
  // storm). Detail loads on click; touch devices skip prefetch entirely.
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchPlayer = useCallback(
    (id: string) => {
      if (cache.has(id)) return;
      if (prefetchTimerRef.current) clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = setTimeout(() => {
        prefetchTimerRef.current = null;
        if (cache.has(id)) return;
        void (async () => {
          try {
            const t = await getThread(id);
            if (!cache.has(id)) cache.set(id, { thread: t, detail: null });
          } catch {
            // prefetch is best-effort
          }
        })();
      }, 200);
    },
    [cache],
  );

  const selectPlayerRef = useRef<(id: string | null) => Promise<void>>(
    async () => {},
  );
  const handleRowSelect = useCallback((id: string) => {
    void selectPlayerRef.current(
      id === selectedIdRef.current ? null : id,
    );
  }, []);

  async function selectPlayer(id: string | null) {
    if (id === selectedId) {
      setSelectedId(null);
      setThread([]);
      threadRef.current = [];
      hasOlderRef.current = false;
      setDetail(null);
      return;
    }
    setSelectedId(id);
    setMobilePanel(null);
    if (!id) {
      setThread([]);
      threadRef.current = [];
      hasOlderRef.current = false;
      setDetail(null);
      return;
    }
    // Cache hit → show instantly, refresh silently in the background.
    const cached = cache.get(id);
    if (cached) {
      setThread(cached.thread);
      threadRef.current = cached.thread;
      hasOlderRef.current = false;
      setDetail(cached.detail);
      setLoadingThread(false);
      clearUnreadLocal(id);
      void refreshSelected();
      markThreadRead(admin.id, id).catch(() => {});
      return;
    }
    // Cache miss → thread FIRST (chat appears ASAP), detail right after.
    setThread([]);
    setDetail(null);
    setLoadingThread(true);
    try {
      const t = await getThread(id);
      if (selectedIdRef.current !== id) return;
      setThread(t);
      threadRef.current = t;
      hasOlderRef.current = false;
      setLoadingThread(false);
      clearUnreadLocal(id);
      markThreadRead(admin.id, id).catch(() => {});
      const d = await getPlayerDetail(id);
      cache.set(id, { thread: t, detail: d });
      if (selectedIdRef.current === id) setDetail(d);
    } catch {
      setLoadingThread(false);
    }
  }

  useEffect(() => {
    selectPlayerRef.current = selectPlayer;
  });

  // Realtime: TARGETED updates only — no router.refresh() storms.
  // - Event for the OPEN player  -> refresh that thread (250ms coalesce).
  // - Any event                  -> refresh the overview list (1.5s coalesce).
  // - A slow 30s safety poll covers anything Realtime might miss.
  const overviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshOverviewOnce = useCallback(async () => {
    try {
      const q = queryRef.current.trim();
      // Deep-scrolled (2,000 players loaded): refetching every loaded
      // row on each realtime event would crawl. Refresh the first
      // page and merge it into the loaded list instead — new/active
      // players surface, scrolled-to rows stay put. Trade-off: a
      // guest who logs out while deep-scrolled lingers until reload.
      if (!q && overviewRef.current.length > 100) {
        const rows = await getInboxOverview({ limit: 100 });
        setOverview((prev) => {
          const byId = new Map(prev.map((p) => [p.id, p]));
          for (const r of rows) byId.set(r.id, r);
          // Same activity order as the server: signup counts, so a
          // new no-message registration merges in at the top.
          return [...byId.values()].sort(compareInboxPlayers);
        });
        return;
      }
      const limit = Math.max(100, overviewRef.current.length);
      const rows = await getInboxOverview({
        search: q || undefined,
        limit,
      });
      setOverview(rows);
      setHasMore(rows.length >= limit);
    } catch {
      // keep current list on transient errors
    }
  }, []);

  // Single-flight: parallel overview fetches used to land out of
  // order, an older response overwriting newer rows (stale preview /
  // unread). One run at a time + one queued trailing run.
  const refreshOverview = useSingleFlight(refreshOverviewOnce);

  const scheduleOverview = useCallback(() => {
    if (overviewTimerRef.current) return;
    overviewTimerRef.current = setTimeout(() => {
      overviewTimerRef.current = null;
      void refreshOverview();
    }, 400);
  }, [refreshOverview]);

  const scheduleSelected = useCallback(() => {
    if (selectedTimerRef.current) return;
    selectedTimerRef.current = setTimeout(() => {
      selectedTimerRef.current = null;
      void refreshSelected();
    }, 250);
  }, [refreshSelected]);

  useEffect(() => {
    let channel: { unsubscribe: () => void } | null = null;

    async function setup() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        const onEvent =
          (table: string) =>
          (payload: {
            eventType?: string;
            new?: unknown;
            old?: unknown;
          }) => {
            // NEVER drop hidden-tab events (2026-12-26 bug): minimized /
            // other-tab admin missed messages until manual return.
            const rec = (payload.new ?? payload.old) as
              | { player_id?: string }
              | undefined;
            // FAST PATH (2026-12-26 late): apply the realtime row
            // itself — open thread + inbox row update the instant the
            // event lands, no server round trip. The scheduled
            // refetch below only reconciles (cards, counts, detail).
            if (table === "chat_messages" && payload.eventType === "INSERT") {
              const row = payload.new as RealtimeChatRow;
              setOverview((prev) => {
                const next = patchOverviewForRealtime(
                  prev,
                  row,
                  selectedIdRef.current,
                );
                if (next !== prev) overviewRef.current = next;
                return next;
              });
              if (
                typeof row.player_id === "string" &&
                row.player_id === selectedIdRef.current
              ) {
                const msg = realtimeRowToAdminMessage(row);
                if (msg) {
                  const next = appendRealtimeMessage(
                    threadRef.current,
                    msg as ChatMessageView,
                  );
                  if (next !== threadRef.current) {
                    threadRef.current = next;
                    setThread(next);
                    const entry = cache.get(row.player_id);
                    if (entry) {
                      cache.set(row.player_id, {
                        thread: next,
                        detail: entry.detail,
                      });
                    }
                  }
                }
              }
            }
            if (
              table === "chat_messages" &&
              payload.eventType === "DELETE"
            ) {
              const old = payload.old as { id?: string } | undefined;
              if (old?.id) {
                const next = threadRef.current.filter(
                  (m) => m.id !== old.id,
                );
                if (next.length !== threadRef.current.length) {
                  threadRef.current = next;
                  setThread(next);
                }
              }
            }
            if (rec?.player_id && rec.player_id === selectedIdRef.current) {
              if (table === "game_accounts") {
                setAccountsLiveNonce((n) => n + 1);
              }
              scheduleSelected();
            }
            scheduleOverview();
          };
        channel = supabase
          .channel("admin-inbox")
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "chat_messages" },
            onEvent("chat_messages"),
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "deposits" },
            onEvent("deposits"),
          )
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "game_accounts" },
            onEvent("game_accounts"),
          )
          .subscribe() as unknown as { unsubscribe: () => void };
      } catch {
        // realtime unavailable — the safety poll below still runs
      }
    }
    void setup();
    // Fallback poll runs even hidden (Chrome throttles it anyway);
    // realtime above is the fast path.
    const poll = setInterval(() => {
      void refreshOverview();
      void refreshSelected();
    }, 5000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshOverview();
        void refreshSelected();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      channel?.unsubscribe();
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refreshSelected, refreshOverview, scheduleOverview, scheduleSelected, cache]);

  // Server-side search (audit H2): typing searches the whole player base,
  // not just the loaded window. Clearing the search restores the default
  // newest-first window. A sequence guard drops stale responses.
  const searchSeqRef = useRef(0);
  const firstQueryRef = useRef(true);
  useEffect(() => {
    if (firstQueryRef.current) {
      firstQueryRef.current = false;
      return;
    }
    const q = query.trim();
    const seq = ++searchSeqRef.current;
    const timer = setTimeout(async () => {
      try {
        const rows = await getInboxOverview({
          search: q || undefined,
          limit: 100,
        });
        if (seq !== searchSeqRef.current) return;
        setOverview(rows);
        setHasMore(rows.length >= 100);
      } catch {
        // keep current list on transient errors
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const q = queryRef.current.trim();
      const rows = await getInboxOverview({
        search: q || undefined,
        limit: 100,
        offset: overviewRef.current.length,
      });
      setOverview((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...rows.filter((p) => !seen.has(p.id))];
      });
      setHasMore(rows.length >= 100);
    } catch {
      // keep current list on transient errors
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, hasMore]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || filter !== "all" || tag) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, filter, tag, loadMore, overview.length]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Always render in activity order (signup counts as activity),
    // whatever order pages/merges appended rows in — a new registered
    // player is at the top of All, not only under Active.
    return [...overview].sort(compareInboxPlayers).filter((p) => {
      if (filter === "unread" && p.unreadCount === 0) return false;
      if (
        filter === "action" &&
        p.pendingDeposits === 0 &&
        p.creatingAccounts === 0
      )
        return false;
      if (filter === "active" && !p.isOnline) return false;
      if (tag && !p.tags.includes(tag)) return false;
      if (
        q &&
        !p.displayName.toLowerCase().includes(q) &&
        !(p.email ?? "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [overview, query, filter, tag]);

  const selected = selectedId
    ? (overview.find((p) => p.id === selectedId) ?? null)
    : null;

  const unreadTotal = overview.reduce((n, p) => n + p.unreadCount, 0);
  const activeCount = overview.filter((p) => p.isOnline).length;
  // Mobile shows: list (no selection) → thread (selection) → details (if requested)
  const mobileView = !selectedId ? "list" : mobilePanel === "details" ? "details" : "thread";

  return (
    <div className="flex h-full min-h-0">
      {/* Player list — full width on mobile, flexible on desktop: it
          grows and shrinks with the window (and the zoom level) instead
          of sitting at a fixed 264px. */}
      <div
        className={cn(
          "flex shrink-0 flex-col border-r border-line bg-bg-2",
          "w-full md:w-[clamp(220px,20vw,320px)]",
          // Hide on mobile when thread/details is shown
          selectedId && mobileView !== "list" ? "hidden md:flex" : "flex",
        )}
      >
        <div className="shrink-0 border-b border-surface-border p-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search customers…"
              aria-label="Search customers"
              className="admin-focus w-full rounded-md border border-surface-border bg-surface-input py-2 pl-8 pr-2 text-[13px] text-text-primary placeholder:text-text-muted"
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Message filters">
            {(
              [
                ["all", "All"],
                ["unread", unreadTotal > 0 ? `Unread (${unreadTotal})` : "Unread"],
                ["action", "Action-needed"],
                ["active", activeCount > 0 ? `Active (${activeCount})` : "Active"],
              ] as Array<[Filter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                aria-pressed={filter === key}
                className={cn(
                  "admin-focus rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                  filter === key
                    ? "bg-gold text-gold-ink"
                    : "bg-surface-card text-text-secondary hover:text-text-primary",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative mt-2">
            <select
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              aria-label="Filter by tag"
              className="admin-focus w-full appearance-none rounded-md border border-surface-border bg-surface-input px-2 py-1.5 pr-7 text-xs text-text-secondary"
            >
              <option value="">All tags</option>
              {tagOptions.map((t) => (
                <option key={t} value={t}>
                  {displayTagLabel(t)}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          </div>
        </div>
        <div className="admin-thin-scroll min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label="Customers">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-text-muted">
              {overview.length === 0
                ? query.trim()
                  ? "No customers match this search."
                  : "No customers yet."
                : "No customers match this filter."}
            </p>
          ) : (
            filtered.map((p) => (
              <PlayerRow
                key={p.id}
                player={p}
                selected={p.id === selectedId}
                onPrefetch={prefetchPlayer}
                onSelect={handleRowSelect}
              />
            ))
          )}
          {hasMore && (
            <div
              ref={sentinelRef}
              className="border-b border-surface-border/50 px-3 py-2"
            >
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="admin-focus w-full rounded-md border border-surface-border bg-surface-card py-2 text-xs font-semibold text-text-primary transition hover:text-gold disabled:opacity-40"
              >
                {loadingMore ? "Loading…" : "Load more customers"}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Thread — full width on mobile, flex on desktop */}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col bg-near-black",
          // Hide on mobile when list is shown and no selection
          !selectedId ? "hidden md:flex" : mobileView === "thread" ? "flex" : "hidden md:flex",
        )}
      >
        {selected ? (
          <>
            {loadingThread ? (
              <div className="flex flex-1 items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                  <p className="text-sm text-text-muted">Loading conversation…</p>
                </div>
              </div>
            ) : (
              <ThreadView
                admin={admin}
                player={selected}
                thread={[
                  ...thread,
                  ...optimisticMsgs.filter((m) => m.playerId === selectedId),
                ]}
                games={games}
                gamesCount={gamesCount}
                methods={methods}
                methodsCount={methodsCount}
                onMutated={refreshSelected}
                accountsLiveNonce={accountsLiveNonce}
                onAppendOptimistic={appendOptimistic}
                onDropOptimistic={dropOptimistic}
                onPrependOlder={(older) => {
                  const existing = new Set(threadRef.current.map((m) => m.id));
                  const fresh = older.filter((m) => !existing.has(m.id));
                  const merged = [...fresh, ...threadRef.current];
                  threadRef.current = merged;
                  setThread(merged);
                  hasOlderRef.current = true;
                }}
                onBack={() => {
                  void selectPlayer(null);
                }}
                onShowDetails={() => setMobilePanel("details")}
                panelCollapsed={panelCollapsed}
                onTogglePanel={togglePanel}
                bubbleColorId={bubbleColorId}
              />
            )}
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-card text-text-muted">
              <ChatIcon className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-medium text-text-primary">Select a customer</p>
              <p className="mt-1 text-xs text-text-muted">
                Pick a conversation from the list to start helping.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Details panel — full width on mobile, 336px on desktop.
          Must stay flex-col at ALL sizes so the inner min-h-0 flex-1 chain
          gives DetailsPanel a bounded height and its own scroll works.
          Small-window responsive fix: below xl (1280px) the panel is a
          fixed overlay drawer instead of a third column — a persisted
          wide panel used to squeeze the thread (and its composer) into
          a narrow strip on small windows. The backdrop closes it. */}
      {selected && detail && !panelCollapsed && mobileView !== "details" && (
        <button
          type="button"
          aria-label="Close details panel"
          onClick={togglePanel}
          className="fixed inset-0 z-40 hidden bg-black/60 md:block xl:hidden"
        />
      )}
      {selected && detail && (
        <div
          ref={panelRef}
          style={{ "--pv-pw": `${panelWidth}px` } as React.CSSProperties}
          className={cn(
            "relative shrink-0 border-l border-surface-border",
            "w-full md:w-[var(--pv-pw,336px)]",
            mobileView === "details"
              ? "flex flex-col"
              : panelCollapsed
                ? "hidden"
                : "hidden md:flex md:flex-col max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-50 max-xl:shadow-2xl",
          )}
        >
          {/* Drag handle — mouse resize (wide desktop only; the panel is
              an overlay below xl, so there is no column edge to drag). */}
          <div
            role="separator"
            aria-label="Resize details panel"
            title="Drag to resize · double-click to reset"
            onMouseDown={onPanelDragStart}
            onDoubleClick={resetPanelWidth}
            className="absolute inset-y-0 left-0 z-20 hidden w-2 -translate-x-1/2 cursor-col-resize rounded-full transition-colors hover:bg-gold/30 active:bg-gold/50 xl:block"
          />
          {/* Mobile back button */}
          <div className="flex shrink-0 items-center gap-2 border-b border-surface-border bg-navy px-2 py-1.5 md:hidden">
            <button
              type="button"
              onClick={() => setMobilePanel(null)}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-gold"
            >
              ← Chat
            </button>
            <span className="flex-1 text-center text-sm font-semibold text-text-primary">
              Customer details
            </span>
          </div>
          <div className="min-h-0 flex-1">
            <DetailsPanel
              key={detail.player.id}
              admin={admin}
              detail={detail}
              games={games}
              accountsLiveNonce={accountsLiveNonce}
              onAccountsChanged={() =>
                setAccountsLiveNonce((n) => n + 1)
              }
              onMutated={refreshSelected}
              onAppendOptimistic={appendOptimistic}
              onDropOptimistic={dropOptimistic}
              onClearOptimistic={clearThreadOptimistic}
              onDetailPatch={patchDetailOptimistic}
              onDeletePlayer={deletePlayerOptimistic}
            />
          </div>
        </div>
      )}
    </div>
  );
}
