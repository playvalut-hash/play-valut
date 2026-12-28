import { describe, expect, it } from "vitest";

import {
  isIosSafari,
  shouldShowIosHomeScreenGuide,
  shouldShowNotifyBanner,
} from "../notify-banner";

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

describe("isIosSafari", () => {
  const iphoneSafari =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

  it("matches iPhone and iPad Safari", () => {
    expect(isIosSafari(iphoneSafari)).toBe(true);
    expect(
      isIosSafari(
        "Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);
  });

  it("matches iPadOS desktop-style Safari by touch points", () => {
    const ipadDesktop =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
    expect(isIosSafari(ipadDesktop, 5)).toBe(true);
    expect(isIosSafari(ipadDesktop, 0)).toBe(false);
  });

  it("rejects Chrome and Firefox on iOS, they cannot add the web app", () => {
    expect(
      isIosSafari(iphoneSafari.replace("Version/17.4", "CriOS/124.0")),
    ).toBe(false);
    expect(
      isIosSafari(iphoneSafari.replace("Version/17.4", "FxiOS/124.0")),
    ).toBe(false);
  });

  it("rejects Android and desktop browsers", () => {
    expect(
      isIosSafari(
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0 Mobile Safari/537.36",
        5,
      ),
    ).toBe(false);
    expect(
      isIosSafari(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
      ),
    ).toBe(false);
  });
});

describe("shouldShowIosHomeScreenGuide", () => {
  const guide = {
    iosSafari: true,
    installed: false,
    dismissed: false,
    grantedSeen: false,
    isGuest: false,
  };

  it("shows for a registered iPhone Safari player not installed yet", () => {
    expect(shouldShowIosHomeScreenGuide(guide)).toBe(true);
  });

  it("never shows for guests, installed apps, or other browsers", () => {
    expect(shouldShowIosHomeScreenGuide({ ...guide, isGuest: true })).toBe(false);
    expect(shouldShowIosHomeScreenGuide({ ...guide, installed: true })).toBe(false);
    expect(shouldShowIosHomeScreenGuide({ ...guide, iosSafari: false })).toBe(false);
  });

  it("hides permanently after dismissal or a grant", () => {
    expect(shouldShowIosHomeScreenGuide({ ...guide, dismissed: true })).toBe(false);
    expect(shouldShowIosHomeScreenGuide({ ...guide, grantedSeen: true })).toBe(false);
  });
});
