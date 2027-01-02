/**
 * Admin inbox ordering (2026-12-26 bug): a newly registered player
 * with no messages yet only showed under the Active filter, buried at
 * the bottom of All — the sort treated "no message" as oldest.
 *
 * Rule: sort by latest activity, where account creation counts as
 * activity. A player who just registered (no messages) therefore
 * surfaces at the top of All with "No messages yet", above players
 * whose last message is older than the signup. A player who messaged
 * recently still outranks an older no-message signup.
 *
 * Promotion inbox messages (admin-sent, body.promo_id set) also do
 * NOT count as activity (user decision 2027-01-02): a promo blast to
 * 1,500 customers must not reshuffle the whole inbox or bury a real
 * conversation. The promo still lands in the customer's chat; only
 * the inbox row's preview/time/order keep following the last REAL
 * conversation (or signup). Callers therefore feed lastMessageAt
 * from the latest non-promo message — see getLatestMessages in the
 * admin actions and patchOverviewForRealtime.
 *
 * Presence (last_seen_at) deliberately does NOT count: the heartbeat
 * stamps every 25s, so browsing players would churn the list on every
 * poll. WhatsApp/Meta order by conversation activity, not by who has
 * the app open — signup is the one no-message event that must surface.
 */

import { isPromoMessageBody } from "./chat-retention";

/** True for a promotion inbox message — never inbox activity. */
export function isPromoInboxMessage(kind: unknown, body: unknown): boolean {
  return kind === "text" && isPromoMessageBody(body);
}

export interface InboxOrderable {
  id: string;
  createdAt: string;
  lastMessageAt: string | null;
}

/** Latest activity timestamp: last message, or signup when newer/none. */
export function inboxActivityAt(player: InboxOrderable): string {
  if (!player.lastMessageAt) return player.createdAt;
  return player.lastMessageAt > player.createdAt
    ? player.lastMessageAt
    : player.createdAt;
}

/** Newest activity first; ties break to the newer signup, then id. */
export function compareInboxPlayers(
  a: InboxOrderable,
  b: InboxOrderable,
): number {
  const byActivity = inboxActivityAt(b).localeCompare(inboxActivityAt(a));
  if (byActivity !== 0) return byActivity;
  const byCreated = b.createdAt.localeCompare(a.createdAt);
  if (byCreated !== 0) return byCreated;
  return a.id.localeCompare(b.id);
}
