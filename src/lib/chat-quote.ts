/**
 * WhatsApp-style quote replies (2026-12-28).
 *
 * The quote rides inside chat_messages.body jsonb as
 * { text, quote: { id, sender, kind, text } } — no DB column or
 * migration needed, and old clients simply ignore the extra key
 * (fail-soft both ways). The snapshot text is always rebuilt
 * server-side from the original row in the same thread, so a client
 * can never forge a quote that was never said.
 */

export interface ChatQuote {
  id: string;
  sender: string;
  kind: string;
  text: string;
}

const QUOTABLE_KINDS = new Set([
  "text",
  "shot",
  "account",
  "games_list",
  "pay_list",
  "payment_card",
]);

/** Side-specific notes and system pills are never quotable. */
export function isQuotableKind(kind: string): boolean {
  return QUOTABLE_KINDS.has(kind);
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Short human preview of a message, for the quote block. */
export function quotePreviewText(message: {
  kind: string;
  body: Record<string, unknown> | null | undefined;
}): string {
  const body = message.body ?? {};
  switch (message.kind) {
    case "text":
      return str(body["text"]) || "Message";
    case "shot":
      return str(body["caption"]) || "📷 Photo";
    case "account":
      return "🎮 Game account";
    case "games_list":
      return str(body["title"]) || "🎮 Games list";
    case "pay_list":
      return str(body["title"]) || "💳 Payment methods";
    case "payment_card": {
      const snapshot = body["snapshot"] as { name?: unknown } | undefined;
      const name = str(snapshot?.name);
      return name ? `💳 ${name}` : "💳 Payment card";
    }
    default:
      return "Message";
  }
}

const MAX_QUOTE_TEXT = 280;

/** Build the stored snapshot from an original thread row. */
export function makeChatQuote(row: {
  id: string;
  sender: string;
  kind: string;
  body: Record<string, unknown> | null | undefined;
}): ChatQuote | null {
  if (!isQuotableKind(row.kind)) return null;
  const text = quotePreviewText(row).trim().slice(0, MAX_QUOTE_TEXT);
  if (!text) return null;
  return { id: row.id, sender: row.sender, kind: row.kind, text };
}

/** Parse a stored quote back out of a message body (fail-soft). */
export function parseChatQuote(
  body: Record<string, unknown> | null | undefined,
): ChatQuote | null {
  const raw = body?.["quote"] as Record<string, unknown> | undefined;
  if (!raw || typeof raw !== "object") return null;
  const id = str(raw["id"]);
  const text = str(raw["text"]).trim();
  if (!id || !text) return null;
  return {
    id,
    sender: str(raw["sender"]) || "system",
    kind: str(raw["kind"]) || "text",
    text: text.slice(0, MAX_QUOTE_TEXT),
  };
}

/**
 * Who the quoted message was from, in the viewer's words.
 * Player view: own = "You", anything else = "Support".
 * Admin view: player = their name, own side = "You".
 */
export function quoteSenderLabel(
  quote: ChatQuote,
  viewer: "player" | "admin",
  playerName?: string,
): string {
  if (viewer === "player") return quote.sender === "player" ? "You" : "Support";
  return quote.sender === "player" ? playerName || "Player" : "You";
}
