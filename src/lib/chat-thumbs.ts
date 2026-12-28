/**
 * Meta-style thumbs-up quick send (user rule, 2026-12-28): a small
 * 👍 button in the composer sends ONLY a thumbs up — no text. The
 * message renders as one big emoji instead of a normal text bubble,
 * on both the player and admin chats.
 */
export const THUMBS_UP = "\u{1F44D}";

/** True when a message is exactly one thumbs up (typed or button-sent). */
export function isThumbsUpOnly(text: string | null | undefined): boolean {
  return typeof text === "string" && text.trim() === THUMBS_UP;
}
