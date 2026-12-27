"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { bubbleColor } from "@/lib/bubble-colors";

/**
 * Live player bubble colour. The server prop can be stale (Next router
 * cache / a chat tab opened before the admin changed the colour in
 * Branding — user, 2026-12-27: "green rakha tha phir b nh hva"), so
 * re-read the public branding row on mount and on focus, and follow
 * realtime branding updates when migration 0043 has run. Fail-soft:
 * any error keeps the current colour.
 */
export function useBubbleColor(initial: string | undefined): string {
  const [colorId, setColorId] = useState(() => bubbleColor(initial).id);

  useEffect(() => {
    let alive = true;
    const supabase = createClient();

    async function refresh() {
      const { data, error } = await supabase
        .from("branding")
        .select("chat_bubble_color")
        .eq("id", 1)
        .maybeSingle();
      if (!alive || error || !data) return;
      const next = bubbleColor(
        (data as { chat_bubble_color?: unknown }).chat_bubble_color,
      ).id;
      setColorId((prev) => (prev === next ? prev : next));
    }

    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    const channel = supabase
      .channel("branding-bubble-color")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "branding" },
        (payload) => {
          const next = bubbleColor(
            (payload.new as { chat_bubble_color?: unknown } | null)
              ?.chat_bubble_color,
          ).id;
          if (alive) setColorId((prev) => (prev === next ? prev : next));
        },
      )
      .subscribe();

    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      void supabase.removeChannel(channel);
    };
  }, []);

  return colorId;
}
