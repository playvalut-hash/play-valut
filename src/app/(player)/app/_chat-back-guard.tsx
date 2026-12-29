"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { chatBackSeedUrls, shouldSeedChatBack } from "@/lib/chat-back";

/**
 * Phone back button (2026-12-29): the installed app opens straight
 * into /app/chat (manifest start_url), so there was no page under
 * chat in history and back closed the app.
 *
 * This guard sits in the player layout, so the mount effect runs
 * once per full document load. When chat is that first screen, we
 * seed a real dashboard entry underneath it: replaceState to /app,
 * then pushState back to the chat URL. Back is then an ordinary
 * history pop to /app and the router renders the dashboard — no
 * sessionStorage flag (Android restores it across app reopens,
 * which is why the first version stopped seeding) and no popstate
 * interception. Chat reached from inside the app never re-mounts
 * the layout, so its natural history is untouched.
 */
export default function ChatBackGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const seededRef = useRef(false);
  // First screen of this document load, captured before any
  // in-app navigation can change it.
  const initialPathnameRef = useRef(pathname);

  useEffect(() => {
    if (seededRef.current) return;
    if (!shouldSeedChatBack({ initialPathname: initialPathnameRef.current }))
      return;
    seededRef.current = true;
    try {
      const urls = chatBackSeedUrls({
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
      });
      const state = window.history.state ?? {};
      window.history.replaceState({ ...state, pvChatBack: 1 }, "", urls.under);
      window.history.pushState({ ...state, pvChatBack: 2 }, "", urls.top);
    } catch {
      /* history unavailable — back stays as it was */
    }
    router.prefetch("/app");
    // Mount only: the first screen of the load decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
