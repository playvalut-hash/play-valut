"use client";

import { useEffect } from "react";

import { touchPresence } from "./_actions";

/**
 * Presence heartbeat (Build 63, tightened 2026-12-26): stamp
 * is_online + last_seen_at every 25s ONLY while the tab is VISIBLE.
 * Hidden/minimized marks offline immediately, so the server can tell
 * "inside the app right now" (suppress push — Chrome flagged the
 * per-reply buzzing as possible spam) from "away" (notify). Coming
 * back visible stamps at once. Renders nothing.
 */
export default function PresenceHeartbeat() {
  useEffect(() => {
    const beat = () => {
      void touchPresence(true).catch(() => {});
    };
    const off = () => {
      void touchPresence(false).catch(() => {});
    };
    if (document.visibilityState === "visible") beat();
    const iv = setInterval(() => {
      if (document.visibilityState === "visible") beat();
    }, 25_000);
    const onVis = () => {
      if (document.visibilityState === "visible") beat();
      else off();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", off);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", off);
      off();
    };
  }, []);
  return null;
}
