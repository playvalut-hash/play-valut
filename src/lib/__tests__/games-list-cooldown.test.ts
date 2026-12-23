import { describe, expect, it } from "vitest";

import {
  GAMES_LIST_COOLDOWN_MS,
  shouldAutoSendGamesList,
} from "@/lib/chat-intent";

/**
 * User rule (2026-12-23): the auto games-list chip must not drop
 * again mid-chat. Within the cooldown window an agent deals with
 * the player manually; after it, a fresh chip is fine.
 */
describe("games-list chip cooldown", () => {
  const now = Date.parse("2026-12-23T12:00:00.000Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it("sends when no chip was ever sent", () => {
    expect(shouldAutoSendGamesList(null, now)).toBe(true);
    expect(shouldAutoSendGamesList(undefined, now)).toBe(true);
  });

  it("suppresses a repeat chip minutes later, mid-chat", () => {
    expect(shouldAutoSendGamesList(ago(5 * 60 * 1000), now)).toBe(false);
    expect(shouldAutoSendGamesList(ago(60 * 60 * 1000), now)).toBe(false);
  });

  it("suppresses just inside the cooldown window", () => {
    expect(shouldAutoSendGamesList(ago(GAMES_LIST_COOLDOWN_MS - 1), now)).toBe(
      false,
    );
  });

  it("sends again once the cooldown has passed", () => {
    expect(shouldAutoSendGamesList(ago(GAMES_LIST_COOLDOWN_MS), now)).toBe(
      true,
    );
    expect(shouldAutoSendGamesList(ago(5 * 60 * 60 * 1000), now)).toBe(true);
  });

  it("fails open on an unparseable timestamp", () => {
    expect(shouldAutoSendGamesList("not-a-date", now)).toBe(true);
  });
});
