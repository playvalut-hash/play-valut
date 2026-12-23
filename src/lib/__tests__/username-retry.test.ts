import { describe, expect, it } from "vitest";

import {
  gameShortForm,
  generateUsername,
  insertGameAccountWithUniqueUsername,
} from "../utils";

// Short-username rule (user, 2026-12-23): name letters + game short
// form + digit(s), 4-8 chars total. Replaces prefix + 6 digits.
describe("generateUsername shape", () => {
  it("is name letters + game short form + digit", () => {
    expect(gameShortForm("Orion Stars")).toBe("OS");
    expect(gameShortForm("Game Vault")).toBe("GV");
    expect(gameShortForm("Juwa 777")).toBe("JU");
    expect(gameShortForm("Fire Kirin")).toBe("FK");
    expect(generateUsername("Ahmed", "Orion Stars")).toMatch(/^ahmeOS\d$/);
    expect(generateUsername("Bilal", "Game Vault")).toMatch(/^bilaGV\d$/);
    expect(generateUsername("Guest-6f62", "Spin City")).toMatch(
      /^guesSC\d$/,
    );
  });

  it("stays within 4-8 chars and escalates digits on retries", () => {
    for (let attempt = 0; attempt < 10; attempt++) {
      const u = generateUsername("Alexander", "Orion Stars", attempt);
      expect(u.length).toBeGreaterThanOrEqual(4);
      expect(u.length).toBeLessThanOrEqual(8);
    }
    expect(generateUsername("Ahmed", "Orion Stars", 6)).toMatch(
      /^ahmeOS\d{2}$/,
    );
    expect(generateUsername("Ahmed", "Orion Stars", 9)).toMatch(
      /^ahmOS\d{3}$/,
    );
    expect(generateUsername("Al", "Juwa")).toMatch(/^alJU\d$/);
  });
});

describe("insertGameAccountWithUniqueUsername (audit H6)", () => {
  it("regenerates the username on 23505 and succeeds", async () => {
    const tried: string[] = [];
    let calls = 0;
    const out = await insertGameAccountWithUniqueUsername("Ahmed", "Juwa 777", {
      tryInsert: async (username) => {
        tried.push(username);
        calls++;
        if (calls < 3) return { id: null, errorCode: "23505" };
        return { id: "acc-1", errorCode: null };
      },
      findExisting: async () => null,
    });
    expect(out).toMatchObject({ id: "acc-1", status: "creating", created: true });
    expect(out?.username).toMatch(/^ahmeJU\d$/);
    expect(tried).toHaveLength(3);
  });

  it("returns the existing row when the failure was a player+game race", async () => {
    const out = await insertGameAccountWithUniqueUsername("Ahmed", "Juwa 777", {
      tryInsert: async () => ({ id: null, errorCode: "23505" }),
      findExisting: async () => ({ id: "acc-old", status: "active" }),
    });
    expect(out).toEqual({
      id: "acc-old",
      status: "active",
      created: false,
      username: null,
    });
  });

  it("gives up after 10 collisions", async () => {
    let calls = 0;
    const out = await insertGameAccountWithUniqueUsername("Ahmed", "Juwa 777", {
      tryInsert: async () => {
        calls++;
        return { id: null, errorCode: "23505" };
      },
      findExisting: async () => null,
    });
    expect(out).toBeNull();
    expect(calls).toBe(10);
  });

  it("stops immediately on a non-unique error", async () => {
    let calls = 0;
    const out = await insertGameAccountWithUniqueUsername("Ahmed", "Juwa 777", {
      tryInsert: async () => {
        calls++;
        return { id: null, errorCode: "42501" };
      },
      findExisting: async () => null,
    });
    expect(out).toBeNull();
    expect(calls).toBe(1);
  });
});
