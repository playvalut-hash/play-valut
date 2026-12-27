import { describe, expect, it } from "vitest";
import { adminTabTitle, unreadBadgeLabel } from "../unread-badge";

describe("unread badge", () => {
  it("hides zero and invalid counts", () => {
    expect(unreadBadgeLabel(0)).toBeNull();
    expect(unreadBadgeLabel(-2)).toBeNull();
    expect(unreadBadgeLabel(Number.NaN)).toBeNull();
  });

  it("shows exact counts and caps large counts", () => {
    expect(unreadBadgeLabel(24)).toBe("24");
    expect(unreadBadgeLabel(99)).toBe("99");
    expect(unreadBadgeLabel(100)).toBe("99+");
  });

  it("keeps the tab title on the inbox unread-message count", () => {
    expect(adminTabTitle(0)).toBe("PlayVault Admin");
    expect(adminTabTitle(24)).toBe("(24) PlayVault Admin");
    expect(adminTabTitle(240)).toBe("(99+) PlayVault Admin");
  });
});
