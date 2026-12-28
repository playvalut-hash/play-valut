"use client";

import { useEffect } from "react";
import {
  THEME_STORAGE_KEY,
  applyThemeColor,
  themeColor,
} from "@/lib/theme-colors";

/**
 * Site theme colour sync (2026-12-27): applies the admin-picked
 * accent colour to every page, admin and player side alike.
 *
 * Paint order: the root layout's inline script applies the cached
 * colour before first paint; this component then re-reads the
 * public branding row (cache may be stale or empty on a first
 * visit), follows realtime branding updates so open tabs change
 * the moment the admin picks a colour, and refreshes on focus.
 * Fail-soft: any error (e.g. migration 0044 not run yet) keeps
 * the current colour.
 *
 * Speed (2026-12-27): the Supabase client (~65KB gzip) is loaded
 * dynamically after first paint, never in the initial bundle of
 * login/home/marketing — the cached colour already painted.
 */
export default function ThemeSync() {
  useEffect(() => {
    let alive = true;
    try {
      const cached = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (cached) applyThemeColor(cached);
    } catch {
      // ignore
    }

    type Client = ReturnType<
      typeof import("@/lib/supabase/client").createClient
    >;
    let supabase: Client | null = null;
    let channel: ReturnType<Client["channel"]> | null = null;

    async function ensureClient(): Promise<Client | null> {
      if (supabase) return supabase;
      try {
        const { createClient } = await import("@/lib/supabase/client");
        if (!alive) return null;
        supabase = createClient();
        return supabase;
      } catch {
        return null;
      }
    }

    async function refresh() {
      const client = await ensureClient();
      if (!client || !alive) return;
      const { data, error } = await client
        .from("branding")
        .select("theme_color")
        .eq("id", 1)
        .maybeSingle();
      if (!alive || error || !data) return;
      applyThemeColor(
        themeColor((data as { theme_color?: unknown }).theme_color).id,
      );
    }

    async function subscribe() {
      const client = await ensureClient();
      if (!client || !alive || channel) return;
      channel = client
        .channel("branding-theme-color")
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "branding" },
          (payload) => {
            if (!alive) return;
            const next = (payload.new as { theme_color?: unknown } | null)
              ?.theme_color;
            if (next !== undefined) applyThemeColor(themeColor(next).id);
          },
        )
        .subscribe();
    }

    // Deferred: the cached colour already painted; the confirm
    // query + realtime socket must not compete with first load.
    const idle = window.setTimeout(() => {
      void refresh();
      void subscribe();
    }, 1500);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    return () => {
      alive = false;
      window.clearTimeout(idle);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      if (supabase && channel) void supabase.removeChannel(channel);
    };
  }, []);

  return null;
}
