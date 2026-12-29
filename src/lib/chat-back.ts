/**
 * Mobile back behaviour for the installed app (2026-12-29).
 *
 * The PWA start_url is /app/chat, so the app opens straight into
 * support chat. With nothing underneath it in history, the phone
 * back button closed the app. When chat is the FIRST screen of a
 * session (app icon tap, notification tap, direct link), we seed
 * one history entry so back lands on the dashboard (/app) instead.
 * When the player reached chat from inside the app, history already
 * has a page underneath and back stays exactly as it was.
 */
export const SESSION_STARTED_KEY = "pv-session-started";

export function shouldSeedChatBack(input: {
  pathname: string;
  sessionStarted: boolean;
}): boolean {
  return input.pathname === "/app/chat" && !input.sessionStarted;
}
