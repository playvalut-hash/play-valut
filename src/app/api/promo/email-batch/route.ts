import { NextResponse } from "next/server";

import { createServiceClient } from "@/lib/supabase/service";
import { processEmailBatch } from "@/lib/promotions-server";

/**
 * Throttled promotion-email queue processor for cron/automation.
 * Sends ONE batch (50) per call — schedule it every few minutes and
 * the queue drains at a provider-friendly rate.
 *
 * Auth (fail closed): header `x-cron-secret` (or Authorization:
 * Bearer …) matching env CRON_SECRET, or `x-backup-secret` matching
 * BACKUP_SECRET. If neither env var is set, the route never opens.
 * The admin Promotions page can also drain the queue manually.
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
  const result = await processEmailBatch(createServiceClient(), 50);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
