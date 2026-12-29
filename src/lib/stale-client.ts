/**
 * Stale-client recovery (2026-12-29).
 *
 * After a deploy, an already-open tab / installed app still holds the
 * previous build's Server Action ids. The next tap that calls one
 * (e.g. picking a payment method in player chat) fails with Next's
 * raw "Server Action \"<hash>\" was not found on the server" — which
 * was being shown to the player verbatim. Same family: a lazy chunk
 * from the old build 404s after the deploy (ChunkLoadError).
 *
 * Rule: never show that raw text. Show a plain "app updated" note
 * and reload ONCE so the client picks up the new build. The reload
 * is rate-limited through sessionStorage: if we already auto-reloaded
 * moments ago and it still fails, stop (no reload loop) and leave
 * the plain message with a manual refresh hint.
 */

export const STALE_RELOAD_KEY = "pv_stale_reload_at";
export const STALE_RELOAD_WINDOW_MS = 60_000;
export const STALE_MESSAGE = "App updated — refreshing…";
export const STALE_MESSAGE_MANUAL =
  "App updated. Please refresh the page and try again.";

const STALE_PATTERNS: RegExp[] = [
  /failed to find server action/i,
  /server action .* was not found on the server/i,
  /failed-to-find-server-action/i,
  /loading chunk .* failed/i,
  /chunkloaderror/i,
  /failed to fetch dynamically imported module/i,
];

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err) {
    return String((err as { message: unknown }).message ?? "");
  }
  return "";
}

export function isStaleClientError(err: unknown): boolean {
  const message = errorMessage(err);
  if (!message) return false;
  return STALE_PATTERNS.some((pattern) => pattern.test(message));
}

/** True when an auto-reload is allowed (not one moments ago). */
export function shouldAutoReload(
  lastReloadAt: number | null,
  now: number,
): boolean {
  if (lastReloadAt === null || !Number.isFinite(lastReloadAt)) return true;
  return now - lastReloadAt >= STALE_RELOAD_WINDOW_MS;
}

/**
 * Plain message for any action failure. Stale-build errors become
 * the app-updated note; ordinary action errors keep their own plain
 * wording (server actions already return human messages).
 */
export function friendlyActionError(err: unknown, fallback: string): string {
  if (isStaleClientError(err)) return STALE_MESSAGE;
  const message = errorMessage(err).trim();
  return message || fallback;
}

/**
 * If `err` is a stale-build failure, schedule the one-time reload
 * and return the plain message to show meanwhile. Returns null when
 * the error is not stale-related (caller shows its normal message).
 * Browser-only side effects are guarded so this is safe anywhere.
 */
export function recoverFromStaleClient(err: unknown): string | null {
  if (!isStaleClientError(err)) return null;
  if (typeof window === "undefined") return STALE_MESSAGE_MANUAL;
  let last: number | null = null;
  try {
    const raw = window.sessionStorage.getItem(STALE_RELOAD_KEY);
    last = raw ? Number(raw) : null;
  } catch {
    last = null;
  }
  if (!shouldAutoReload(last, Date.now())) return STALE_MESSAGE_MANUAL;
  try {
    window.sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
  } catch {
    // Storage blocked: still reload once; the new build fixes it.
  }
  window.setTimeout(() => window.location.reload(), 700);
  return STALE_MESSAGE;
}

/**
 * One call for catch blocks: plain message always, plus the
 * one-time auto-reload when the failure is a stale build.
 */
export function reportActionError(err: unknown, fallback: string): string {
  return recoverFromStaleClient(err) ?? friendlyActionError(err, fallback);
}
