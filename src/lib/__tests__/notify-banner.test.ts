import { describe, expect, it } from "vitest";

import { shouldShowNotifyBanner } from "../notify-banner";

const base = {
  permission: "default" as NotificationPermission | null,
  installed: false,
  dismissed: false,
  grantedSeen: false,
  isGuest: false,
};

describe("shouldShowNotifyBanner", () => {
  it("shows while permission is undecided", () => {
    expect(shouldShowNotifyBanner(base)).toBe(true);
  });

  it("never shows for guests, only Activate account does", () => {
    expect(shouldShowNotifyBanner({ ...base, isGuest: true })).toBe(false);
    expect(
      shouldShowNotifyBanner({ ...base, isGuest: true, permission: null }),
    ).toBe(false);
  });

  it("never shows again once granted, even if not installed", () => {
    expect(
      shouldShowNotifyBanner({ ...base, permission: "granted" }),
    ).toBe(false);
  });

  it("never shows again after a grant was seen, whatever permission reads now", () => {
    expect(shouldShowNotifyBanner({ ...base, grantedSeen: true })).toBe(false);
  });

  it("hides permanently after dismissal", () => {
    expect(shouldShowNotifyBanner({ ...base, dismissed: true })).toBe(false);
  });

  it("hides when denied (browser will not prompt again)", () => {
    expect(shouldShowNotifyBanner({ ...base, permission: "denied" })).toBe(
      false,
    );
  });

  it("still asks for notifications inside the installed app", () => {
    expect(shouldShowNotifyBanner({ ...base, installed: true })).toBe(true);
  });

  it("shows install guidance where notifications are unsupported", () => {
    expect(shouldShowNotifyBanner({ ...base, permission: null })).toBe(true);
    expect(
      shouldShowNotifyBanner({ ...base, permission: null, installed: true }),
    ).toBe(false);
  });
});
