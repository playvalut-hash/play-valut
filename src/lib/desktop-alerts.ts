/** Admin desktop-alerts preference (2026-12-27).
 *
 *  The browser permission alone is not an on/off switch: once granted
 *  a site cannot revoke it, and when denied requestPermission()
 *  silently returns "denied" (why the old Enable button looked dead).
 *  So the toggle stores its own preference: On = preference on AND
 *  browser permission granted. Turning Off stores "off" and the admin
 *  shell stops showing desktop alerts even though permission stays
 *  granted in the browser. */

export const DESKTOP_ALERTS_KEY = "pv-desktop-alerts";

export type DesktopAlertsState =
  | { on: true; error: null }
  | { on: false; error: string | null };

export function desktopAlertsPreference(): "on" | "off" | null {
  try {
    const v = window.localStorage.getItem(DESKTOP_ALERTS_KEY);
    return v === "on" || v === "off" ? v : null;
  } catch {
    return null;
  }
}

export function setDesktopAlertsPreference(on: boolean): void {
  try {
    window.localStorage.setItem(DESKTOP_ALERTS_KEY, on ? "on" : "off");
  } catch {
    // storage unavailable — permission state still governs this session
  }
}

/** Current toggle state without prompting. */
export function desktopAlertsState(): DesktopAlertsState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      on: false,
      error: "Desktop alerts are not supported in this browser.",
    };
  }
  if (Notification.permission === "denied") {
    return {
      on: false,
      error:
        "Notifications are blocked for this site in your browser. Click the lock/site icon in the address bar, allow Notifications, then turn this on again.",
    };
  }
  const on =
    Notification.permission === "granted" &&
    desktopAlertsPreference() !== "off";
  return { on, error: null };
}

/** True when a desktop alert may actually be shown right now. */
export function desktopAlertsAllowed(): boolean {
  return desktopAlertsState().on;
}

/** Turn the toggle on: requests browser permission and reports a
 *  plain error instead of failing silently. */
export async function enableDesktopAlerts(): Promise<DesktopAlertsState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      on: false,
      error: "Desktop alerts are not supported in this browser.",
    };
  }
  if (Notification.permission === "denied") {
    return desktopAlertsState();
  }
  let result: NotificationPermission;
  try {
    result = await Notification.requestPermission();
  } catch {
    return {
      on: false,
      error: "The browser did not allow the permission request. Try again.",
    };
  }
  if (result === "granted") {
    setDesktopAlertsPreference(true);
    return { on: true, error: null };
  }
  if (result === "denied") {
    return {
      on: false,
      error:
        "Notifications are blocked for this site in your browser. Click the lock/site icon in the address bar, allow Notifications, then turn this on again.",
    };
  }
  return {
    on: false,
    error: "Permission was not given, so desktop alerts stay off.",
  };
}

export function disableDesktopAlerts(): DesktopAlertsState {
  setDesktopAlertsPreference(false);
  return { on: false, error: null };
}
