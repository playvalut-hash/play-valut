/** WhatsApp-style chat scroll rules (2026-12-27).
 *
 * The scroll-to-bottom arrow appears ONLY when the reader has scrolled
 * up away from the newest message; at (or near) the bottom it stays
 * hidden. New incoming messages while scrolled up do not yank the
 * view down — they count up on the arrow badge instead.
 */

/** Distance from the bottom (px) beyond which the reader counts as
 *  "scrolled up" and the arrow shows. Generous enough that a small
 *  nudge or a tall last card never flashes the arrow. */
export const AWAY_FROM_BOTTOM_PX = 240;

export function distanceFromBottom(el: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): number {
  return Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight);
}

export function isAwayFromBottom(el: {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}): boolean {
  return distanceFromBottom(el) > AWAY_FROM_BOTTOM_PX;
}
