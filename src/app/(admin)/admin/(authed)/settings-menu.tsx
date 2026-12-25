"use client";

import { useEffect, useRef, useState } from "react";
import {
  NOTIFY_SOUNDS,
  getNotifySound,
  playNotifySound,
  setNotifySound,
} from "@/lib/notify-sounds";

const ACCENTS = [
  { id: "gold", label: "Gold", main: "#d4af37", light: "#f0cd6a" },
  { id: "blue", label: "Blue", main: "#38bdf8", light: "#7dd3fc" },
  { id: "green", label: "Green", main: "#4ade80", light: "#86efac" },
  { id: "purple", label: "Purple", main: "#c084fc", light: "#d8b4fe" },
  { id: "pink", label: "Pink", main: "#fb7185", light: "#fda4af" },
  { id: "orange", label: "Orange", main: "#fb923c", light: "#fdba74" },
];

export function applyAccent(id: string) {
  const accent = ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
  const root = document.documentElement.style;
  root.setProperty("--color-gold", accent.main);
  root.setProperty("--color-gold-2", accent.light);
  root.setProperty("--color-gold-light", accent.light);
  try {
    window.localStorage.setItem("pv-accent", accent.id);
  } catch {
    // ignore
  }
}

function GearIcon() {
  return (
    <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** Professional settings dropdown: sounds, desktop alerts, accent colour. */
export default function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const [accent, setAccent] = useState("gold");
  const [depositSound, setDepositSound] = useState("coin");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("pv-accent") || "gold";
      setAccent(saved);
      applyAccent(saved);
      setDepositSound(window.localStorage.getItem("pv-deposit-sound") || "coin");
    } catch {
      // ignore
    }
  }, []);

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
        onClick={() => setOpen((v) => !v)}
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
          {soundSelect("Message sound", getNotifySound(), setNotifySound)}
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
            <button
              type="button"
              onClick={() => {
                if ("Notification" in window) void Notification.requestPermission();
              }}
              className="admin-focus rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-navy transition hover:opacity-90"
            >
              Enable
            </button>
          </div>
          <p className="mb-2 mt-3 text-xs text-text-secondary">Accent colour</p>
          <div className="flex gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                type="button"
                title={a.label}
                aria-label={`${a.label} accent`}
                onClick={() => {
                  setAccent(a.id);
                  applyAccent(a.id);
                }}
                className="h-8 w-8 rounded-full transition hover:scale-110"
                style={{
                  background: `linear-gradient(135deg, ${a.light}, ${a.main})`,
                  outline: accent === a.id ? `2px solid ${a.main}` : "none",
                  outlineOffset: 2,
                }}
              />
            ))}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
            Tip: press Ctrl+K anywhere to jump to a player&apos;s chat.
          </p>
        </div>
      )}
    </div>
  );
}
