"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SESSION_STARTED_KEY, shouldSeedChatBack } from "@/lib/chat-back";

/**
 * Phone back button (2026-12-29): the installed app opens straight
 * into /app/chat (manifest start_url), so there was no page under
 * chat in history and back closed the app. When chat is the first
 * screen of a session we seed one history entry, and a back press
 * from chat lands on the dashboard (/app) instead. Back from the
 * dashboard stays normal, and chat reached from inside the app
 * keeps its natural history (the popstate redirect only fires when
 * the screen being left is chat, which is the same destination).
 */
export default function ChatBackGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const pathRef = useRef(pathname);
  const seededRef = useRef(false);

  // Seed the entry under chat on a cold app open, and mark the
  // session started so in-app navigation never re-seeds.
  useEffect(() => {
    let sessionStarted = true;
    try {
      sessionStarted =
        sessionStorage.getItem(SESSION_STARTED_KEY) === "1";
      sessionStorage.setItem(SESSION_STARTED_KEY, "1");
    } catch {
      sessionStarted = true;
    }
    if (
      !seededRef.current &&
      shouldSeedChatBack({ pathname, sessionStarted })
    ) {
      seededRef.current = true;
      try {
        window.history.pushState(
          { ...(window.history.state ?? {}), pvChatBack: 1 },
          "",
          window.location.href,
        );
      } catch {
        /* history unavailable — back stays as it was */
      }
    }
    if (pathname === "/app/chat") router.prefetch("/app");
    // Only the first screen of the session matters for seeding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    const onPopState = () => {
      // Leaving chat via back: dashboard, never app-close. Leaving
      // any other screen (including dashboard) is untouched.
      if (pathRef.current === "/app/chat") {
        router.replace("/app");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [router]);

  return null;
}
