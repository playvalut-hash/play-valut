import { describe, expect, it } from "vitest";
import {
  STALE_MESSAGE,
  STALE_RELOAD_WINDOW_MS,
  friendlyActionError,
  isStaleClientError,
  shouldAutoReload,
} from "@/lib/stale-client";

describe("stale client detection", () => {
  it("matches the exact Next server-action error from the screenshot", () => {
    const err = new Error(
      'Server Action "40c7df607dd794bb22b69a8c6cef1cab1897ed9502" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action',
    );
    expect(isStaleClientError(err)).toBe(true);
  });

  it("matches chunk-load failures from an old build", () => {
    expect(isStaleClientError(new Error("Loading chunk 123 failed."))).toBe(true);
    expect(
      isStaleClientError(
        new Error("Failed to fetch dynamically imported module: /x.js"),
      ),
    ).toBe(true);
  });

  it("does not match ordinary action errors", () => {
    expect(isStaleClientError(new Error("Couldn't send. Try again."))).toBe(false);
    expect(isStaleClientError(new Error("Screenshot must be under 8 MB."))).toBe(false);
    expect(isStaleClientError(null)).toBe(false);
    expect(isStaleClientError(undefined)).toBe(false);
  });

  it("never surfaces the raw stale text", () => {
    const err = new Error('Server Action "abc" was not found on the server.');
    expect(friendlyActionError(err, "Couldn't send. Try again.")).toBe(
      STALE_MESSAGE,
    );
  });

  it("keeps plain action messages and falls back when empty", () => {
    expect(friendlyActionError(new Error("Amount too small."), "fb")).toBe(
      "Amount too small.",
    );
    expect(friendlyActionError(new Error(""), "fb")).toBe("fb");
    expect(friendlyActionError(null, "fb")).toBe("fb");
  });

  it("auto-reloads once, then waits out the window (no loop)", () => {
    const now = 1_000_000;
    expect(shouldAutoReload(null, now)).toBe(true);
    expect(shouldAutoReload(now - 5_000, now)).toBe(false);
    expect(shouldAutoReload(now - STALE_RELOAD_WINDOW_MS, now)).toBe(true);
    expect(shouldAutoReload(Number.NaN, now)).toBe(true);
  });
});
