/**
 * Push one notification to every device a player subscribed from.
 * Server-only, fail-soft: missing VAPID keys, missing table
 * (pre-0039), or a dead endpoint never break the caller's action.
 * Used for admin chat replies — promotions have their own bulk path.
 */
import { sendPush, vapidFromEnv } from "@/lib/push-send";
import { chatAlertTag } from "@/lib/alert-decision";

type Svc = {
  from: (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
};

export async function pushToPlayer(
  svc: Svc,
  playerId: string,
  payload: { title: string; body: string; url?: string },
): Promise<{ sent: number; failed: number }> {
  const cfg = vapidFromEnv();
  if (!cfg) return { sent: 0, failed: 0 };
  try {
    const { data, error } = await svc
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("player_id", playerId);
    if (error || !data?.length) return { sent: 0, failed: 0 };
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
    return { sent, failed };
  } catch {
    return { sent: 0, failed: 0 };
  }
}
