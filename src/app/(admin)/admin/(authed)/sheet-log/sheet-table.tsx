"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { SheetLogRow } from "../../../_actions";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  SearchIcon,
} from "@/components/icons";
import { StatusChip } from "../ui-bits";
import { cn } from "@/lib/utils";

const PERIOD_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "1", label: "24 hours" },
  { value: "7", label: "7 days" },
  { value: "15", label: "15 days" },
  { value: "30", label: "1 month" },
  { value: "90", label: "3 months" },
  { value: "365", label: "1 year" },
  { value: "all", label: "All time" },
];

function periodLabel(period: string): string {
  return (
    PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? "1 month"
  );
}

function toTsv(rows: SheetLogRow[]): string {
  const header = ["Customer", "Email", "Game", "Username", "Event", "Status", "Created"];
  const lines = rows.map((r) =>
    [r.playerName, r.playerEmail ?? "", r.gameName, r.username, r.event, r.status, r.createdAt]
      .map((cell) => cell.replace(/\t|\n|\r/g, " "))
      .join("\t"),
  );
  return [header.join("\t"), ...lines].join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Open a clean printable sheet in a new tab and start the print
 * dialog — Chrome's "Save as PDF" destination saves it as a PDF.
 * No PDF library, no server round-trip.
 */
function saveAsPdf(rows: SheetLogRow[], period: string) {
  const win = window.open("", "_blank");
  if (!win) return;
  const generated = new Date().toLocaleString();
  const bodyRows = rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.playerName)}${r.playerEmail ? `<div class="sub">${escapeHtml(r.playerEmail)}</div>` : ""}</td>
        <td>${escapeHtml(r.gameName)}</td>
        <td class="mono">${escapeHtml(r.username)}</td>
        <td>${escapeHtml(r.event)}</td>
        <td>${escapeHtml(r.status)}</td>
        <td>${escapeHtml(new Date(r.createdAt).toLocaleString())}</td>
      </tr>`,
    )
    .join("");
  win.document.write(`<!doctype html>
<html><head><meta charset="utf-8">
<title>PlayVault Sheet Log — ${escapeHtml(periodLabel(period))}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 24px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .meta { font-size: 12px; color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { text-align: left; text-transform: uppercase; font-size: 10px;
       letter-spacing: .05em; color: #555; border-bottom: 2px solid #111;
       padding: 6px 8px; }
  td { border-bottom: 1px solid #ddd; padding: 6px 8px; vertical-align: top; }
  .sub { font-size: 10px; color: #666; }
  .mono { font-family: Consolas, monospace; }
  @media print { body { margin: 0; } }
</style></head><body>
<h1>PlayVault — Sheet Log</h1>
<div class="meta">${rows.length} accounts · ${escapeHtml(periodLabel(period))} · generated ${escapeHtml(generated)}</div>
<table><thead><tr>
<th>Customer</th><th>Game</th><th>Username</th><th>Event</th><th>Status</th><th>Created</th>
</tr></thead><tbody>${bodyRows}</tbody></table>
<script>window.onload = function () { window.print(); };</script>
</body></html>`);
  win.document.close();
}

/** Sheet Log: period-filtered table of game accounts + TSV copy + PDF. */
export default function SheetTable({
  rows,
  period,
  initialQuery,
  canExport,
}: {
  rows: SheetLogRow[];
  period: string;
  initialQuery: string;
  canExport: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(initialQuery);
  const [copied, setCopied] = useState(false);
  const [localPeriod, setLocalPeriod] = useState(period);
  const [seenPeriod, setSeenPeriod] = useState(period);
  if (seenPeriod !== period) {
    setSeenPeriod(period);
    setLocalPeriod(period);
  }

  // Server-side search across ALL time: a player-name search shows
  // every account they created and every account deleted, whatever
  // period chip is selected.
  const firstQuery = useRef(true);
  useEffect(() => {
    if (firstQuery.current) {
      firstQuery.current = false;
      return;
    }
    const timer = setTimeout(() => {
      const q = query.trim();
      startTransition(() =>
        router.push(
          `/admin/sheet-log?period=${period}${q ? `&q=${encodeURIComponent(q)}` : ""}`,
        ),
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [query, period, router]);

  // Status filter with live counts inside the selected period
  // (user, 2026-12-23): All / Active / Creating / Deleted, each chip
  // showing how many, selecting one shows only those rows.
  const [statusFilter, setStatusFilter] = useState<
    "all" | "active" | "creating" | "deleted"
  >("all");
  const activeCount = rows.filter((r) => r.status === "active").length;
  const creatingCount = rows.filter((r) => r.status === "creating").length;
  const deletedCount = rows.filter((r) => r.event === "deleted").length;
  const createdCount = rows.filter((r) => r.event === "created").length;
  const filtered =
    statusFilter === "all"
      ? rows
      : statusFilter === "deleted"
        ? rows.filter((r) => r.event === "deleted")
        : rows.filter((r) => r.status === statusFilter);
  const searching = initialQuery.trim().length > 0;

  // Show more (user, 2027-01-02): first 10 rows, each tap opens 10
  // more. Resets to 10 whenever period, search or status filter
  // changes. Copy/PDF export still covers every filtered row.
  const viewKey = `${period}|${initialQuery}|${statusFilter}`;
  const [visibleState, setVisibleState] = useState({ key: viewKey, count: 10 });
  const visibleCount = visibleState.key === viewKey ? visibleState.count : 10;
  const visible = filtered.slice(0, visibleCount);
  const remaining = filtered.length - visible.length;

  async function copyTsv() {
    try {
      await navigator.clipboard.writeText(toTsv(filtered));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="admin-thin-scroll h-full overflow-y-auto p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-text-primary">Sheet Log</h1>
          <p className="text-xs text-text-muted">
            {searching
              ? `${createdCount} created · ${deletedCount} deleted · all time`
              : `${filtered.length} accounts · ${periodLabel(localPeriod)}`}{" "}
            · read-only{pending ? " · loading…" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport && (
            <>
          <button
            type="button"
            onClick={() => saveAsPdf(filtered, period)}
            className="admin-focus flex items-center gap-1.5 rounded-md border border-surface-border bg-surface-card px-3 py-2 text-[13px] font-semibold text-text-primary transition hover:text-gold"
          >
            <DownloadIcon className="h-4 w-4" />
            Save as PDF
          </button>
          <button
            type="button"
            onClick={copyTsv}
            className="admin-focus flex items-center gap-1.5 rounded-md bg-gold px-3 py-2 text-[13px] font-semibold text-gold-ink hover:opacity-90"
          >
            {copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
            {copied ? "Copied!" : "Copy as TSV"}
          </button>
            </>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Time period"
        >
          {PERIOD_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={localPeriod === o.value}
              onClick={() => {
                setLocalPeriod(o.value);
                startTransition(() =>
                  router.push(
                    `/admin/sheet-log?period=${o.value}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`,
                  ),
                );
              }}
              className={cn(
                "admin-focus rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                localPeriod === o.value
                  ? "bg-gold text-gold-ink"
                  : "bg-surface-card text-text-secondary hover:text-text-primary",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="relative w-full max-w-sm sm:w-auto sm:flex-1">
          <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search customer, game, username…"
            aria-label="Search sheet log"
            className="admin-focus w-full rounded-md border border-surface-border bg-surface-input py-2 pl-8 pr-2 text-[13px] text-text-primary placeholder:text-text-muted"
          />
        </div>
      </div>

      <div
        className="mb-3 flex flex-wrap gap-1.5"
        role="group"
        aria-label="Status filter"
      >
        {(
          [
            ["all", `All (${rows.length})`],
            ["active", `Active (${activeCount})`],
            ["creating", `Creating (${creatingCount})`],
            ["deleted", `Deleted (${deletedCount})`],
          ] as Array<["all" | "active" | "creating" | "deleted", string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={statusFilter === key}
            onClick={() => setStatusFilter(key)}
            className={cn(
              "admin-focus rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
              statusFilter === key
                ? "bg-gold text-gold-ink"
                : "bg-surface-card text-text-secondary hover:text-text-primary",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="admin-thin-scroll max-h-[calc(100vh-280px)] overflow-auto rounded-lg border border-surface-border">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead className="sticky top-0 z-10">
            <tr className="border-b border-surface-border bg-surface-card text-[11px] uppercase tracking-wide text-text-muted [&>th]:bg-surface-card">
              <th className="px-3 py-2 font-medium">Customer</th>
              <th className="px-3 py-2 font-medium">Game</th>
              <th className="px-3 py-2 font-medium">Username</th>
              <th className="px-3 py-2 font-medium">Event</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Created</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.accountId} className="border-b border-surface-border/50 last:border-0 hover:bg-surface-card/40">
                <td className="px-3 py-2">
                  <p className="font-medium text-text-primary">{r.playerName}</p>
                  {r.playerEmail && (
                    <p className="text-[11px] text-text-muted">{r.playerEmail}</p>
                  )}
                </td>
                <td className="px-3 py-2 text-text-secondary">{r.gameName}</td>
                <td className="px-3 py-2 font-mono text-text-primary">{r.username}</td>
                <td className="px-3 py-2">
                  <span
                    className={cn(
                      "inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium",
                      r.event === "deleted"
                        ? "bg-red-500/15 text-red-400"
                        : "bg-emerald-500/15 text-emerald-400",
                    )}
                  >
                    {r.event === "deleted" ? "Deleted" : "Created"}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {r.status === "creating" || r.status === "active" ? (
                    <StatusChip status={r.status} />
                  ) : (
                    <span className="text-[11px] text-text-muted">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-[11px] text-text-muted">
                  {new Date(r.createdAt).toLocaleString()}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-xs text-text-muted">
                  {statusFilter !== "all"
                    ? `No ${statusFilter} accounts in this view.`
                    : searching
                      ? "No accounts match this search."
                      : `No accounts in the last ${periodLabel(period)}.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <div className="mt-3 flex flex-col items-center gap-1.5">
          <p className="text-[11px] text-text-muted">
            Showing {visible.length} of {filtered.length}
          </p>
          {remaining > 0 && (
            <button
              type="button"
              onClick={() =>
                setVisibleState({ key: viewKey, count: visibleCount + 10 })
              }
              className="admin-focus rounded-md border border-surface-border bg-surface-card px-4 py-2 text-[13px] font-semibold text-text-primary transition hover:text-gold"
            >
              Show more ({remaining} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
