import { compareInboxPlayers, isPromoInboxMessage } from "./inbox-order";

/**
 * Admin realtime fast path (2026-12-26 late bug).
 *
 * Player messages were invisible in the open admin thread for minutes.
 * Two causes compounded:
 * 1. The thread only updated via a full server refetch
 *    (getThread + getPlayerDetail in Promise.all), and the 5s poll
 *    bumped a sequence guard every run — if one round trip took
 *    longer than the poll interval, EVERY result was dropped as
 *    "superseded" and the thread never updated at all.
 * 2. Realtime payloads themselves were thrown away; they only
 *    scheduled that same slow refetch.
 *
 * Fix: apply the realtime row directly (text/system rows need no
 * server resolution), patch the inbox row in place, and let the
 * refetch reconcile in the background. Refreshes are single-flight
 * with one queued trailing run, so a slow server can delay an
 * update but can never starve it forever.
 */

export interface RealtimeChatRow {
  id?: unknown;
  player_id?: unknown;
  sender?: unknown;
  kind?: unknown;
  body?: unknown;
  created_at?: unknown;
  is_read_by_player?: unknown;
  is_read_by_admin?: unknown;
}

export interface AdminThreadMessageLike {
  id: string;
  playerId: string;
  sender: "player" | "admin" | "system";
  kind: string;
  createdAt: string;
  text: string | null;
  account: null;
  listTitle: null;
  picked: null;
  pickedName: null;
  paymentCard: null;
  screenshotUrl: null;
  screenshotCaption: null;
  readByPlayer: boolean;
  readByAdmin: boolean;
  activateUrl: null;
}

function bodyOf(row: RealtimeChatRow): Record<string, unknown> {
  return row.body && typeof row.body === "object"
    ? (row.body as Record<string, unknown>)
    : {};
}

/** Player-only rows must never reach the admin thread (mirrors the
 *  server filter in getThread: player_note kind + legacy wordings). */
export function isPlayerOnlyRealtimeRow(row: RealtimeChatRow): boolean {
  if (row.kind === "player_note") return true;
  if (row.kind !== "text" || row.sender !== "system") return false;
  const text = bodyOf(row).text;
  if (typeof text !== "string") return false;
  if (text === "Your this account is already created — please check here.")
    return true;
  return (
    text.startsWith("You already have a ") &&
    text.includes("right here in our chat")
  );
}

/**
 * Convert a realtime chat_messages row to an admin thread view, or
 * null when the row needs server resolution (account/shot/list/card
 * kinds) or must stay hidden from admin. Text and system rows render
 * from the payload alone, so they appear the instant realtime fires.
 */
export function realtimeRowToAdminMessage(
  row: RealtimeChatRow,
): AdminThreadMessageLike | null {
  if (typeof row.id !== "string" || typeof row.player_id !== "string")
    return null;
  if (row.kind !== "text" && row.kind !== "system") return null;
  if (
    row.sender !== "player" &&
    row.sender !== "admin" &&
    row.sender !== "system"
  )
    return null;
  if (isPlayerOnlyRealtimeRow(row)) return null;
  const text = bodyOf(row).text;
  return {
    id: row.id,
    playerId: row.player_id,
    sender: row.sender,
    kind: row.kind,
    createdAt:
      typeof row.created_at === "string"
        ? row.created_at
        : new Date().toISOString(),
    text: typeof text === "string" ? text : null,
    account: null,
    listTitle: null,
    picked: null,
    pickedName: null,
    paymentCard: null,
    screenshotUrl: null,
    screenshotCaption: null,
    readByPlayer: row.is_read_by_player === true,
    readByAdmin: row.is_read_by_admin === true,
    activateUrl: null,
  };
}

/** Insert a realtime message into an ascending thread, deduped by id.
 *  Returns the SAME array when the message is already present. */
export function appendRealtimeMessage<T extends { id: string; createdAt: string }>(
  thread: T[],
  message: T,
): T[] {
  if (thread.some((m) => m.id === message.id)) return thread;
  const next = [...thread, message];
  next.sort((a, b) =>
    a.createdAt === b.createdAt
      ? a.id < b.id
        ? -1
        : 1
      : a.createdAt < b.createdAt
        ? -1
        : 1,
  );
  return next;
}

export function realtimePreview(row: RealtimeChatRow): string {
  const body = bodyOf(row);
  const text = typeof body.text === "string" ? body.text : "";
  switch (row.kind) {
    case "text":
    case "system":
      return text.slice(0, 90) || "—";
    case "account":
      return `Game account · ${text || "credentials"}`.slice(0, 90);
    case "games_list":
      return typeof body.title === "string"
        ? body.title.slice(0, 90)
        : "Game list";
    case "pay_list":
      return typeof body.title === "string"
        ? body.title.slice(0, 90)
        : "Payment methods";
    case "payment_card":
      return "Payment details";
    case "activate":
      return "Activation card";
    case "shot":
      return typeof body.caption === "string" && body.caption
        ? body.caption.slice(0, 90)
        : "Screenshot";
    default:
      return "—";
  }
}

export interface OverviewRowLike {
  id: string;
  createdAt: string;
  lastMessageAt: string | null;
  lastPreview: string | null;
  unreadCount: number;
}

/**
 * Patch one inbox row from a realtime INSERT: preview + time update,
 * unread +1 for player messages in a chat that is not open, and the
 * list re-sorts so the active conversation rises to the top at once.
 * Player-only rows never touch the admin inbox. Unknown players are
 * left to the overview refetch (it owns row creation).
 */
export function patchOverviewForRealtime<T extends OverviewRowLike>(
  overview: T[],
  row: RealtimeChatRow,
  selectedId: string | null,
): T[] {
  if (typeof row.player_id !== "string") return overview;
  if (isPlayerOnlyRealtimeRow(row)) return overview;
  // Promotion blast: the message lands in the chat thread, but the
  // inbox row must not move, change preview, or gain unread — real
  // conversations keep the top (user decision 2027-01-02).
  if (isPromoInboxMessage(row.kind, row.body)) return overview;
  const idx = overview.findIndex((p) => p.id === row.player_id);
  if (idx === -1) return overview;
  const createdAt =
    typeof row.created_at === "string" ? row.created_at : null;
  const next = overview.slice();
  const prev = next[idx];
  next[idx] = {
    ...prev,
    lastMessageAt:
      createdAt && (!prev.lastMessageAt || createdAt >= prev.lastMessageAt)
        ? createdAt
        : prev.lastMessageAt,
    lastPreview: realtimePreview(row),
    unreadCount:
      row.sender === "player" && row.player_id !== selectedId
        ? prev.unreadCount + 1
        : prev.unreadCount,
  };
  next.sort(compareInboxPlayers);
  return next;
}

/**
 * Single-flight runner with one queued trailing run. Calls made
 * while a run is in flight do not start parallel work and are not
 * dropped: exactly one more run happens after, so the final state
 * always reflects the latest request. This replaces sequence-guard
 * dropping, which starved updates whenever the server was slower
 * than the poll interval.
 */
export function createSingleFlight(run: () => Promise<void>): () => Promise<void> {
  let inFlight: Promise<void> | null = null;
  let queued = false;
  const start = (): Promise<void> => {
    inFlight = (async () => {
      try {
        await run();
      } finally {
        inFlight = null;
        if (queued) {
          queued = false;
          void start();
        }
      }
    })();
    return inFlight;
  };
  return () => {
    if (inFlight) {
      queued = true;
      return inFlight;
    }
    return start();
  };
}
