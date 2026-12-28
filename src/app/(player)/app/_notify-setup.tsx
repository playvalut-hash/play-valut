"use client";

/**
 * Player notification setup (2026-12-26).
 *
 * Registers the service worker, captures the install prompt, reports
 * permission/installed state to the server on app open (this is how
 * "turned off in browser settings" gets detected), subscribes to
 * push when permission is granted, and shows one gentle, dismissible
 * banner. The exported helpers power the chat permission cards an
 * agent can send — a player tap there triggers the real browser
 * prompt. Browsers never allow forcing permission; every path here
 * starts from a player gesture except state reporting.
 */

import { useEffect, useState } from "react";

import {
  BellIcon,
  PhoneIcon,
  PlusSquareIcon,
  ShareIcon,
  XIcon,
} from "@/components/icons";
import {
  isIosSafari,
  shouldShowIosHomeScreenGuide,
  shouldShowNotifyBanner,
} from "@/lib/notify-banner";
import { chatAlertTag, messagePreviewText, shouldAlert } from "@/lib/alert-decision";
import { installNotifyAudioUnlock, playNotifySound } from "@/lib/notify-sounds";

import {
  reportNotifyState,
  savePushSubscriptionAction,
} from "./_notify-actions";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __pvInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const DISMISS_KEY = "pv-notify-banner-dismissed-at";
const IOS_GUIDE_DISMISS_KEY = "pv-ios-home-guide-dismissed-at";
const GRANTED_KEY = "pv-notify-granted";

/** Any stored dismissal counts forever — the X survives sessions. */
function bannerDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) !== null;
  } catch {
    return false;
  }
}

function grantSeen(): boolean {
  try {
    return localStorage.getItem(GRANTED_KEY) !== null;
  } catch {
    return false;
  }
}

function markGranted() {
  try {
    localStorage.setItem(GRANTED_KEY, String(Date.now()));
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* private mode — live permission check still hides the banner */
  }
}

function iosGuideDismissed(): boolean {
  try {
    return localStorage.getItem(IOS_GUIDE_DISMISS_KEY) !== null;
  } catch {
    return false;
  }
}

function iosSafariNow(): boolean {
  if (typeof window === "undefined") return false;
  return isIosSafari(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

function iosGuideAllowed(isGuest: boolean): boolean {
  return shouldShowIosHomeScreenGuide({
    iosSafari: iosSafariNow(),
    installed: isInstalled(),
    dismissed: iosGuideDismissed(),
    grantedSeen: grantSeen(),
    isGuest,
  });
}

function bannerAllowed(isGuest: boolean): boolean {
  // iPhone/iPad Safari gets the step-by-step guide instead of the
  // generic banner — Turn on alerts cannot work in a Safari tab.
  if (iosSafariNow() && !isInstalled()) return false;
  return shouldShowNotifyBanner({
    permission: permissionNow(),
    installed: isInstalled(),
    dismissed: bannerDismissed(),
    grantedSeen: grantSeen(),
    isGuest,
  });
}

export function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    (window.navigator as { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

function permissionNow(): NotificationPermission | null {
  if (typeof window === "undefined" || !("Notification" in window)) return null;
  return Notification.permission;
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Subscribe to push (needs granted permission + VAPID key). Fail-soft. */
export async function subscribePush(): Promise<{ ok: boolean; error?: string }> {
  try {
    const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidKey) return { ok: false, error: "Push is not configured yet." };
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      return { ok: false, error: "Push is not supported in this browser." };
    }
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
      });
    }
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
      return { ok: false, error: "Could not create the push subscription." };
    }
    const saved = await savePushSubscriptionAction({
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    });
    return saved.ok ? { ok: true } : { ok: false, error: saved.error };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Push subscription failed.",
    };
  }
}

/**
 * Ask for notification permission (player gesture only). Reports the
 * outcome either way so the admin panel history stays truthful.
 */
export async function requestNotifyPermission(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      ok: false,
      error:
        "Notifications are not supported in this browser. On iPhone, add PlayVault to your home screen first, then open it from there.",
    };
  }
  try {
    const result = await Notification.requestPermission();
    await reportNotifyState({
      permission: result,
      installed: isInstalled(),
      event: result === "granted" ? "granted" : result === "denied" ? "denied" : undefined,
    }).catch(() => {});
    if (result === "granted") {
      markGranted();
      await subscribePush();
      return { ok: true };
    }
    if (result === "denied") {
      return {
        ok: false,
        error:
          "Notifications are blocked in your browser settings. Allow them for this site in Settings, then tap again.",
      };
    }
    return { ok: false, error: "Permission was not granted." };
  } catch {
    return { ok: false, error: "Could not request permission. Try again." };
  }
}

/** Trigger the captured install prompt, or explain the manual path. */
export async function promptInstall(): Promise<{ ok: boolean; error?: string }> {
  if (isInstalled()) return { ok: true };
  const deferred = typeof window !== "undefined" ? window.__pvInstallPrompt : null;
  if (deferred) {
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      window.__pvInstallPrompt = null;
      if (choice.outcome === "accepted") {
        await reportNotifyState({ installed: true, event: "installed" }).catch(
          () => {},
        );
        return { ok: true };
      }
      await reportNotifyState({ event: "install_dismissed" }).catch(() => {});
      return { ok: false, error: "Install dismissed. You can add it any time." };
    } catch {
      return { ok: false, error: "Install prompt failed. Try the browser menu." };
    }
  }
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) {
    return {
      ok: false,
      error:
        "On iPhone: tap Share in Safari, choose “Add to Home Screen”, open PlayVault from the new icon, then turn on notifications.",
    };
  }
  return {
    ok: false,
    error:
      "Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.",
  };
}

export default function NotifySetup({
  playerId,
  isGuest = false,
}: {
  playerId?: string | null;
  /** Guests (player.email === null) never see the banner — only
   *  Activate account. Registered players only (2026-12-27). */
  isGuest?: boolean;
}) {
  const [showBanner, setShowBanner] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__pvInstallPrompt = e as BeforeInstallPromptEvent;
      if (cancelled) return;
      // Install prompt often arrives after first paint — surface the
      // banner then too, but never after a grant or a dismissal.
      // (This event re-firing on every screen was the repeat bug.)
      if (bannerAllowed(isGuest)) setShowBanner(true);
    };
    const onInstalled = () => {
      window.__pvInstallPrompt = null;
      void reportNotifyState({ installed: true, event: "installed" }).catch(
        () => {},
      );
      if (!cancelled) {
        setShowBanner(false);
      }
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    void (async () => {
      try {
        if ("serviceWorker" in navigator) {
          await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        }
      } catch {
        /* push simply stays unavailable */
      }
      const permission = permissionNow();
      const installed = isInstalled();
      if (permission === "granted") markGranted();
      // Report current state on every app open (server dedupes).
      void reportNotifyState({
        permission: permission ?? undefined,
        installed,
      }).catch(() => {});
      if (permission === "granted") void subscribePush();

      // Watch for the player flipping permission in browser settings
      // while the app is open.
      try {
        const status = await navigator.permissions.query({
          name: "notifications" as PermissionName,
        });
        status.onchange = () => {
          const p = permissionNow();
          if (p) {
            void reportNotifyState({ permission: p, installed: isInstalled() }).catch(
              () => {},
            );
            if (p === "granted") {
              markGranted();
              void subscribePush();
              if (!cancelled) setShowBanner(false);
            }
            if (p === "denied" && !cancelled) setShowBanner(false);
          }
        };
      } catch {
        /* Permissions API not everywhere — app-open reporting covers it */
      }

      if (cancelled) return;
      if (iosGuideAllowed(isGuest)) setShowIosGuide(true);
      else if (bannerAllowed(isGuest)) setShowBanner(true);
    })();

    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [isGuest]);


  // Admin-reply desktop alert (2026-12-26): NO notification while
  // the player is inside the app in the foreground (any /app
  // screen) — per-reply buzzing during a live conversation got
  // flagged "Possible spam" by Chrome. Alert only when away:
  // hidden/minimized/other tab. Same tag as the web push and
  // renotify off, so a burst replaces silently instead of stacking.
  useEffect(() => installNotifyAudioUnlock(), []);
  useEffect(() => {
    if (!playerId) return;
    let channel: { unsubscribe: () => void } | null = null;
    const seen = new Set<string>();
    // Speed: join the alert channel after first paint; web push
    // covers away/minimized in the meantime.
    const setupTimer = setTimeout(() => void (async () => {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        channel = supabase
          .channel(`player-alerts:${playerId}`)
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "chat_messages", filter: `player_id=eq.${playerId}` },
            (payload: { new?: Record<string, unknown> }) => {
              const rec = payload.new;
              if (!rec || rec.sender === "player") return;
              if (rec.kind === "admin_note" || rec.kind === "player_note") return;
              const id = String(rec.id ?? "");
              if (id && seen.has(id)) return;
              if (id) seen.add(id);
              const viewingChat = window.location.pathname === "/app/chat"
                || (window as { __pvPlayerChatOpen?: boolean }).__pvPlayerChatOpen === true;
              if (!shouldAlert({ hidden: document.hidden, focused: document.hasFocus(), viewingThatChat: viewingChat })) return;
              // Website itself plays the sound (2026-12-28): every
              // agent/system message, every repeat, dashboard or
              // behind/minimized — silent only in the open chat.
              playNotifySound();
              if (!("Notification" in window) || Notification.permission !== "granted") return;
              const body = messagePreviewText(rec)
                ?? "You have a new message from PlayVault support.";
              void (async () => {
                try {
                  const reg = await navigator.serviceWorker?.getRegistration("/");
                  if (reg) {
                    await reg.showNotification("PlayVault support", {
                      body, tag: chatAlertTag(playerId), renotify: true,
                      icon: "/icons/icon-192.png", data: { url: "/app/chat" },
                    } as NotificationOptions);
                    return;
                  }
                } catch { /* fall through */ }
                const n = new Notification("PlayVault support", { body, tag: chatAlertTag(playerId) });
                n.onclick = () => { window.focus(); window.location.href = "/app/chat"; n.close(); };
              })();
            },
          )
          .subscribe() as unknown as { unsubscribe: () => void };
      } catch { /* push still covers closed tabs */ }
    })(), 1800);
    return () => {
      clearTimeout(setupTimer);
      channel?.unsubscribe();
    };
  }, [playerId]);

  if (isGuest) return null;

  if (showIosGuide) {
    const dismissGuide = () => {
      try {
        localStorage.setItem(IOS_GUIDE_DISMISS_KEY, String(Date.now()));
      } catch {
        /* still hide for this session */
      }
      setShowIosGuide(false);
    };
    const steps = [
      { icon: ShareIcon, text: "Tap Share in Safari" },
      { icon: PlusSquareIcon, text: "Choose Add to Home Screen" },
      { icon: PhoneIcon, text: "Open PlayVault from the new icon" },
      { icon: BellIcon, text: "Tap Turn on notifications" },
    ];
    return (
      <div
        role="dialog"
        aria-label="Get notifications on iPhone"
        className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md rounded-2xl border border-line-2 bg-card-2 p-4 shadow-xl shadow-black/40 md:bottom-24 md:left-auto md:right-6 md:mx-0 md:max-w-sm"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <BellIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-text-primary">
              Get notifications on iPhone
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
              iPhone sends alerts only from the home screen app. It takes
              under a minute.
            </p>
            <ol className="mt-3 space-y-2">
              {steps.map((step, i) => (
                <li key={step.text} className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gold/10 text-gold">
                    <step.icon className="h-4 w-4" />
                  </span>
                  <span className="text-[13px] font-semibold text-text-primary">
                    {i + 1}. {step.text}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-text-secondary">
              Google sign-in works on iPhone too.
            </p>
            <button
              type="button"
              onClick={dismissGuide}
              className="mt-3 min-h-[40px] rounded-full bg-gold px-4 text-[13px] font-bold text-gold-ink hover:opacity-90"
            >
              Got it
            </button>
          </div>
          <button
            type="button"
            onClick={dismissGuide}
            aria-label="Dismiss"
            className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  if (!showBanner) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* still hide for this session */
    }
    setShowBanner(false);
  };

  return (
    <div className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md rounded-2xl md:left-auto md:right-6 md:mx-0 md:max-w-sm border border-line-2 bg-card-2 p-4 shadow-xl shadow-black/40 md:bottom-24">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
          <BellIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-text-primary">
            Never miss a bonus
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            Get offers and support replies the moment they land.
          </p>
          {note && <p className="mt-1.5 text-xs text-gold">{note}</p>}
          {!done && (
          <div className="-mr-9 mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const res = await requestNotifyPermission();
                setBusy(false);
                if (res.ok) {
                  markGranted();
                  setDone(true);
                  setNote("Notifications are on. Thank you!");
                  setTimeout(() => setShowBanner(false), 1600);
                } else {
                  setNote(res.error ?? "Could not turn on notifications.");
                }
              }}
              className="min-h-[40px] whitespace-nowrap rounded-full bg-gold px-3.5 text-[13px] font-bold text-gold-ink hover:opacity-90 disabled:opacity-50"
            >
              Turn on alerts
            </button>
            {!isInstalled() && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const res = await promptInstall();
                  setBusy(false);
                  if (res.ok) setShowBanner(false);
                  else setNote(res.error ?? "Install is not available here.");
                }}
                className="min-h-[40px] whitespace-nowrap rounded-full border border-gold/50 px-3.5 text-[13px] font-bold text-gold hover:bg-gold/10 disabled:opacity-50"
              >
                Add to home
              </button>
            )}
          </div>
          )}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-text-muted hover:text-text-primary"
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
