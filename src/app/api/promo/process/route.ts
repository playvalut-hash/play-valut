import { NextResponse } from "next/server";

import { createServiceClient } from "@/lib/supabase/service";
import {
  cleanupOldPromotions,
  processPromotionQueueCore,
} from "@/lib/promotions-server";
import { cleanupChatRetention } from "@/lib/chat-retention-server";

/**
 * Paced promotion queue processor for cron/automation. Sends at most
 * one batch (50 players) per 5 minutes — the gate lives in
 * processPromotionQueueCore, so calling this every minute is safe.
 *
 * Auth (fail closed): header `x-cron-secret` (or Authorization:
 * Bearer …) matching env CRON_SECRET, or `x-backup-secret` matching
 * BACKUP_SECRET. The admin Promotions page also processes the queue
 * automatically while it is open.
 */
function secretOk(request: Request): boolean {
  const cron = process.env.CRON_SECRET;
  const backup = process.env.BACKUP_SECRET;
  const given =
    request.headers.get("x-cron-secret") ??
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    null;
  if (cron && given && given === cron) return true;
  const givenBackup = request.headers.get("x-backup-secret");
  if (backup && givenBackup && givenBackup === backup) return true;
  return false;
}

async function handle(request: Request) {
  if (!secretOk(request)) {
    return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  }
  const svc = createServiceClient();
  const result = await processPromotionQueueCore(svc);
  // 3-day history retention, unattended (queued promotions are kept).
  const cleaned = await cleanupOldPromotions(svc);
  // Chat retention (2027-01-02): promo inbox messages older than
  // 10 days and conversation text older than 3 months, rolling in
  // safe batches. Cards/screenshots/deposits are never touched.
  const retention = await cleanupChatRetention(svc);
  return NextResponse.json({ ...result, cleaned, retention });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
