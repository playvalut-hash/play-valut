import { after } from "next/server";

/**
 * Run non-blocking follow-up work (audit inserts, notifications,
 * intent replies, sweeps, storage cleanup) after the response is
 * sent, so a click never waits on it (user speed rule, 2026-12-24:
 * screen reacts instantly, database finishes behind it).
 *
 * after() is the serverless-safe mechanism — the platform keeps the
 * function alive until the callback completes, unlike fire-and-forget.
 * Outside a request scope (unit tests calling actions directly)
 * after() throws, and the work runs inline instead so behavior and
 * assertions stay identical.
 */
export async function background(
  fn: () => Promise<void>,
): Promise<void> {
  try {
    after(async () => {
      try {
        await fn();
      } catch (err) {
        console.error("[background] task failed", err);
      }
    });
  } catch {
    await fn();
  }
}
