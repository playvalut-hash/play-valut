import { describe, expect, it } from "vitest";

import {
  CONVERSATION_TEXT_RETENTION_DAYS,
  PROMO_MESSAGE_RETENTION_DAYS,
  conversationTextCutoffIso,
  isPromoMessageBody,
  promoMessageCutoffIso,
  retentionAction,
} from "../chat-retention";
import { cleanupChatRetention } from "../chat-retention-server";

const NOW = Date.parse("2027-01-12T12:00:00Z");
const daysAgo = (d: number) =>
  new Date(NOW - d * 24 * 60 * 60 * 1000).toISOString();

describe("chat retention rule (2027-01-02)", () => {
  it("promo inbox messages delete rolling after 10 days, newer stay", () => {
    expect(PROMO_MESSAGE_RETENTION_DAYS).toBe(10);
    expect(promoMessageCutoffIso(NOW)).toBe("2027-01-02T12:00:00.000Z");
    const promo = (d: number) => ({
      kind: "text",
      sender: "admin",
      body: { text: "120% Bonus", promo_id: "promo-1" },
      createdAt: daysAgo(d),
    });
    // Today / recent promos remain — the inbox never looks empty
    // while offers keep coming.
    expect(retentionAction(promo(0), NOW)).toBe("keep");
    expect(retentionAction(promo(9), NOW)).toBe("keep");
    expect(retentionAction(promo(10), NOW)).toBe("keep");
    // Only the old ones go, rolling day by day.
    expect(retentionAction(promo(11), NOW)).toBe("delete-promo");
    expect(retentionAction(promo(30), NOW)).toBe("delete-promo");
  });

  it("real conversation text is kept 3 months", () => {
    expect(CONVERSATION_TEXT_RETENTION_DAYS).toBe(90);
    expect(conversationTextCutoffIso(NOW)).toBe("2026-10-14T12:00:00.000Z");
    const text = (sender: string, d: number) => ({
      kind: "text",
      sender,
      body: { text: "hello" },
      createdAt: daysAgo(d),
    });
    expect(retentionAction(text("player", 30), NOW)).toBe("keep");
    expect(retentionAction(text("admin", 89), NOW)).toBe("keep");
    expect(retentionAction(text("player", 91), NOW)).toBe("delete-text");
    expect(retentionAction(text("admin", 200), NOW)).toBe("delete-text");
    // An admin text WITHOUT promo_id is conversation, not a promo:
    // it survives the 10-day promo sweep.
    expect(retentionAction(text("admin", 11), NOW)).toBe("keep");
  });

  it("cards, screenshots, lists and notes are kept forever", () => {
    for (const kind of [
      "account",
      "payment_card",
      "shot",
      "games_list",
      "pay_list",
      "activate",
      "system",
      "player_note",
      "admin_note",
    ]) {
      expect(
        retentionAction(
          { kind, sender: "admin", body: { promo_id: "x" }, createdAt: daysAgo(3650) },
          NOW,
        ),
      ).toBe("keep");
    }
  });

  it("promo marker must be a real promo_id", () => {
    expect(isPromoMessageBody({ promo_id: "abc" })).toBe(true);
    expect(isPromoMessageBody({ text: "hi" })).toBe(false);
    expect(isPromoMessageBody({ promo_id: "" })).toBe(false);
    expect(isPromoMessageBody(null)).toBe(false);
    expect(isPromoMessageBody("promo_id")).toBe(false);
  });
});

/** Minimal recording fake for the sweep's query chains. */
function fakeSvc(selectQueues: unknown[][]) {
  const deletes: string[][] = [];
  const filters: Array<[string, unknown[]]> = [];
  const queue = [...selectQueues];
  const svc = {
    from: () => {
      let isDelete = false;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "lt", "not", "order", "limit", "in"]) {
        q[m] = (...args: unknown[]) => {
          filters.push([m, args]);
          if (m === "in" && isDelete) deletes.push(args[1] as string[]);
          return q;
        };
      }
      q.delete = () => {
        isDelete = true;
        return q;
      };
      q.then = (resolve: (v: unknown) => void) => {
        if (isDelete) {
          const ids = deletes[deletes.length - 1] ?? [];
          resolve({ data: ids.map((id) => ({ id })), error: null });
        } else {
          const rows = queue.shift() ?? [];
          resolve({ data: rows, error: null });
        }
      };
      return q;
    },
  };
  return { svc: svc as never, deletes, filters };
}

describe("cleanupChatRetention sweep", () => {
  it("deletes only old promo + old text ids, re-checked in code", async () => {
    const { svc, deletes, filters } = fakeSvc([
      // Promo category candidates (one is a card row a broken
      // filter might return — it must NOT be deleted).
      [
        { id: "promo-old", sender: "admin", kind: "text", body: { promo_id: "p1" }, created_at: daysAgo(11) },
        { id: "card-old", sender: "admin", kind: "account", body: {}, created_at: daysAgo(11) },
        { id: "promo-new", sender: "admin", kind: "text", body: { promo_id: "p2" }, created_at: daysAgo(2) },
      ],
      // Conversation category candidates.
      [
        { id: "text-old", sender: "player", kind: "text", body: { text: "hi" }, created_at: daysAgo(100) },
        { id: "shot-old", sender: "player", kind: "shot", body: { screenshot_path: "p/x.png" }, created_at: daysAgo(100) },
        { id: "pay-old", sender: "admin", kind: "payment_card", body: {}, created_at: daysAgo(100) },
      ],
    ]);
    const out = await cleanupChatRetention(svc, NOW);
    expect(out).toEqual({ promoDeleted: 1, textDeleted: 1, capped: false });
    expect(deletes).toEqual([["promo-old"], ["text-old"]]);
    // Promo query is scoped to admin text with a promo_id marker.
    expect(filters).toContainEqual(["eq", ["sender", "admin"]]);
    expect(filters).toContainEqual(["eq", ["kind", "text"]]);
    expect(filters).toContainEqual(["not", ["body->>promo_id", "is", null]]);
  });

  it("nothing old = nothing deleted", async () => {
    const { svc, deletes } = fakeSvc([[], []]);
    const out = await cleanupChatRetention(svc, NOW);
    expect(out).toEqual({ promoDeleted: 0, textDeleted: 0, capped: false });
    expect(deletes).toEqual([]);
  });
});
