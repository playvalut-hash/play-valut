/**
 * Chat retention rule (user decision, 2027-01-02).
 *
 * Keeps the free-tier database light without ever looking empty:
 * - Promotion inbox messages (admin-sent, body.promo_id set) are
 *   deleted rolling after 10 days — only the OLD ones. Promos from
 *   the last 10 days stay, so a player who keeps receiving offers
 *   always sees recent ones; the inbox never empties from this.
 * - Real conversation TEXT is kept 3 months (90 days), then deleted.
 * - Everything else is kept forever until an admin deletes it:
 *   game-account cards (kind "account"), payment cards
 *   ("payment_card"), payment/deposit screenshots ("shot" rows and
 *   deposit rows), games/payment lists, activation cards and the
 *   side-specific notes. Player accounts and game accounts live in
 *   their own tables and are never touched here.
 *
 * Pure logic only — the DB sweep lives in chat-retention-server.ts.
 */

export const PROMO_MESSAGE_RETENTION_DAYS = 10;
export const CONVERSATION_TEXT_RETENTION_DAYS = 90; // 3 months

const DAY_MS = 24 * 60 * 60 * 1000;

export function promoMessageCutoffIso(now: number = Date.now()): string {
  return new Date(now - PROMO_MESSAGE_RETENTION_DAYS * DAY_MS).toISOString();
}

export function conversationTextCutoffIso(now: number = Date.now()): string {
  return new Date(
    now - CONVERSATION_TEXT_RETENTION_DAYS * DAY_MS,
  ).toISOString();
}

/** A promotion inbox message carries its promotion id in the body. */
export function isPromoMessageBody(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const promoId = (body as { promo_id?: unknown }).promo_id;
  return typeof promoId === "string" && promoId.length > 0;
}

export interface RetentionRow {
  kind: string;
  sender: string;
  body: unknown;
  createdAt: string;
}

export type RetentionAction = "keep" | "delete-promo" | "delete-text";

/**
 * What the sweep may do with one chat row. Only plain text rows are
 * ever deleted: promo text after 10 days, other conversation text
 * after 90 days. Every card/screenshot/list/note kind is kept
 * forever, whatever its age.
 */
export function retentionAction(
  row: RetentionRow,
  now: number = Date.now(),
): RetentionAction {
  if (row.kind !== "text") return "keep";
  const t = Date.parse(row.createdAt);
  if (!Number.isFinite(t)) return "keep";
  const ageMs = now - t;
  if (
    row.sender === "admin" &&
    isPromoMessageBody(row.body) &&
    ageMs > PROMO_MESSAGE_RETENTION_DAYS * DAY_MS
  ) {
    return "delete-promo";
  }
  if (ageMs > CONVERSATION_TEXT_RETENTION_DAYS * DAY_MS) {
    return "delete-text";
  }
  return "keep";
}
