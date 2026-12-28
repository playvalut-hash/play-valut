/**
 * WhatsApp-style message reactions (2026-12-28).
 *
 * Reactions ride inside chat_messages.body jsonb as
 * { ..., reactions: { player: "❤️", admin: "👍" } } — one reaction
 * per side, no DB column or migration needed, and old clients simply
 * ignore the extra key (fail-soft both ways). The server actions
 * validate the emoji against the allowlist and rebuild the body from
 * the stored row, so a client can only ever toggle its own side.
 * The chat_messages UPDATE fires the existing realtime channels on
 * both sides, so the other side sees the reaction live.
 */

export const REACTION_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;

export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];
export type ReactionSide = "player" | "admin";

export interface ChatReactions {
  player?: ReactionEmoji;
  admin?: ReactionEmoji;
}

const REACTABLE_KINDS = new Set([
  "text",
  "shot",
  "account",
  "games_list",
  "pay_list",
  "payment_card",
]);

/** Side-specific notes and system pills are never reactable. */
export function isReactableKind(kind: string): boolean {
  return REACTABLE_KINDS.has(kind);
}

export function isReactionEmoji(value: unknown): value is ReactionEmoji {
  return (
    typeof value === "string" &&
    (REACTION_EMOJIS as readonly string[]).includes(value)
  );
}

/** Parse stored reactions back out of a message body (fail-soft). */
export function parseChatReactions(
  body: Record<string, unknown> | null | undefined,
): ChatReactions {
  const raw = body?.["reactions"] as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object") return {};
  const out: ChatReactions = {};
  if (isReactionEmoji(raw["player"])) out.player = raw["player"];
  if (isReactionEmoji(raw["admin"])) out.admin = raw["admin"];
  return out;
}

/**
 * Toggle one side's reaction on a stored body: same emoji again
 * removes it, a different emoji replaces it, the other side is
 * never touched. Returns the new body to persist.
 */
export function toggleReactionBody(
  body: Record<string, unknown> | null | undefined,
  side: ReactionSide,
  emoji: ReactionEmoji,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(body ?? {}) };
  const reactions = parseChatReactions(body);
  if (reactions[side] === emoji) {
    delete reactions[side];
  } else {
    reactions[side] = emoji;
  }
  if (reactions.player || reactions.admin) {
    next["reactions"] = reactions;
  } else {
    delete next["reactions"];
  }
  return next;
}
