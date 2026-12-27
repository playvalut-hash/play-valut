/**
 * When should a new-message alert (sound + desktop notification) fire?
 *
 * Rule (user, 2026-12-26): alert in EVERY state — other tab, other
 * window, minimized, behind — except when the person is already
 * looking at that exact chat in the foreground. The old inbox code
 * dropped realtime events entirely while the tab was hidden, which
 * is why minimized admin/player tabs went silent and stale.
 */
export interface AlertViewState {
  /** document.hidden — other tab, minimized, or occluded window. */
  hidden: boolean;
  /** document.hasFocus() — this window is the active one. */
  focused: boolean;
  /** The exact chat the message belongs to is open on screen. */
  viewingThatChat: boolean;
}

export function shouldAlert(state: AlertViewState): boolean {
  if (!state.hidden && state.focused && state.viewingThatChat) return false;
  return true;
}

/** Chat tag shared by local notification + web push so they replace
 *  each other instead of stacking duplicates. */
export function chatAlertTag(playerId: string): string {
  return `pv-chat-${playerId}`;
}
