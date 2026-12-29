/**
 * Mobile back behaviour for the installed app (2026-12-29).
 *
 * The PWA start_url is /app/chat, so the app opens straight into
 * support chat. With nothing underneath it in history, the phone
 * back button closed the app.
 *
 * First attempt seeded a same-URL entry gated on sessionStorage —
 * that failed on a real phone: Android restores sessionStorage when
 * the installed app reopens, so after the very first session the
 * seed never ran again and back closed the app.
 *
 * Reliable rule: the guard lives in the player layout, so its mount
 * effect runs once per full document load. If the FIRST screen of
 * that load is chat, chat was the entry point (app icon, push
 * notification, direct link, reload) — no session flag needed.
 * Chat reached by in-app navigation never re-mounts the layout, so
 * it is never seeded and keeps its natural history.
 *
 * Seeding puts a REAL dashboard entry under chat
 * (replaceState -> /app, then pushState back to the chat URL), so
 * the back press is an ordinary history pop to /app that the
 * router renders as the dashboard. No popstate interception.
 */
export function shouldSeedChatBack(input: {
  /** Pathname of the first screen of this document load. */
  initialPathname: string;
}): boolean {
  return input.initialPathname === "/app/chat";
}

/** URLs for the seed: dashboard underneath, chat (with query) on top. */
export function chatBackSeedUrls(input: {
  pathname: string;
  search: string;
  hash: string;
}): { under: string; top: string } {
  return {
    under: "/app",
    top: `${input.pathname}${input.search}${input.hash}`,
  };
}
