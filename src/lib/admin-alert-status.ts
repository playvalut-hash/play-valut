/**
 * Admin alert diagnostics (2026-12-28): M reported no sound /
 * desktop notification on player messages even after the first
 * fix, with no way to see WHY. The shell records what actually
 * happened (channel state, last event, last alert, last silent
 * reason) in a tiny in-page store; Settings shows it plainly
 * next to Test sound / Test notification buttons.
 */

export interface AdminAlertStatus {
  /** Realtime channel: connecting | subscribed | error | closed */
  channel: string;
  /** ISO time of last player-message event seen (realtime/poll). */
  lastEventAt: string | null;
  /** ISO time sound+desktop last fired for a player message. */
  lastAlertAt: string | null;
  /** Why the last event stayed silent, plain words. */
  lastSilentReason: string | null;
}

const initial: AdminAlertStatus = {
  channel: "connecting",
  lastEventAt: null,
  lastAlertAt: null,
  lastSilentReason: null,
};

let status: AdminAlertStatus = { ...initial };
const listeners = new Set<() => void>();

export function getAdminAlertStatus(): AdminAlertStatus {
  return status;
}

export function setAdminAlertStatus(patch: Partial<AdminAlertStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}

export function subscribeAdminAlertStatus(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/**
 * Poll-fallback decision v2: alert on a NEWEST unread message id
 * created after this admin tab opened, even when the unread COUNT
 * did not rise (one message read + one new = same count, the old
 * count-only check missed it). Old unread from before the tab
 * opened never alerts.
 */
export function shouldLatestUnreadAlert(input: {
  latestId: string | null;
  latestCreatedAt: string | null;
  tabOpenedAt: number;
  alreadyAlerted: boolean;
}): boolean {
  if (!input.latestId || input.alreadyAlerted) return false;
  if (!input.latestCreatedAt) return false;
  const created = new Date(input.latestCreatedAt).getTime();
  if (Number.isNaN(created)) return false;
  // 5s grace: a message landing during tab load still alerts.
  return created >= input.tabOpenedAt - 5_000;
}
