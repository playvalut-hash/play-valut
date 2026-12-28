import { describe, expect, it } from "vitest";

import {
  chatAlertTag,
  messagePreviewText,
  playerInApp,
  pushThrottled,
  shouldAlert,
  shouldPollAlert,
} from "@/lib/alert-decision";

describe("shouldAlert", () => {
  it("alerts when minimized / other tab (hidden)", () => {
    expect(shouldAlert({ hidden: true, focused: false, viewingThatChat: true })).toBe(true);
    expect(shouldAlert({ hidden: true, focused: false, viewingThatChat: false })).toBe(true);
  });

  it("alerts when visible but another window has focus", () => {
    expect(shouldAlert({ hidden: false, focused: false, viewingThatChat: true })).toBe(true);
  });

  it("alerts when focused on a different chat/page", () => {
    expect(shouldAlert({ hidden: false, focused: true, viewingThatChat: false })).toBe(true);
  });

  it("stays silent only when looking at that exact chat in foreground", () => {
    expect(shouldAlert({ hidden: false, focused: true, viewingThatChat: true })).toBe(false);
  });
});

describe("chatAlertTag", () => {
  it("is stable per player so local + push notifications replace", () => {
    expect(chatAlertTag("abc")).toBe("pv-chat-abc");
  });
});

describe("playerInApp (push suppression)", () => {
  const now = Date.parse("2026-12-26T23:24:00Z");
  it("fresh visible heartbeat = inside the app, suppress push", () => {
    expect(playerInApp(true, "2026-12-26T23:23:50Z", now)).toBe(true);
  });
  it("stale heartbeat = away, notify", () => {
    expect(playerInApp(true, "2026-12-26T23:20:00Z", now)).toBe(false);
  });
  it("offline flag (hidden/closed tab) = away, notify", () => {
    expect(playerInApp(false, "2026-12-26T23:23:59Z", now)).toBe(false);
  });
  it("missing presence = away, notify (fail open)", () => {
    expect(playerInApp(null, null, now)).toBe(false);
    expect(playerInApp(true, "not-a-date", now)).toBe(false);
  });
});

describe("pushThrottled (one push per burst)", () => {
  const now = Date.parse("2026-12-26T23:24:00Z");
  it("previous unread admin message inside window throttles", () => {
    expect(pushThrottled("2026-12-26T23:20:00Z", now)).toBe(true);
  });
  it("previous unread older than window notifies again", () => {
    expect(pushThrottled("2026-12-26T23:00:00Z", now)).toBe(false);
  });
  it("no previous unread (thread was read) notifies", () => {
    expect(pushThrottled(null, now)).toBe(false);
    expect(pushThrottled(undefined, now)).toBe(false);
  });
});

describe("messagePreviewText (jsonb body)", () => {
  it("extracts text from jsonb body object", () => {
    expect(messagePreviewText({ kind: "text", body: { text: "hello" } })).toBe("hello");
  });
  it("non-text / empty gives null for generic fallback", () => {
    expect(messagePreviewText({ kind: "account", body: {} })).toBeNull();
    expect(messagePreviewText({ kind: "text", body: {} })).toBeNull();
  });
});

describe("shouldPollAlert (admin realtime-missed fallback)", () => {
  it("alerts when unread count rises with a new unalerted message", () => {
    expect(shouldPollAlert({ previousCount: 2, nextCount: 3, latestUnreadId: "m9", alreadyAlerted: false })).toBe(true);
  });
  it("no double sound when realtime already alerted that message", () => {
    expect(shouldPollAlert({ previousCount: 2, nextCount: 3, latestUnreadId: "m9", alreadyAlerted: true })).toBe(false);
  });
  it("silent on first load, reads, and no latest message", () => {
    expect(shouldPollAlert({ previousCount: null, nextCount: 3, latestUnreadId: "m9", alreadyAlerted: false })).toBe(false);
    expect(shouldPollAlert({ previousCount: 3, nextCount: 1, latestUnreadId: "m9", alreadyAlerted: false })).toBe(false);
    expect(shouldPollAlert({ previousCount: 1, nextCount: 2, latestUnreadId: null, alreadyAlerted: false })).toBe(false);
  });
});
