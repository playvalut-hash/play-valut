/**
 * Push one notification to every device a player subscribed from.
 * Server-only, fail-soft: missing VAPID keys, missing table
 * (pre-0039), or a dead endpoint never break the caller's action.
 * Used for admin chat replies — promotions have their own bulk path.
 *
 * Anti-spam rules (user, 2026-12-26 — Chrome flagged the old
 * per-reply buzzing as "Possible spam"):
 *  1. Player inside the app in the foreground (visible heartbeat
 *     fresh) → NO push at all. They are already looking at it.
 *  2. One push per conversation burst: another unread admin message
 *     inside the throttle window → skip. Reading the thread resets
 *     it, so the next message after they have been away notifies.
 *  3. Stable per-player tag + renotify off in the service worker:
 *     repeats replace the one notification silently, never stack.
 */
import { sendPush, vapidFromEnv } from "@/lib/push-send";
import {
  chatAlertTag,
  playerInApp,
  pushThrottled,
} from "@/lib/alert-decision";

type Svc = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export interface PushToPlayerResult {
  sent: number;
  failed: number;
  /** Why nothing was sent, when suppressed by the anti-spam rules. */
  skipped: "in_app" | "throttled" | null;
}

export async function pushToPlayer(
  svc: Svc,
  playerId: string,
  payload: { title: string; body: string; url?: string },
): Promise<PushToPlayerResult> {
  const cfg = vapidFromEnv();
  if (!cfg) return { sent: 0, failed: 0, skipped: null };
  try {
    // Rule 1: inside the app right now → silent. Presence columns
    // are old (0013); any read failure fails OPEN to the old
    // behaviour rather than swallowing a needed notification.
    try {
      const { data: player } = await svc
        .from("players")
        .select("is_online, last_seen_at")
        .eq("id", playerId)
        .maybeSingle();
      if (player && playerInApp(player.is_online, player.last_seen_at)) {
        return { sent: 0, failed: 0, skipped: "in_app" };
      }
    } catch {
      /* presence unknown — continue */
    }

    // Rule 2: burst throttle. The message that triggered this push
    // is already inserted, so the newest unread admin row is that
    // message; the one before it is the previous burst member.
    try {
      const { data: unread } = await svc
        .from("chat_messages")
        .select("created_at")
        .eq("player_id", playerId)
        .eq("sender", "admin")
        .eq("is_read_by_player", false)
        .order("created_at", { ascending: false })
        .limit(2);
      const previous = (unread ?? [])[1] as
        | { created_at: string }
        | undefined;
      if (previous && pushThrottled(previous.created_at)) {
        return { sent: 0, failed: 0, skipped: "throttled" };
      }
    } catch {
      /* throttle unknown — continue */
    }

    const { data, error } = await svc
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("player_id", playerId);
    if (error || !data?.length) return { sent: 0, failed: 0, skipped: null };
    let sent = 0;
    let failed = 0;
    const gone: string[] = [];
    await Promise.all(
      (data as Array<{ endpoint: string; p256dh: string; auth: string }>).map(
        async (sub) => {
          const result = await sendPush(
            sub,
            {
              title: payload.title,
              body: payload.body.slice(0, 180),
              url: payload.url ?? "/app/chat",
              tag: chatAlertTag(playerId),
              playerId,
            },
            cfg,
          );
          if (result.ok) sent++;
          else {
            failed++;
            if (result.gone) gone.push(sub.endpoint);
          }
        },
      ),
    );
    if (gone.length > 0) {
      await svc.from("push_subscriptions").delete().in("endpoint", gone);
    }
    return { sent, failed, skipped: null };
  } catch {
    return { sent: 0, failed: 0, skipped: null };
  }
}
