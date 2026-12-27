import { describe, expect, it } from "vitest";

import { chatAlertTag, shouldAlert } from "@/lib/alert-decision";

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
