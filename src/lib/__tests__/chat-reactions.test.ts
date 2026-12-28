import { describe, expect, it } from "vitest";
import {
  isReactableKind,
  isReactionEmoji,
  parseChatReactions,
  toggleReactionBody,
} from "../chat-reactions";

describe("chat reactions", () => {
  it("only allows the WhatsApp emoji row", () => {
    expect(isReactionEmoji("❤️")).toBe(true);
    expect(isReactionEmoji("🙏")).toBe(true);
    expect(isReactionEmoji("🔥")).toBe(false);
    expect(isReactionEmoji("")).toBe(false);
    expect(isReactionEmoji(null)).toBe(false);
  });

  it("never reacts to side notes or system pills", () => {
    expect(isReactableKind("text")).toBe(true);
    expect(isReactableKind("shot")).toBe(true);
    expect(isReactableKind("system")).toBe(false);
    expect(isReactableKind("player_note")).toBe(false);
    expect(isReactableKind("admin_note")).toBe(false);
  });

  it("parses stored reactions fail-soft", () => {
    expect(parseChatReactions(null)).toEqual({});
    expect(parseChatReactions({ text: "hi" })).toEqual({});
    expect(
      parseChatReactions({
        reactions: { player: "❤️", admin: "🔥", other: "👍" },
      }),
    ).toEqual({ player: "❤️" });
  });

  it("adds, replaces and removes one side without touching the other", () => {
    const body = { text: "hello", reactions: { admin: "👍" } };
    const added = toggleReactionBody(body, "player", "❤️");
    expect(added).toEqual({
      text: "hello",
      reactions: { admin: "👍", player: "❤️" },
    });
    const replaced = toggleReactionBody(added, "player", "😂");
    expect(parseChatReactions(replaced)).toEqual({
      admin: "👍",
      player: "😂",
    });
    const removed = toggleReactionBody(replaced, "player", "😂");
    expect(parseChatReactions(removed)).toEqual({ admin: "👍" });
    const empty = toggleReactionBody(removed, "admin", "👍");
    expect(empty).toEqual({ text: "hello" });
  });
});
