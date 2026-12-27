"use client";

/**
 * Promotions manager (2026-12-26): notification totals, compose with
 * {name} personalisation + live audience preview, channel toggles,
 * once-a-day guard (super-admin override), past promotions with
 * sent/opened/chatted stats, and the throttled email queue drain.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { AdminInfo } from "../../../_actions";
import {
  getPromotionsOverview,
  previewPromotionAudience,
  processPromotionEmailQueue,
  sendPromotion,
  type PromotionsOverview,
} from "../../../_promo-actions";
import { AUDIENCES, personalize, type Audience } from "@/lib/promotions";
import { cn } from "@/lib/utils";

function StatCard({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-3">
      <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
        {label}
      </p>
      <p className="mt-1 text-2xl font-extrabold text-text-primary">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-text-muted">{hint}</p>}
    </div>
  );
}

/** Insert a placeholder at the cursor (or append) and refocus the field. */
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
        {"{name}"} · player name
      </button>
    </div>
  );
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
  const [audience, setAudience] = useState<Audience>("all_registered");
  const [channels, setChannels] = useState({ inbox: true, push: true, email: false });
  const [override, setOverride] = useState(false);
  const [preview, setPreview] = useState<{
    total: number;
    emailEligibleCount: number;
    notifyOnCount: number;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emailProgress, setEmailProgress] = useState<string | null>(null);
  const draining = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const refresh = useCallback(async () => {
    try {
      setOverview(await getPromotionsOverview(admin.id));
    } catch {
      /* keep last good state */
    }
  }, [admin.id]);

  useEffect(() => {
    let cancelled = false;
    void previewPromotionAudience(admin.id, audience)
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [admin.id, audience]);

  /** Drain the email queue one throttled batch at a time. */
  const drainEmailQueue = useCallback(async () => {
    if (draining.current) return;
    draining.current = true;
    try {
      let sentTotal = 0;
      for (;;) {
        const batch = await processPromotionEmailQueue(admin.id);
        sentTotal += batch.sent;
        if (batch.error && batch.processed === 0) {
          setEmailProgress(batch.error);
          break;
        }
        if (batch.remaining === 0) {
          setEmailProgress(
            sentTotal > 0
              ? `Email queue done — ${sentTotal} sent.`
              : "Email queue is empty.",
          );
          break;
        }
        setEmailProgress(
          `Sending email in batches… ${sentTotal} sent, ${batch.remaining} still queued.`,
        );
        // Throttle between batches (provider + spam-filter friendly).
        await new Promise((r) => setTimeout(r, 4000));
      }
    } catch {
      setEmailProgress("Email queue processing stopped — press the button to retry.");
    } finally {
      draining.current = false;
      void refresh();
    }
  }, [admin.id, refresh]);

  async function onSend() {
    if (sending) return;
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await sendPromotion(admin.id, {
        title,
        body,
        audience,
        channels,
        overrideDailyLimit: override,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const parts = [
        `Promotion sent to ${result.recipients} players.`,
        `Inbox: ${result.inboxSent} chat messages${result.inboxFailed ? ` (${result.inboxFailed} failed)` : ""}.`,
        channels.push
          ? `Push: ${result.pushSent} delivered${result.pushFailed ? `, ${result.pushFailed} failed` : ""}.`
          : null,
        result.pushNote,
        channels.email ? `Email queued: ${result.emailQueued}.` : null,
      ].filter(Boolean);
      setNotice(parts.join(" "));
      setTitle("");
      setBody("");
      setOverride(false);
      await refresh();
      if (result.emailQueued > 0) void drainEmailQueue();
    } catch {
      setError("Could not send the promotion. Try again.");
    } finally {
      setSending(false);
    }
  }

  const { totals } = overview;
  const lastSent = overview.promotions.find((p) => p.sentAt)?.sentAt ?? null;
  const sentToday =
    lastSent !== null && Date.now() - Date.parse(lastSent) < 24 * 60 * 60 * 1000;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-extrabold text-text-primary">Promotions</h1>
        <p className="mt-1 text-sm text-text-secondary">
          One message to many players — personalised with {"{name}"}, delivered
          to their chat inbox, as a push notification, and/or by email.
        </p>
      </div>

      {overview.needsMigration && (
        <div className="rounded-2xl border border-gold/50 bg-gold/10 px-4 py-3 text-sm text-text-primary">
          <strong>Setup needed:</strong> run migration{" "}
          <code className="font-mono text-gold">
            0039_promotions_notifications.sql
          </code>{" "}
          in the Supabase SQL editor. Until then, totals stay empty and sends
          return a clear error — nothing breaks.
        </div>
      )}
      {(!overview.pushConfigured || !overview.emailConfigured) && (
        <div className="rounded-2xl border border-surface-border bg-surface-card px-4 py-3 text-sm text-text-secondary">
          {!overview.pushConfigured && (
            <p>
              <strong className="text-text-primary">Push not configured:</strong>{" "}
              add VAPID keys in Vercel (see PROMOTIONS.md). Inbox still works.
            </p>
          )}
          {!overview.emailConfigured && (
            <p className="mt-1">
              <strong className="text-text-primary">Email not configured:</strong>{" "}
              add RESEND_API_KEY + EMAIL_FROM (or SMTP settings) in Vercel.
              Queued email waits safely until then.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Players" value={totals.totalPlayers} hint={`${totals.registered} registered`} />
        <StatCard label="Notifications on" value={totals.notifyOn} hint="push can reach them" />
        <StatCard label="Notifications off" value={totals.notifyOff} hint="denied or turned off" />
        <StatCard label="Home-screen app" value={totals.installed} hint="installed PWA" />
        <StatCard label="Email unsubscribed" value={totals.emailUnsubscribed} />
        <StatCard label="Email queued" value={overview.emailQueueRemaining} hint="waiting batches" />
      </div>

      {/* Compose */}
      <section className="rounded-2xl border border-surface-border bg-surface-card p-4 md:p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-text-muted">
          New promotion
        </h2>
        <div className="mt-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-title">
              Title (push + email subject)
            </label>
            <input
              ref={titleRef}
              id="promo-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. {name}, your weekend bonus is live 🎁"
              maxLength={120}
              className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted"
            />
            <InsertNameChip
              onInsert={() => insertAtCursor(titleRef.current, title, setTitle, "{name}", 120)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-body">
              Message — use {"{name}"} for each player&apos;s first name
            </label>
            <textarea
              ref={bodyRef}
              id="promo-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={"Hi {name}! Deposit today and get a bonus on your favourite game. Reply here and we will set it up for you."}
              rows={4}
              maxLength={2000}
              className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-text-primary placeholder:text-text-muted"
            />
            <InsertNameChip
              onInsert={() => insertAtCursor(bodyRef.current, body, setBody, "{name}", 2000)}
            />
            {body.trim() && (
              <div className="mt-3 rounded-xl bg-navy px-3 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold">
                  Preview — exactly as the player will see it
                </p>
                <div className="mt-2 flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gold px-3.5 py-2.5 text-navy shadow-sm shadow-black/20">
                    {title.trim() && (
                      <p className="mb-1 whitespace-pre-wrap break-words text-[13.5px] font-bold leading-relaxed">
                        {personalize(title, "Ahmed Khan")}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
                      {personalize(body, "Ahmed Khan")}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-audience">
                Audience
              </label>
              <select
                id="promo-audience"
                value={audience}
                onChange={(e) => setAudience(e.target.value as Audience)}
                className="mt-1.5 w-full rounded-xl border border-surface-border bg-surface-input px-3 py-2.5 text-sm text-text-primary"
              >
                {AUDIENCES.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[12px] text-text-muted">
                {AUDIENCES.find((a) => a.value === audience)?.hint}
                {preview &&
                  ` — ${preview.total} players (${preview.notifyOnCount} with notifications on, ${preview.emailEligibleCount} email-eligible).`}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold text-text-secondary">Channels</p>
              <div className="mt-2 space-y-2">
                {(
                  [
                    ["inbox", "Chat inbox message (always on)", "shows in every customer chat, admin and customer side"],
                    ["push", "Push notification", "only players who allowed notifications"],
                    ["email", "Email", "registered + chatted before, throttled batches, unsubscribe link"],
                  ] as const
                ).map(([key, label, hint]) => (
                  <label key={key} className="flex cursor-pointer items-start gap-2.5 text-sm text-text-primary">
                    <input
                      type="checkbox"
                      checked={key === "inbox" ? true : channels[key]}
                      disabled={key === "inbox"}
                      onChange={(e) =>
                        setChannels((c) => ({ ...c, [key]: e.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 accent-[#D4AF37]"
                    />
                    <span>
                      {label}
                      <span className="block text-[12px] text-text-muted">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {sentToday && (
            <div className="rounded-xl border border-gold/40 bg-gold/5 px-3 py-2.5 text-sm text-text-secondary">
              A promotion was already sent in the last 24 hours (one per day
              protects deliverability).
              {admin.role === "super_admin" && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-text-primary">
                  <input
                    type="checkbox"
                    checked={override}
                    onChange={(e) => setOverride(e.target.checked)}
                    className="h-4 w-4 accent-[#D4AF37]"
                  />
                  Send anyway (super-admin override)
                </label>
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
          {emailProgress && (
            <p className="text-sm text-text-secondary">{emailProgress}</p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={sending || !body.trim()}
              onClick={onSend}
              className={cn(
                "rounded-full bg-gold px-6 py-2.5 text-sm font-bold text-navy hover:opacity-90 disabled:opacity-40",
              )}
            >
              {sending
                ? "Sending…"
                : `Send to ${preview?.total ?? "…"} players`}
            </button>
            {overview.emailQueueRemaining > 0 && (
              <button
                type="button"
                onClick={() => void drainEmailQueue()}
                className="rounded-full border border-gold/50 px-5 py-2.5 text-sm font-bold text-gold hover:bg-gold/10"
              >
                Process email queue ({overview.emailQueueRemaining})
              </button>
            )}
          </div>
        </div>
      </section>

      {/* History */}
      <section className="rounded-2xl border border-surface-border bg-surface-card p-4 md:p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-text-muted">
          Past promotions
        </h2>
        {overview.promotions.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">
            No promotions sent yet.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {overview.promotions.map((p) => (
              <article
                key={p.id}
                className="rounded-xl border border-surface-border bg-navy px-4 py-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-bold text-text-primary">
                    {p.title || "(no title)"}
                  </p>
                  <p className="text-[11px] text-text-muted">
                    {p.sentAt
                      ? new Date(p.sentAt).toLocaleString()
                      : new Date(p.createdAt).toLocaleString()}{" "}
                    · {AUDIENCES.find((a) => a.value === p.audience)?.label ?? p.audience}
                    {" · "}
                    {[
                      p.channels.inbox && "inbox",
                      p.channels.push && "push",
                      p.channels.email && "email",
                    ]
                      .filter(Boolean)
                      .join(" + ")}
                  </p>
                </div>
                <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-text-secondary">
                  {p.body}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  {[
                    [`Recipients ${p.stats.total}`, "text-text-secondary"],
                    [`Inbox ${p.stats.inboxSent}`, "text-text-secondary"],
                    [`Push ${p.stats.pushSent}`, "text-text-secondary"],
                    [`Email ${p.stats.emailSent}`, "text-text-secondary"],
                    ...(p.stats.emailQueued
                      ? [[`Email queued ${p.stats.emailQueued}`, "text-gold"] as const]
                      : []),
                    ...(p.stats.emailFailed
                      ? [[`Email failed ${p.stats.emailFailed}`, "text-red-300"] as const]
                      : []),
                    [`Opened ${p.stats.opened}`, "text-gold"],
                    [`Chatted after ${p.stats.chatted}`, "text-emerald-300"],
                  ].map(([label, cls]) => (
                    <span
                      key={label}
                      className={cn(
                        "rounded-full border border-surface-border bg-surface-elevated px-2 py-0.5",
                        cls,
                      )}
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
