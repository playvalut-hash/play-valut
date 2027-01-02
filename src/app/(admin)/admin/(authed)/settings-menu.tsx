"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  NOTIFY_SOUNDS,
  getNotifySound,
  notifyAudioState,
  playNotifySound,
  setNotifySound,
  unlockNotifyAudio,
} from "@/lib/notify-sounds";
import {
  getAdminAlertStatus,
  subscribeAdminAlertStatus,
} from "@/lib/admin-alert-status";
import {
  desktopAlertsState,
  disableDesktopAlerts,
  enableDesktopAlerts,
} from "@/lib/desktop-alerts";
import ToggleSwitch from "./toggle-switch";

function GearIcon() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** Professional settings dropdown: sounds, desktop alerts. */
export default function SettingsMenu() {
  const [open, setOpen] = useState(false);
  // Lazy init from localStorage: the dropdown is closed on first
  // paint, so this never shows in server-rendered HTML.
  const [depositSound, setDepositSound] = useState(() => {
    try {
      return window.localStorage.getItem("pv-deposit-sound") || "coin";
    } catch {
      return "coin";
    }
  });
  const wrapRef = useRef<HTMLDivElement>(null);
  const [alerts, setAlerts] = useState(() => desktopAlertsState());
  const [alertsBusy, setAlertsBusy] = useState(false);
  const [messageSound, setMessageSound] = useState(() => getNotifySound());
  const [testNote, setTestNote] = useState<string | null>(null);
  const alertStatus = useSyncExternalStore(
    subscribeAdminAlertStatus,
    getAdminAlertStatus,
    getAdminAlertStatus,
  );

  async function onTestNotification() {
    setTestNote(null);
    if (!("Notification" in window)) {
      setTestNote("Desktop notifications are not supported in this browser.");
      return;
    }
    if (Notification.permission !== "granted") {
      const state = await enableDesktopAlerts();
      setAlerts(state);
      if (!state.on) {
        setTestNote(state.error ?? "Permission was not given.");
        return;
      }
    } else if (!alerts.on) {
      setTestNote("Desktop alerts toggle is Off — turn it On first.");
      return;
    }
    try {
      const reg = await navigator.serviceWorker?.getRegistration("/");
      if (reg) {
        await reg.showNotification("PlayVault — test notification", {
          body: "Desktop alerts are working on this device.",
          tag: "pv-test",
          icon: "/icons/icon-192.png",
        });
      } else {
        new Notification("PlayVault — test notification", {
          body: "Desktop alerts are working on this device.",
          icon: "/icons/icon-192.png",
        });
      }
      setTestNote("Test notification sent — check your screen corner.");
    } catch {
      setTestNote("The browser refused the notification. Check site settings.");
    }
  }

  async function onToggleAlerts(next: boolean) {
    if (!next) {
      setAlerts(disableDesktopAlerts());
      return;
    }
    setAlertsBusy(true);
    try {
      setAlerts(await enableDesktopAlerts());
    } finally {
      setAlertsBusy(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const soundSelect = (
    label: string,
    value: string,
    onChange: (v: string) => void,
  ) => (
    <label className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs text-text-secondary">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          playNotifySound(e.target.value);
        }}
        className="admin-focus rounded-lg border border-surface-border bg-surface-card px-2 py-1.5 text-xs text-text-primary"
      >
        {NOTIFY_SOUNDS.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => {
          // Re-read permission/preference on open — the browser
          // setting may have changed since last open.
          if (!open) setAlerts(desktopAlertsState());
          setOpen((v) => !v);
        }}
        aria-label="Settings"
        aria-expanded={open}
        className="admin-focus rounded-md p-1.5 text-text-secondary transition hover:rotate-45 hover:text-gold"
      >
        <GearIcon />
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-surface-border bg-surface-elevated p-4 shadow-[0_20px_52px_rgba(0,0,0,.6)]">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-text-primary">
            Settings
          </h3>
          {soundSelect("Message sound", messageSound, (v) => { setMessageSound(v); setNotifySound(v); })}
          {soundSelect("Deposit sound", depositSound, (v) => {
            setDepositSound(v);
            try {
              window.localStorage.setItem("pv-deposit-sound", v);
            } catch {
              // ignore
            }
          })}
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-xs text-text-secondary">Desktop alerts</span>
            <ToggleSwitch
              label="Desktop alerts"
              checked={alerts.on}
              disabled={alertsBusy}
              onChange={(next) => void onToggleAlerts(next)}
            />
          </div>
          {alerts.on && alerts.needsPermission && !alerts.error && (
            <p className="mt-1 text-[11px] leading-relaxed text-text-secondary">
              Alerts are On. Tap Test notification and choose Allow so
              desktop notifications can show.
            </p>
          )}
          {alerts.error && (
            <p role="alert" className="mt-1 text-[11px] leading-relaxed text-danger">
              {alerts.error}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => {
                unlockNotifyAudio();
                playNotifySound(messageSound);
                setTestNote(
                  messageSound === "off"
                    ? "Message sound is Off — pick a sound above."
                    : "Test sound played.",
                );
              }}
              className="admin-focus flex-1 rounded-lg border border-surface-border px-2 py-1.5 text-xs font-semibold text-text-primary hover:text-gold"
            >
              Test sound
            </button>
            <button
              type="button"
              onClick={() => void onTestNotification()}
              className="admin-focus flex-1 rounded-lg border border-surface-border px-2 py-1.5 text-xs font-semibold text-text-primary hover:text-gold"
            >
              Test notification
            </button>
          </div>
          {testNote && (
            <p className="mt-1.5 text-[11px] leading-relaxed text-text-secondary">
              {testNote}
            </p>
          )}
          <dl className="mt-3 space-y-1 border-t border-surface-border pt-2 text-[11px] leading-relaxed text-text-muted">
            <div className="flex justify-between gap-2">
              <dt>Permission</dt>
              <dd className="font-semibold text-text-secondary">
                {"Notification" in window ? Notification.permission : "unsupported"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Desktop toggle</dt>
              <dd className="font-semibold text-text-secondary">
                {alerts.on
                  ? alerts.needsPermission
                    ? "On — allow permission"
                    : "On"
                  : "Off"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Message sound</dt>
              <dd className="font-semibold text-text-secondary">
                {NOTIFY_SOUNDS.find((s) => s.id === messageSound)?.label ?? messageSound}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Audio</dt>
              <dd className="font-semibold text-text-secondary">{notifyAudioState()}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Realtime channel</dt>
              <dd className="font-semibold text-text-secondary">{alertStatus.channel}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Last customer message</dt>
              <dd className="font-semibold text-text-secondary">
                {alertStatus.lastEventAt
                  ? new Date(alertStatus.lastEventAt).toLocaleTimeString()
                  : "none yet"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Last alert</dt>
              <dd className="font-semibold text-text-secondary">
                {alertStatus.lastAlertAt
                  ? new Date(alertStatus.lastAlertAt).toLocaleTimeString()
                  : "none yet"}
              </dd>
            </div>
            {alertStatus.lastSilentReason && (
              <p>Last message stayed silent: {alertStatus.lastSilentReason}.</p>
            )}
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
            Tip: press Ctrl+K anywhere to jump to a customer&apos;s chat.
          </p>
        </div>
      )}
    </div>
  );
}
