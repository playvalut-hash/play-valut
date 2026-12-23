import { redirect } from "next/navigation";

import { getAdminSession, getSheetLog } from "../../../_actions";
import SheetTable from "./sheet-table";

const PERIODS: Record<string, number | null> = {
  "1": 1,
  "7": 7,
  "15": 15,
  "30": 30,
  "90": 90,
  "365": 365,
  all: null,
};

/** Sheet Log page — read-only table of game accounts, period-filtered. */
export default async function SheetLogPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; q?: string }>;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");
  if (session.role !== "super_admin" && !session.permissions.sheet_log) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="text-center">
          <p className="text-base font-semibold text-text-primary">Not authorized</p>
          <p className="mt-1 text-xs text-text-muted">
            The Sheet Log is available only with the super admin&apos;s
            permission.
          </p>
        </div>
      </div>
    );
  }
  const { period: raw, q } = await searchParams;
  // Default: last 1 month, so the log opens short at any scale.
  const period = raw && raw in PERIODS ? raw : "30";
  const rows = await getSheetLog(PERIODS[period], q);
  return (
    <SheetTable
      rows={rows}
      period={period}
      initialQuery={q ?? ""}
      canExport={
        session.role === "super_admin" || session.permissions.sheet_log_export
      }
    />
  );
}
