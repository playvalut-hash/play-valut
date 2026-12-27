import { describe, expect, it } from "vitest";

import {
  compareInboxPlayers,
  inboxActivityAt,
  type InboxOrderable,
} from "../inbox-order";

/**
 * 2026-12-26 bug: newly registered Tah Zafar (no messages yet) showed
 * only under Active, not at the top of All — no-message players sorted
 * to the bottom of the page regardless of signup time.
 */

const NOW = "2026-12-26T22:36:00.000Z";
const HOUR_AGO = "2026-12-26T21:36:00.000Z";
const DAY_AGO = "2026-12-25T22:36:00.000Z";
const THREE_DAYS_AGO = "2026-12-23T22:36:00.000Z";

function player(
  id: string,
  createdAt: string,
  lastMessageAt: string | null,
): InboxOrderable {
  return { id, createdAt, lastMessageAt };
}

describe("inboxActivityAt", () => {
  it("uses signup time when the player has no messages", () => {
    expect(inboxActivityAt(player("new", NOW, null))).toBe(NOW);
  });

  it("uses the last message when it is newer than signup", () => {
    expect(inboxActivityAt(player("old", THREE_DAYS_AGO, HOUR_AGO))).toBe(
      HOUR_AGO,
    );
  });
});

describe("compareInboxPlayers", () => {
  it("puts a just-registered no-message player at the top of All", () => {
    const rows = [
      player("guest-1d", THREE_DAYS_AGO, DAY_AGO),
      player("guest-3d", THREE_DAYS_AGO, THREE_DAYS_AGO),
      player("tah-zafar", NOW, null),
    ].sort(compareInboxPlayers);
    expect(rows.map((r) => r.id)).toEqual([
      "tah-zafar",
      "guest-1d",
      "guest-3d",
    ]);
  });

  it("keeps a recently-messaged player above an older no-message signup", () => {
    const rows = [
      player("quiet-signup", DAY_AGO, null),
      player("messaged", THREE_DAYS_AGO, HOUR_AGO),
    ].sort(compareInboxPlayers);
    expect(rows.map((r) => r.id)).toEqual(["messaged", "quiet-signup"]);
  });

  it("orders no-message players newest signup first", () => {
    const rows = [
      player("older", DAY_AGO, null),
      player("newer", HOUR_AGO, null),
    ].sort(compareInboxPlayers);
    expect(rows.map((r) => r.id)).toEqual(["newer", "older"]);
  });
});
