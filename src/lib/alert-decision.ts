/**
 * When should a new-message alert (sound + desktop notification) fire?
 *
 * Rule (user, 2026-12-26, tightened late that night after Chrome
 * flagged "Possible spam"): NO notification while the person is
 * inside the app in the foreground — for the player that means ANY
 * /app screen, not just the chat, because every admin reply during
 * an active conversation was buzzing their phone. Notify only when
 * they are NOT in the app: tab hidden/closed/minimized/other site.
 * Admin side keeps the narrower rule: silent only in that exact
 * chat foreground (agents work many chats). Bursts collapse to one
 * notification (stable tag, renotify off) and repeat pushes inside
 * the throttle window are skipped entirely.
 */
export interface AlertViewState {
  /** document.hidden — other tab, minimized, or occluded window. */
  hidden: boolean;
  /** document.hasFocus() — this window is the active one. */
  focused: boolean;
  /** The exact chat the message belongs to is open on screen. */
  viewingThatChat: boolean;
}

export function shouldAlert(state: AlertViewState): boolean {
  if (!state.hidden && state.focused && state.viewingThatChat) return false;
  return true;
}

/** Poll fallback (admin, 2026-12-28): realtime is the instant path,
 *  but if its channel silently died the admin heard nothing at all.
 *  The 5s unread-count poll now catches a missed message: count went
 *  UP and the newest unread message was not already alerted by
 *  realtime (dedupe by id, so no double sound). */
export function shouldPollAlert(input: {
  previousCount: number | null;
  nextCount: number;
  latestUnreadId: string | null;
  alreadyAlerted: boolean;
}): boolean {
  if (input.previousCount === null) return false;
  if (input.nextCount <= input.previousCount) return false;
  if (!input.latestUnreadId || input.alreadyAlerted) return false;
  return true;
}

/** Chat tag shared by local notification + web push so they replace
 *  each other instead of stacking duplicates. */
/** chat_messages.body is jsonb ({text}); realtime payloads carry the
 *  object, not a string — extract preview text for notifications. */
export function messagePreviewText(rec: Record<string, unknown>): string | null {
  if (rec.kind !== "text") return null;
  const body = rec.body as { text?: unknown } | string | null;
  const text = typeof body === "string" ? body : body?.text;
  return typeof text === "string" && text ? text.slice(0, 140) : null;
}

export function chatAlertTag(playerId: string): string {
  return `pv-chat-${playerId}`;
}

/** Player heartbeat stamps every 25s while /app is VISIBLE (hidden
 *  tabs mark offline immediately). Fresh stamp + is_online = the
 *  player is inside the app right now: suppress push entirely. */
export const IN_APP_WINDOW_MS = 45_000;

export function playerInApp(
  isOnline: boolean | null | undefined,
  lastSeenAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!isOnline || !lastSeenAt) return false;
  const seen = new Date(lastSeenAt).getTime();
  if (Number.isNaN(seen)) return false;
  return now - seen < IN_APP_WINDOW_MS;
}

/** One push per conversation burst: if another unread admin message
 *  already landed inside this window, the player was already
 *  notified (or is mid-conversation) — do not buzz again. Once they
 *  read the thread, the next message notifies immediately. */
export const PUSH_THROTTLE_MS = 10 * 60_000;

export function pushThrottled(
  previousUnreadAdminAt: string | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!previousUnreadAdminAt) return false;
  const at = new Date(previousUnreadAdminAt).getTime();
  if (Number.isNaN(at)) return false;
  return now - at < PUSH_THROTTLE_MS;
}
