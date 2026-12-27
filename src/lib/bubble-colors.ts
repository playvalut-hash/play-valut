/**
 * Player chat bubble colours (user, 2026-12-27): the admin picks one
 * professional colour in Branding and the player's message bubbles
 * use it on BOTH the player site and the admin site, so the player
 * side of the conversation looks the same everywhere.
 *
 * Gold is the default (today's look). Every option carries its own
 * text colour with readable contrast on the bubble background.
 * The stored value is the id (branding.chat_bubble_color, migration
 * 0042); anything unknown falls back to gold.
 */

export interface BubbleColor {
  id: string;
  label: string;
  /** Bubble background. */
  bg: string;
  /** Message text on that background. */
  text: string;
}

export const BUBBLE_COLORS: readonly BubbleColor[] = [
  { id: "gold", label: "Gold", bg: "#d4af37", text: "#1a1405" },
  { id: "blue", label: "Blue", bg: "#1d4ed8", text: "#ffffff" },
  { id: "teal", label: "Teal", bg: "#0f766e", text: "#ffffff" },
  { id: "green", label: "Green", bg: "#166534", text: "#ffffff" },
  { id: "purple", label: "Purple", bg: "#6d28d9", text: "#ffffff" },
  { id: "pink", label: "Pink", bg: "#be185d", text: "#ffffff" },
  { id: "rose", label: "Rose", bg: "#be123c", text: "#ffffff" },
  { id: "orange", label: "Orange", bg: "#c2410c", text: "#ffffff" },
  { id: "slate", label: "Slate", bg: "#334155", text: "#ffffff" },
] as const;

export const DEFAULT_BUBBLE_COLOR = "gold";

export function isBubbleColorId(value: unknown): value is string {
  return (
    typeof value === "string" && BUBBLE_COLORS.some((c) => c.id === value)
  );
}

/** Resolve a stored value to its colour, gold for anything unknown. */
export function bubbleColor(value: unknown): BubbleColor {
  return (
    BUBBLE_COLORS.find((c) => c.id === value) ??
    BUBBLE_COLORS.find((c) => c.id === DEFAULT_BUBBLE_COLOR)!
  );
}
