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
  type PromotionsOverview,
} from "../../../_promo-actions";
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
  const [channels, setChannels] = useState({ notification: true, inbox: true });
  const [override, setOverride] = useState(false);
  const [preview, setPreview] = useState<{
    total: number;
    notifyOnCount: number;
  } | null>(null);
  const [sending, setSending] = useState(false);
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
  useEffect(() => {
    if (queueRemaining <= 0) return;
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
  }, [admin.id, queueRemaining, refresh]);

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
      const result = await sendPromotion(admin.id, {
        title,
        body,
        channels,
        overrideDailyLimit: override,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const parts = [
        `Promotion queued for all ${result.recipients} players.`,
        `First batch sent now: ${result.sentNow} players.`,
        result.queuedRemaining > 0
          ? `${result.queuedRemaining} still in queue — sending safely at ${result.perHour} per hour (about ${result.estimatedMinutes} more minutes). Keep this page open, or it continues when you return.`
          : "All players done.",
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
      setOverride(false);
      await refresh();
    } catch {
      setError("Could not send the promotion. Try again.");
    } finally {
      setSending(false);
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

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-extrabold text-white">Promotions</h1>
        <p className="mt-1 text-sm text-text-secondary">
          One offer to every player — registered or guest. Personalised with{" "}
          {"{name}"}, sent slowly and safely so it never looks like spam.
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
        <StatCard label="All players" value={totals.totalPlayers} hint={`${totals.registered} registered`} />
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
          <div>
            <label className="text-xs font-semibold text-text-secondary" htmlFor="promo-body">
              Message — use {"{name}"} for each player&apos;s first name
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
            {body.trim() && (
              <div className="mt-3 rounded-xl bg-navy px-3 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold">
                  Preview — exactly as the player will see it
                </p>
                <div className="mt-2 flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-gold px-3.5 py-2.5 text-gold-ink shadow-sm shadow-black/20">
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

          <div>
            <p className="text-xs font-semibold text-text-secondary">
              Send to all {total} players
              {preview && ` (${preview.notifyOnCount} have notifications on)`}
            </p>
            <div className="mt-2 space-y-3">
              <div className="flex items-start justify-between gap-3 text-sm text-white">
                <span>
                  <span className="font-bold">Notification</span>
                  <span className="block text-[12px] text-text-muted">
                    Offer shows inside the app for everyone. Phone notification
                    reaches players who allowed notifications — browsers do not
                    allow sending to anyone else.
                  </span>
                </span>
                <ToggleSwitch
                  label="Notification"
                  checked={channels.notification}
                  onChange={(next) => setChannels((c) => ({ ...c, notification: next }))}
                />
              </div>
              <div className="flex items-start justify-between gap-3 text-sm text-white">
                <span>
                  <span className="font-bold">Inbox message</span>
                  <span className="block text-[12px] text-text-muted">
                    Message lands in every player&apos;s chat — admin and player
                    side both, whether notifications are on or not.
                  </span>
                </span>
                <ToggleSwitch
                  label="Inbox message"
                  checked={channels.inbox}
                  onChange={(next) => setChannels((c) => ({ ...c, inbox: next }))}
                />
              </div>
            </div>
            <p className="mt-3 rounded-xl border border-surface-border bg-navy px-3 py-2.5 text-[12.5px] leading-relaxed text-text-secondary">
              <strong className="text-white">Safe sending:</strong>{" "}
              {PROMO_BATCH_SIZE} players every 5 minutes ({PROMO_PER_HOUR} per
              hour), never all at once. Each player gets only one personalised
              message, and players already inside the app get no phone buzz.
              {estMinutes > 0
                ? ` All ${total} players will finish in about ${estMinutes} minutes.`
                : ` All ${total} players fit in the first batch.`}{" "}
              Max {PROMO_MAX_PER_DAY} promotions per day.
            </p>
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
              Sending queue: {overview.queueRemaining} players left. This page
              sends the next batch every 5 minutes automatically.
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
            {sending ? "Sending…" : `Send to all ${total} players`}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-surface-border bg-surface-card p-4 md:p-5">
        <h2 className="text-sm font-bold uppercase tracking-wider text-text-muted">
          Past promotions
        </h2>
        {overview.promotions.length === 0 ? (
          <p className="mt-3 text-sm text-text-muted">No promotions sent yet.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {overview.promotions.map((p) => (
              <article
                key={p.id}
                className="rounded-xl border border-surface-border bg-navy px-4 py-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-bold text-white">
                    {p.title || "(no title)"}
                  </p>
                  <p className="text-[11px] text-text-muted">
                    {new Date(p.sentAt ?? p.createdAt).toLocaleString()}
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
                <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-text-secondary">
                  {p.body}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  {[
                    [`Players ${p.stats.total}`, "text-text-secondary"],
                    ...(p.stats.queued
                      ? [[`In queue ${p.stats.queued}`, "text-gold"] as const]
                      : []),
                    ...(p.channels.inbox
                      ? [[`Inbox ${p.stats.inboxSent}`, "text-text-secondary"] as const]
                      : []),
                    ...(p.channels.push
                      ? [[`Notification ${p.stats.pushSent}`, "text-text-secondary"] as const]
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
