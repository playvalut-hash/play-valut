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
