/** Display label for an unread count badge; null hides the badge. */
export function unreadBadgeLabel(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? "99+" : String(Math.floor(count));
}

/** Browser tab title uses the same unread-message count as Inbox. */
export function adminTabTitle(unreadMessages: number): string {
  const label = unreadBadgeLabel(unreadMessages);
  return label ? `(${label}) PlayVault Admin` : "PlayVault Admin";
}
