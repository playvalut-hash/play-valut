"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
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

    const supabase = createClient();

    async function refresh() {
      const { data, error } = await supabase
        .from("branding")
        .select("theme_color")
        .eq("id", 1)
        .maybeSingle();
      if (!alive || error || !data) return;
      applyThemeColor(
        themeColor((data as { theme_color?: unknown }).theme_color).id,
      );
    }

    // Deferred: the cached colour already painted; the confirm
    // query + realtime socket must not compete with first load.
    const idle = window.setTimeout(() => void refresh(), 1500);
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    const channel = supabase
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

    return () => {
      alive = false;
      window.clearTimeout(idle);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      void supabase.removeChannel(channel);
    };
  }, []);

  return null;
}
