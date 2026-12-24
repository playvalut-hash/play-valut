import { describe, expect, it } from "vitest";

import { FIXED_GAME_PASSWORD, generateGamePassword } from "../crypto";

/**
 * Fixed game password (user rule, 2026-12-24): every NEW account gets
 * "123123ab". Replaces the random 8-char generator.
 */

describe("generateGamePassword", () => {
  it("always returns the fixed password", () => {
    for (let i = 0; i < 20; i++) {
      expect(generateGamePassword()).toBe("123123ab");
    }
    expect(FIXED_GAME_PASSWORD).toBe("123123ab");
  });
});
