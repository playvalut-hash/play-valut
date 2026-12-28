import { describe, expect, it } from "vitest";
import {
  isQuotableKind,
  makeChatQuote,
  parseChatQuote,
  quotePreviewText,
  quoteSenderLabel,
} from "../chat-quote";

describe("chat quote replies", () => {
  it("snapshots text messages and truncates long ones", () => {
    const quote = makeChatQuote({
      id: "m1",
      sender: "player",
      kind: "text",
      body: { text: "x".repeat(400) },
    });
    expect(quote?.id).toBe("m1");
    expect(quote?.text).toHaveLength(280);
  });

  it("previews cards and photos with human labels", () => {
    expect(quotePreviewText({ kind: "shot", body: {} })).toContain("Photo");
    expect(
      quotePreviewText({ kind: "shot", body: { caption: "Paid $50" } }),
    ).toBe("Paid $50");
    expect(
      quotePreviewText({
        kind: "payment_card",
        body: { snapshot: { name: "Cash App" } },
      }),
    ).toContain("Cash App");
    expect(quotePreviewText({ kind: "account", body: {} })).toContain(
      "Game account",
    );
  });

  it("never quotes side-specific notes or system pills", () => {
    expect(isQuotableKind("player_note")).toBe(false);
    expect(isQuotableKind("admin_note")).toBe(false);
    expect(isQuotableKind("system")).toBe(false);
    expect(
      makeChatQuote({
        id: "n1",
        sender: "system",
        kind: "admin_note",
        body: { text: "secret" },
      }),
    ).toBeNull();
  });

  it("parses stored quotes fail-soft", () => {
    expect(parseChatQuote({ text: "hi" })).toBeNull();
    expect(parseChatQuote(null)).toBeNull();
    expect(parseChatQuote({ quote: { id: "m1", text: "" } })).toBeNull();
    expect(
      parseChatQuote({
        quote: { id: "m1", sender: "admin", kind: "text", text: "hello" },
      }),
    ).toEqual({ id: "m1", sender: "admin", kind: "text", text: "hello" });
  });

  it("labels the quoted sender per viewer", () => {
    const fromPlayer = { id: "m1", sender: "player", kind: "text", text: "hi" };
    const fromAdmin = { id: "m2", sender: "admin", kind: "text", text: "hi" };
    expect(quoteSenderLabel(fromPlayer, "player")).toBe("You");
    expect(quoteSenderLabel(fromAdmin, "player")).toBe("Support");
    expect(quoteSenderLabel(fromPlayer, "admin", "Rose Kelley")).toBe(
      "Rose Kelley",
    );
    expect(quoteSenderLabel(fromAdmin, "admin", "Rose Kelley")).toBe("You");
  });
});
