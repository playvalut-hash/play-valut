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

export type DesktopAlertsState = {
  /** Preference is ON by default (user rule 2026-12-28: on/off
   *  option rakho, per auto on). Only an explicit Off, a denied
   *  browser permission, or no Notification support turns it off. */
  on: boolean;
  error: string | null;
  /** Preference on but browser permission not granted yet — the
   *  first click/keypress in admin asks for it automatically. */
  needsPermission: boolean;
};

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
      needsPermission: false,
    };
  }
  if (desktopAlertsPreference() === "off") {
    return { on: false, error: null, needsPermission: false };
  }
  if (Notification.permission === "denied") {
    return {
      on: false,
      error:
        "Notifications are blocked for this site in your browser. Click the lock/site icon in the address bar, allow Notifications, then turn this on again.",
      needsPermission: false,
    };
  }
  // Auto ON: no stored preference still means ON. Permission
  // "default" (never asked — the old code showed Off and never
  // asked, so desktop alerts silently never arrived) keeps the
  // toggle On and flags that the first admin click must ask.
  return {
    on: true,
    error: null,
    needsPermission: Notification.permission !== "granted",
  };
}

/** True when a desktop alert may actually be shown right now:
 *  preference on AND browser permission granted. */
export function desktopAlertsAllowed(): boolean {
  const s = desktopAlertsState();
  return s.on && !s.needsPermission;
}

let autoAskDone = false;
/** Auto-ON permission ask: browsers only prompt from a user
 *  gesture, so the admin shell calls this on the first
 *  click/keypress. Once per tab, never when toggled Off. */
export async function autoEnableDesktopAlerts(): Promise<DesktopAlertsState> {
  if (autoAskDone) return desktopAlertsState();
  autoAskDone = true;
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "default" ||
    desktopAlertsPreference() === "off"
  ) {
    return desktopAlertsState();
  }
  return enableDesktopAlerts();
}

/** Turn the toggle on: requests browser permission and reports a
 *  plain error instead of failing silently. */
export async function enableDesktopAlerts(): Promise<DesktopAlertsState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return {
      on: false,
      error: "Desktop alerts are not supported in this browser.",
      needsPermission: false,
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
      needsPermission: true,
    };
  }
  if (result === "granted") {
    setDesktopAlertsPreference(true);
    return { on: true, error: null, needsPermission: false };
  }
  if (result === "denied") {
    return {
      on: false,
      error:
        "Notifications are blocked for this site in your browser. Click the lock/site icon in the address bar, allow Notifications, then turn this on again.",
      needsPermission: false,
    };
  }
  return {
    on: true,
    error: "Permission was not given yet — tap Test notification and allow it.",
    needsPermission: true,
  };
}

export function disableDesktopAlerts(): DesktopAlertsState {
  setDesktopAlertsPreference(false);
  return { on: false, error: null, needsPermission: false };
}
