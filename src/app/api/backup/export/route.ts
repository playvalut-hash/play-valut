import { NextResponse } from "next/server";

import { getAdminSession } from "@/app/(admin)/_actions";
import { backupSecretOk, buildBackupBundle } from "@/lib/backup";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Database backup export (2026-12-26). Two doors, both fail closed:
 *  1. Automation: header `x-backup-secret` matching env BACKUP_SECRET
 *     (if the env var is not set, this door never opens).
 *  2. Super-admin session (the Storage page "Download backup now").
 * Returns the JSON bundle as a file download.
 */
export async function GET(request: Request) {
  const secretOk = backupSecretOk(
    request.headers.get("x-backup-secret"),
    process.env.BACKUP_SECRET,
  );
  if (!secretOk) {
    const session = await getAdminSession().catch(() => null);
    if (!session || session.role !== "super_admin") {
      return NextResponse.json({ error: "Not authorized" }, { status: 401 });
    }
  }

  try {
    const bundle = await buildBackupBundle(
      createServiceClient() as never,
    );
    const stamp = bundle.exported_at.slice(0, 10);
    return new NextResponse(JSON.stringify(bundle), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="playvault-backup-${stamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Backup failed" },
      { status: 500 },
    );
  }
}
