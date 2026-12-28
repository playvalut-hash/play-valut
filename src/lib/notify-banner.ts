/**
 * When the player "Never miss a bonus" banner may show (2026-12-26).
 *
 * Once notifications are granted the banner never shows again — not
 * for the home-screen install either (the agent chat card and the
 * browser menu still offer install). A dismissal is permanent, not
 * timed: the X must survive screens and sessions. Denied also hides
 * it, because the browser will not prompt again anyway; if the
 * player later allows notifications in browser settings the live
 * permission check takes over.
 *
 * Guests (player.email === null, 2026-12-27) never see this banner:
 * their only prompt is Activate account. It appears once they have
 * registered, like every other player.
 */
export function shouldShowNotifyBanner(state: {
  permission: NotificationPermission | null;
  installed: boolean;
  dismissed: boolean;
  grantedSeen: boolean;
  isGuest?: boolean;
}): boolean {
  if (state.isGuest) return false;
  if (state.grantedSeen) return false;
  if (state.permission === "granted") return false;
  if (state.permission === "denied") return false;
  if (state.dismissed) return false;
  if (state.permission === "default") return true;
  // Notifications unsupported (e.g. iPhone Safari tab): the banner's
  // job is the home-screen install guidance, once, until dismissed.
  return !state.installed;
}

/**
 * iPhone/iPad Safari detection (2026-12-27).
 *
 * iOS web push only works from a home-screen web app, and that app
 * can only be created from Safari's Share sheet. Chrome/Firefox/
 * Edge on iOS (CriOS/FxiOS/EdgiOS) cannot create it, so the guide
 * must not show there — it would send the player to a Share menu
 * that cannot finish the job. iPadOS Safari reports a Macintosh
 * user agent, so touch points separate it from a real Mac.
 */
export function isIosSafari(
  userAgent: string,
  maxTouchPoints = 0,
): boolean {
  if (/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(userAgent)) return false;
  if (!/Safari\//i.test(userAgent)) return false;
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/**
 * The step-by-step Add to Home Screen guide shows only to a
 * registered player in iPhone/iPad Safari who has not installed
 * yet. Guests keep Activate account as their only prompt, an
 * installed app gets the normal Turn on alerts banner instead,
 * and a dismissal is permanent like the banner's.
 */
export function shouldShowIosHomeScreenGuide(state: {
  iosSafari: boolean;
  installed: boolean;
  dismissed: boolean;
  grantedSeen: boolean;
  isGuest?: boolean;
}): boolean {
  if (state.isGuest) return false;
  if (!state.iosSafari) return false;
  if (state.installed) return false;
  if (state.grantedSeen) return false;
  if (state.dismissed) return false;
  return true;
}
