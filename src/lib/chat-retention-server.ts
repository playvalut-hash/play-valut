/**
 * Chat retention sweep — server/DB side (2027-01-02).
 *
 * Rolling, batched, fail-soft: deletes promotion inbox messages
 * older than 10 days and real conversation text older than 90 days
 * (see chat-retention.ts for the rule). Only kind="text" rows are
 * ever selected, and every candidate row is re-checked in code
 * before its id goes into the delete — account cards, payment
 * cards, screenshots, lists and notes cannot be deleted here even
 * if a query filter misbehaves. Deleting the row removes it from
 * the player chat, the admin chat and the database in one go;
 * inbox previews and unread counts recompute from the rows that
 * remain, and promos/conversation from the last 10 days / 3 months
 * stay, so an active inbox never looks empty.
 *
 * Runs from: the daily Vercel cron (/api/promo/process), admin
 * opening Promotions, and admin/player activity heartbeats
 * (throttled in promotions-server). No SQL migration needed.
 */

import type { createServiceClient } from "@/lib/supabase/service";
import {
  conversationTextCutoffIso,
  promoMessageCutoffIso,
  retentionAction,
  type RetentionAction,
} from "@/lib/chat-retention";

type Svc = ReturnType<typeof createServiceClient>;

/** Rows per delete batch; bounded so one run never hammers the DB. */
export const RETENTION_BATCH_SIZE = 500;
/** Batches per category per run — backlog drains over a few runs. */
export const RETENTION_MAX_BATCHES = 4;

export interface ChatRetentionResult {
  promoDeleted: number;
  textDeleted: number;
  /** True when a full batch remained — the next run continues. */
  capped: boolean;
}

interface CandidateRow {
  id: string;
  sender: string;
  kind: string;
  body: unknown;
  created_at: string;
}

async function sweepCategory(
  svc: Svc,
  action: Exclude<RetentionAction, "keep">,
  buildQuery: () => PromiseLike<{ data: unknown; error: unknown }>,
  now: number,
): Promise<{ deleted: number; capped: boolean }> {
  let deleted = 0;
  let capped = false;
  for (let batch = 0; batch < RETENTION_MAX_BATCHES; batch++) {
    const { data, error } = await buildQuery();
    if (error || !Array.isArray(data) || data.length === 0) break;
    const rows = data as CandidateRow[];
    // Re-check every row in code: only ids the rule itself marks
    // for this category are deleted, whatever the query returned.
    const ids = rows
      .filter(
        (r) =>
          retentionAction(
            {
              kind: r.kind,
              sender: r.sender,
              body: r.body,
              createdAt: r.created_at,
            },
            now,
          ) === action,
      )
      .map((r) => r.id);
    if (ids.length === 0) break;
    const { data: removed, error: delErr } = await svc
      .from("chat_messages")
      .delete()
      .in("id", ids)
      .select("id");
    if (delErr) break;
    deleted += Array.isArray(removed) ? removed.length : 0;
    if (rows.length < RETENTION_BATCH_SIZE) break;
    if (batch === RETENTION_MAX_BATCHES - 1) capped = true;
  }
  return { deleted, capped };
}

export async function cleanupChatRetention(
  svc: Svc,
  now: number = Date.now(),
): Promise<ChatRetentionResult> {
  const result: ChatRetentionResult = {
    promoDeleted: 0,
    textDeleted: 0,
    capped: false,
  };
  try {
    const promo = await sweepCategory(
      svc,
      "delete-promo",
      () =>
        svc
          .from("chat_messages")
          .select("id, sender, kind, body, created_at")
          .eq("sender", "admin")
          .eq("kind", "text")
          .lt("created_at", promoMessageCutoffIso(now))
          .not("body->>promo_id", "is", null)
          .order("created_at", { ascending: true })
          .limit(RETENTION_BATCH_SIZE) as never,
      now,
    );
    result.promoDeleted = promo.deleted;
    result.capped = promo.capped;

    const text = await sweepCategory(
      svc,
      "delete-text",
      () =>
        svc
          .from("chat_messages")
          .select("id, sender, kind, body, created_at")
          .eq("kind", "text")
          .lt("created_at", conversationTextCutoffIso(now))
          .order("created_at", { ascending: true })
          .limit(RETENTION_BATCH_SIZE) as never,
      now,
    );
    result.textDeleted = text.deleted;
    result.capped = result.capped || text.capped;
  } catch {
    /* fail-soft: the next cron/activity run retries */
  }
  return result;
}
