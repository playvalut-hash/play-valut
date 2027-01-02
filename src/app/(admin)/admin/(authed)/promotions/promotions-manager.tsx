"use client";

/**
 * Promotions manager — simple model (2027-01-02).
 * One message to ALL players (guest or registered, blocked excluded).
 * Only two channels: Notification and/or Inbox message. Notification
 * also sets the offer inside the app; push itself can only reach
 * players who allowed notifications (browser rule, stated plainly).
 * Sending is paced (50 players every 5 minutes = 600/hour) so it
 * never looks like spam; this page auto-processes the queue while
 * open, and /api/promo/process lets a cron do it unattended.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import ToggleSwitch from "../toggle-switch";

import type { AdminInfo } from "../../../_actions";
import {
  getPromotionsOverview,
  previewPromotionAudience,
  processPromotionQueue,
  sendPromotion,
  setPromotionQueueState,
  type PromotionsOverview,
} from "../../../_promo-actions";
import type { PromoQueueState } from "@/lib/promotions";
import {
  estimatePromoMinutes,
  personalize,
  PROMO_BATCH_SIZE,
  PROMO_MAX_PER_DAY,
  PROMO_PER_HOUR,
} from "@/lib/promotions";
import { cn } from "@/lib/utils";

function StatCard({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <p className="mt-1 text-2xl font-extrabold text-white">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-text-muted">{hint}</p>}
    </div>
  );
}

function insertAtCursor(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  value: string,
  setValue: (v: string) => void,
  token: string,
  maxLength: number,
) {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  const next = (value.slice(0, start) + token + value.slice(end)).slice(0, maxLength);
  setValue(next);
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    const pos = Math.min(start + token.length, next.length);
    el.setSelectionRange(pos, pos);
  });
}

function InsertNameChip({ onInsert }: { onInsert: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-semibold text-text-muted">Insert:</span>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onInsert}
        className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 text-[12px] font-bold text-gold hover:bg-gold/20"
      >
        {"{name}"} · customer name
      </button>
    </div>
  );
}

/* Past promotions: compact rows grouped by day. Default view is
 * Today only; "See more" expands to the full 3-day history (older
 * than 3 days is auto-deleted from the database server-side). */
function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(key: string, now: Date): string {
  if (key === dayKey(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key === dayKey(yesterday)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export default function PromotionsManager({
  admin,
  initial,
}: {
  admin: AdminInfo;
  initial: PromotionsOverview;
}) {
  const [overview, setOverview] = useState(initial);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [variations, setVariations] = useState<string[]>([]);
  const [sendLater, setSendLater] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  // Inbox defaults OFF every time (M, 2027-01-02): admin turns it on only when wanted.
  const [channels, setChannels] = useState({ notification: true, inbox: false });
  const [openInfo, setOpenInfo] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const [preview, setPreview] = useState<{
    total: number;
    notifyOnCount: number;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [queueBusyId, setQueueBusyId] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const processing = useRef(false);

  const refresh = useCallback(async () => {
    try {
      setOverview(await getPromotionsOverview(admin.id));
    } catch {
      /* keep last good state */
    }
  }, [admin.id]);

  useEffect(() => {
    let cancelled = false;
    void previewPromotionAudience(admin.id)
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [admin.id]);

  // Auto-process the paced queue while this page is open. The server
  // gate (one batch per 5 minutes) makes frequent calls harmless.
  const queueRemaining = overview.queueRemaining;
  const hasScheduled = overview.promotions.some(
    (p) => p.queueState === "scheduled",
  );
  useEffect(() => {
    if (queueRemaining <= 0 && !hasScheduled) return;
    let cancelled = false;
    const tick = async () => {
      if (processing.current) return;
      processing.current = true;
      try {
        const r = await processPromotionQueue(admin.id);
        if (!cancelled && (r.processed > 0 || r.remaining !== queueRemaining)) {
          await refresh();
        }
      } catch {
        /* next tick retries */
      } finally {
        processing.current = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [admin.id, queueRemaining, hasScheduled, refresh]);

  async function onSend() {
    if (sending) return;
    if (!channels.notification && !channels.inbox) {
      setError("Turn on Notification, Inbox message, or both.");
      return;
    }
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const scheduledIso =
        sendLater && scheduleAt ? new Date(scheduleAt).toISOString() : null;
      if (sendLater && (!scheduledIso || Date.parse(scheduledIso) <= Date.now())) {
        setError("Pick a future date and time for the scheduled promotion.");
        setSending(false);
        return;
      }
      const result = await sendPromotion(admin.id, {
        title,
        body,
        variations: variations.map((v) => v.trim()).filter(Boolean),
        scheduledAt: scheduledIso,
        channels,
        overrideDailyLimit: override,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const parts = result.scheduledAt
        ? [
            `Promotion scheduled for ${new Date(result.scheduledAt).toLocaleString()}. It will send automatically at the safe rate — no need to keep this page open.`,
          ]
        : [
        `Promotion queued for all ${result.recipients} customers.`,
        `First batch sent now: ${result.sentNow} customers.`,
        result.queuedRemaining > 0
          ? `${result.queuedRemaining} still in queue — sending safely at ${result.perHour} per hour (about ${result.estimatedMinutes} more minutes). It keeps sending on the server even if you close this page.`
          : "All customers done.",
        channels.inbox ? `Inbox messages: ${result.inboxSent}.` : null,
        channels.notification
          ? `Notifications delivered: ${result.pushSent}.`
          : null,
        result.offerSet ? "Offer is now showing inside the app." : null,
        result.pushNote,
      ].filter(Boolean);
      setNotice(parts.join(" "));
      setTitle("");
      setBody("");
      setVariations([]);
      setSendLater(false);
      setScheduleAt("");
      setChannels({ notification: true, inbox: false });
      setOverride(false);
      await refresh();
    } catch {
      setError("Could not send the promotion. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function onQueueAction(
    promotionId: string,
    state: PromoQueueState,
  ) {
    if (queueBusyId) return;
    if (
      state === "cancelled" &&
      !window.confirm(
        "Cancel this promotion? Customers still in the queue will not receive it. Messages already sent stay.",
      )
    ) {
      return;
    }
    setQueueBusyId(promotionId);
    setError(null);
    try {
      const result = await setPromotionQueueState(
        admin.id,
        promotionId,
        state,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setNotice(
        state === "paused"
          ? `Paused — ${result.queued} customers held in queue. Resume any time.`
          : state === "cancelled"
            ? `Cancelled — ${result.dropped} queued customers will not receive it.`
            : "Resumed — sending continues at the safe rate.",
      );
      await refresh();
    } catch {
      setError("Could not update the queue. Try again.");
    } finally {
      setQueueBusyId(null);
    }
  }

  const { totals } = overview;
  const [now] = useState(() => Date.now());
  const sentLast24h = overview.promotions.filter(
    (p) => p.sentAt && now - Date.parse(p.sentAt) < 24 * 60 * 60 * 1000,
  ).length;
  const limitHit = sentLast24h >= PROMO_MAX_PER_DAY;
  const total = preview?.total ?? totals.totalPlayers;
  const estMinutes = estimatePromoMinutes(total);

  // Group past promotions by local day (newest first from the server).
  const nowDate = new Date(now);
  const historyGroups: Array<{
    key: string;
    label: string;
    items: typeof overview.promotions;
  }> = [];
  for (const p of overview.promotions) {
    const key = dayKey(new Date(p.sentAt ?? p.createdAt));
    const group = historyGroups.find((g) => g.key === key);
    if (group) group.items.push(p);
    else historyGroups.push({ key, label: dayLabel(key, nowDate), items: [p] });
  }
  // Default: Today only (or the latest day if none today). See more
  // expands to the whole 3-day history.
  const visibleGroups = showAllHistory
    ? historyGroups
    : historyGroups.slice(0, 1);
  const hiddenCount =
    overview.promotions.length -
    visibleGroups.reduce((n, g) => n + g.items.length, 0);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-extrabold text-white">Promotions</h1>
        <p className="mt-1 text-sm text-text-secondary">
          One offer to every customer, personalised with {"{name}"}.
        </p>
      </div>

      {overview.needsMigration && (
        <div className="rounded-2xl border border-gold/50 bg-gold/10 px-4 py-3 text-sm text-text-primary">
          <strong>Setup needed:</strong> run migration{" "}
          <code className="font-mono text-gold">
            0039_promotions_notifications.sql
          </code>{" "}
          in the Supabase SQL editor.
        </div>
      )}
      {!overview.pushConfigured && (
        <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-3 text-sm text-text-secondary">
          <strong className="text-white">Notification not configured:</strong>{" "}
          add VAPID keys in Vercel. Inbox message still works.
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="All customers" value={totals.totalPlayers} hint={`${totals.registered} registered`} />
        <StatCard label="Notifications on" value={totals.notifyOn} hint="push can reach them" />
        <StatCard label="In sending queue" value={overview.queueRemaining} hint="paced, anti-spam" />
      </div>

      <section className="rounded-2xl border border-surface-border bg-surface-card p-4 md:p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-text-muted">
          New promotion
        </h2>
        <div className="mt-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-title">
              Title (notification)
            </label>
            <input
              ref={titleRef}
              id="promo-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. {name}, your weekend bonus is live 🎁"
              maxLength={120}
              className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-white placeholder:text-text-muted"
            />
            <InsertNameChip
              onInsert={() => insertAtCursor(titleRef.current, title, setTitle, "{name}", 120)}
            />
          </div>
          <div className="grid gap-3 md:grid-cols-2 md:items-start">
            <div>
            <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-body">
              Message — use {"{name}"} for each customer&apos;s first name
            </label>
            <textarea
              ref={bodyRef}
              id="promo-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Hi {name}! Your bonus is ready. Open the app and claim it today."
              rows={4}
              maxLength={2000}
              className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-white placeholder:text-text-muted"
            />
            <InsertNameChip
              onInsert={() => insertAtCursor(bodyRef.current, body, setBody, "{name}", 2000)}
            />
            </div>
            <div>
              <p className="text-xs font-semibold text-text-secondary">Preview</p>
              <div className="mt-1.5 flex min-h-[104px] items-start gap-3 rounded-xl border border-surface-border bg-navy px-3 py-2.5">
                {body.trim() ? (
                <div className="ml-auto w-full max-w-md rounded-2xl rounded-br-md bg-gold px-3 py-2 text-gold-ink shadow-sm shadow-black/20">
                  {title.trim() && (
                    <p className="mb-0.5 whitespace-pre-wrap break-words text-[13px] font-bold leading-snug">
                      {personalize(title, "John")}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words text-[13px] leading-snug">
                    {personalize(body, "John")}
                  </p>
                </div>
                ) : (
                  <p className="m-auto text-[12px] text-text-muted">
                    Exactly as the customer sees it
                  </p>
                )}
              </div>
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-text-secondary">
                Message variations (optional) — each customer gets a
                different one, never the same twice in a row. Less spam risk.
              </p>
              <button
                  type="button"
                  onClick={() => setVariations((v) => [...v, ""])}
                  className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 text-[12px] font-bold text-gold hover:bg-gold/20"
                >
                  + Add variation
              </button>
            </div>
            {variations.map((v, i) => (
              <div key={i} className="mt-2 flex items-start gap-2">
                <textarea
                  value={v}
                  onChange={(e) =>
                    setVariations((list) =>
                      list.map((x, j) => (j === i ? e.target.value : x)),
                    )
                  }
                  placeholder={`Variation ${i + 2} — same offer, different words. Use {name}.`}
                  rows={3}
                  maxLength={2000}
                  className="w-full resize-y rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-white placeholder:text-text-muted"
                />
                <button
                  type="button"
                  aria-label={`Remove variation ${i + 2}`}
                  onClick={() =>
                    setVariations((list) => list.filter((_, j) => j !== i))
                  }
                  className="rounded-full border border-red-400/50 bg-red-400/10 px-3 py-1 text-[12px] font-bold text-red-200 hover:bg-red-400/20"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-surface-border px-3 py-2.5">
            <div>
              <p className="text-sm font-bold text-white">Send later</p>
              <p className="text-[12px] text-text-muted">
                Schedule date and time — sends automatically, page can stay closed.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {sendLater && (
                <input
                  type="datetime-local"
                  value={scheduleAt}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  className="rounded-xl border border-surface-border bg-surface-input px-3 py-2 text-sm text-white"
                />
              )}
              <ToggleSwitch
                label="Send later"
                checked={sendLater}
                onChange={setSendLater}
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-text-secondary">
              Send to all {total} customers
              {preview && ` (${preview.notifyOnCount} have notifications on)`}
            </p>
            <div className="mt-2 divide-y divide-surface-border rounded-xl border border-surface-border">
              {([
                {
                  key: "notification" as const,
                  label: "Notification",
                  hint: "Offer in app + phone alert",
                  detail:
                    "Offer shows inside the app for everyone. Phone notification reaches customers who allowed notifications — browsers do not allow sending to anyone else.",
                },
                {
                  key: "inbox" as const,
                  label: "Inbox message",
                  hint: "Message in every chat",
                  detail:
                    "Message lands in every customer's chat — admin and customer side both, whether notifications are on or not. Off by default; turn on only when needed.",
                },
              ]).map((row) => (
                <div key={row.key} className="px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3 text-sm text-white">
                    <button
                      type="button"
                      aria-expanded={openInfo === row.key}
                      onClick={() =>
                        setOpenInfo((v) => (v === row.key ? null : row.key))
                      }
                      className="flex min-w-0 items-center gap-2 text-left"
                    >
                      <span className="font-bold">{row.label}</span>
                      <span className="truncate text-[12px] text-text-muted">
                        {row.hint}
                      </span>
                      <span
                        aria-hidden
                        className={cn(
                          "shrink-0 text-[10px] text-text-muted transition-transform",
                          openInfo === row.key && "rotate-180",
                        )}
                      >
                        ▼
                      </span>
                    </button>
                    <ToggleSwitch
                      label={row.label}
                      checked={channels[row.key]}
                      onChange={(next) =>
                        setChannels((c) => ({ ...c, [row.key]: next }))
                      }
                    />
                  </div>
                  {openInfo === row.key && (
                    <p className="mt-1.5 text-[12px] leading-relaxed text-text-muted">
                      {row.detail}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div className="mt-2 rounded-xl border border-surface-border bg-navy px-3 py-2 text-[12.5px] text-text-secondary">
              <button
                type="button"
                aria-expanded={openInfo === "safe"}
                onClick={() => setOpenInfo((v) => (v === "safe" ? null : "safe"))}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <span>
                  <strong className="text-white">Safe sending:</strong>{" "}
                  {PROMO_BATCH_SIZE} customers / 5 min ({PROMO_PER_HOUR}/hour)
                  {estMinutes > 0
                    ? ` · done in ~${estMinutes} min`
                    : " · first batch covers everyone"}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "shrink-0 text-[10px] text-text-muted transition-transform",
                    openInfo === "safe" && "rotate-180",
                  )}
                >
                  ▼
                </span>
              </button>
              {openInfo === "safe" && (
                <p className="mt-1.5 leading-relaxed">
                  Never all at once. Each customer gets only one personalised
                  message, and customers already inside the app get no phone
                  buzz. Max {PROMO_MAX_PER_DAY} promotions per day.
                </p>
              )}
            </div>
          </div>

          {limitHit && (
            <div className="rounded-xl border border-gold/40 bg-gold/5 px-3 py-2.5 text-sm text-text-secondary">
              Already {PROMO_MAX_PER_DAY} promotions in the last 24 hours.
              Sending more risks Chrome marking notifications as spam.
              {admin.role === "super_admin" && (
                <div className="mt-2 flex items-center justify-between gap-3 text-white">
                  <span>Send anyway (super-admin override)</span>
                  <ToggleSwitch
                    label="Send anyway (super-admin override)"
                    checked={override}
                    onChange={setOverride}
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-sm text-red-200">
              {error}
            </p>
          )}
          {notice && (
            <p className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-200">
              {notice}
            </p>
          )}
          {overview.queueRemaining > 0 && (
            <p className="text-sm text-text-secondary">
              Sending queue: {overview.queueRemaining} customers left. Batches
              send automatically every 5 minutes on the server — this page
              does not need to stay open. Pause or Cancel below any time.
            </p>
          )}

          <button
            type="button"
            disabled={sending || !body.trim()}
            onClick={onSend}
            className={cn(
              "rounded-full bg-gold px-6 py-2.5 text-sm font-bold text-gold-ink hover:opacity-90 disabled:opacity-40",
            )}
          >
            {sending
              ? "Sending…"
              : sendLater
                ? "Schedule promotion"
                : `Send to all ${total} customers`}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-surface-border bg-surface-card p-4 md:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-text-muted">
            Past promotions
          </h2>
          <p className="text-[11px] text-text-muted">
            Last 3 days only — older history is auto-deleted
          </p>
        </div>
        {overview.promotions.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">
            No promotions in the last 3 days.
          </p>
        ) : (
          <>
            {visibleGroups.map((group) => (
              <div key={group.key} className="mt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold">
                  {group.label}
                </p>
                <div className="mt-1.5 space-y-1.5">
                  {group.items.map((p) => (
                    <article
                      key={p.id}
                      className="rounded-lg border border-surface-border bg-navy px-3 py-2"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 truncate text-[13px] font-bold text-white">
                          {p.title || "(no title)"}
                          <span className="ml-2 font-normal text-text-secondary">
                            {p.body.replace(/\s+/g, " ").trim()}
                          </span>
                        </p>
                        <p className="shrink-0 text-[11px] text-text-muted">
                          {new Date(p.sentAt ?? p.createdAt).toLocaleTimeString(
                            undefined,
                            { hour: "numeric", minute: "2-digit" },
                          )}
                          {" · "}
                          {[
                            p.channels.push && "Notification",
                            p.channels.inbox && "Inbox",
                            p.channels.email && "Email (old)",
                          ]
                            .filter(Boolean)
                            .join(" + ")}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[11px] font-semibold text-text-muted">
                        Customers {p.stats.total}
                        {p.stats.queued > 0 && (
                          <span className="text-gold">
                            {" · "}In queue {p.stats.queued}
                          </span>
                        )}
                        {p.channels.inbox && <>{" · "}Inbox {p.stats.inboxSent}</>}
                        {p.channels.push && (
                          <>{" · "}Notification {p.stats.pushSent}</>
                        )}
                        <span className="text-gold">
                          {" · "}Opened {p.stats.opened}
                        </span>
                        <span className="text-emerald-300">
                          {" · "}Chatted after {p.stats.chatted}
                        </span>
                        {p.queueState === "paused" && (
                          <span className="text-amber-300">
                            {" · "}Paused
                          </span>
                        )}
                        {p.variationCount > 1 && (
                          <>{" · "}{p.variationCount} variations</>
                        )}
                        {p.queueState === "scheduled" && p.scheduledAt && (
                          <span className="text-gold">
                            {" · "}Scheduled{" "}
                            {new Date(p.scheduledAt).toLocaleString(undefined, {
                              day: "numeric", month: "short",
                              hour: "numeric", minute: "2-digit",
                            })}
                          </span>
                        )}
                        {p.queueState === "cancelled" && (
                          <span className="text-red-300">
                            {" · "}Cancelled
                          </span>
                        )}
                      </p>
                      {(p.stats.queued > 0 ||
                        p.queueState === "paused" ||
                        p.queueState === "scheduled") &&
                        p.queueState !== "cancelled" && (
                          <div className="mt-1.5 flex gap-1.5">
                            {p.queueState === "scheduled" ? null : p.queueState === "paused" ? (
                              <button
                                type="button"
                                disabled={queueBusyId === p.id}
                                onClick={() => void onQueueAction(p.id, "sending")}
                                className="rounded-full border border-emerald-400/50 bg-emerald-400/10 px-3 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-400/20 disabled:opacity-40"
                              >
                                Resume
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={queueBusyId === p.id}
                                onClick={() => void onQueueAction(p.id, "paused")}
                                className="rounded-full border border-amber-400/50 bg-amber-400/10 px-3 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-400/20 disabled:opacity-40"
                              >
                                Pause
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={queueBusyId === p.id}
                              onClick={() => void onQueueAction(p.id, "cancelled")}
                              className="rounded-full border border-red-400/50 bg-red-400/10 px-3 py-1 text-[11px] font-bold text-red-200 hover:bg-red-400/20 disabled:opacity-40"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                    </article>
                  ))}
                </div>
              </div>
            ))}
            {(hiddenCount > 0 || showAllHistory) && historyGroups.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllHistory((v) => !v)}
                className="mt-3 rounded-full border border-gold/50 bg-gold/10 px-4 py-1.5 text-[12px] font-bold text-gold hover:bg-gold/20"
              >
                {showAllHistory
                  ? "See less"
                  : `See more — ${hiddenCount} more from the last 3 days`}
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
