import { afterEach, describe, expect, it, vi } from "vitest";
import {
  desktopAlertsState,
  disableDesktopAlerts,
  enableDesktopAlerts,
} from "../desktop-alerts";

function stubBrowser(permission: NotificationPermission, requestResult?: NotificationPermission) {
  const store = new Map<string, string>();
  const notification = {
    permission,
    requestPermission: vi.fn(async () => requestResult ?? permission),
  };
  vi.stubGlobal("window", {
    Notification: notification,
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
  vi.stubGlobal("Notification", notification);
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe("desktop alerts toggle", () => {
  it("granted + no preference = on; turning off stores off", () => {
    stubBrowser("granted");
    expect(desktopAlertsState().on).toBe(true);
    expect(disableDesktopAlerts().on).toBe(false);
    expect(desktopAlertsState().on).toBe(false);
  });

  it("denied shows a plain blocked error, never silent", async () => {
    stubBrowser("denied");
    const state = await enableDesktopAlerts();
    expect(state.on).toBe(false);
    expect(state.error).toMatch(/blocked/i);
  });

  it("turning on requests permission and stores on when granted", async () => {
    const store = stubBrowser("default", "granted");
    const state = await enableDesktopAlerts();
    expect(state).toEqual({ on: true, error: null });
    expect(store.get("pv-desktop-alerts")).toBe("on");
  });

  it("dismissed permission stays off with a plain message", async () => {
    stubBrowser("default", "default");
    const state = await enableDesktopAlerts();
    expect(state.on).toBe(false);
    expect(state.error).toMatch(/not given/i);
  });
});
