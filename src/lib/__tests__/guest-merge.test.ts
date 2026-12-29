import { describe, expect, it } from "vitest";

import {
  GUEST_MERGE_TTL_MS,
  mintGuestMergeToken,
  movableRowIds,
  readGuestMergeToken,
} from "../guest-merge";

const GUEST = "6f259281-9756-4eaf-9c76-1a18a3e871bb";
const SECRET = "test-secret";
const NOW = 1_700_000_000_000;

describe("guest merge token", () => {
  it("round-trips a fresh token", () => {
    const token = mintGuestMergeToken(GUEST, SECRET, NOW);
    expect(readGuestMergeToken(token, SECRET, NOW + 1000)).toBe(GUEST);
  });

  it("rejects an expired token", () => {
    const token = mintGuestMergeToken(GUEST, SECRET, NOW);
    expect(
      readGuestMergeToken(token, SECRET, NOW + GUEST_MERGE_TTL_MS + 1),
    ).toBeNull();
  });

  it("rejects a forged guest id (cookie tampering)", () => {
    const token = mintGuestMergeToken(GUEST, SECRET, NOW);
    const forged = token.replace(
      GUEST,
      "11111111-2222-3333-4444-555555555555",
    );
    expect(readGuestMergeToken(forged, SECRET, NOW + 1000)).toBeNull();
  });

  it("rejects a wrong secret and malformed tokens", () => {
    const token = mintGuestMergeToken(GUEST, SECRET, NOW);
    expect(readGuestMergeToken(token, "other", NOW + 1000)).toBeNull();
    expect(readGuestMergeToken(undefined, SECRET, NOW)).toBeNull();
    expect(readGuestMergeToken("garbage", SECRET, NOW)).toBeNull();
    expect(readGuestMergeToken(token, "", NOW)).toBeNull();
  });
});

describe("movableRowIds (unique-key conflict tables)", () => {
  it("moves only rows whose key the target does not already own", () => {
    const guestRows = [
      { id: "a", game_id: "juwa" },
      { id: "b", game_id: "orion" },
      { id: "c", game_id: "firekirin" },
    ];
    expect(
      movableRowIds(guestRows, new Set(["orion"]), (r) => r.game_id),
    ).toEqual(["a", "c"]);
  });

  it("moves everything when the target owns nothing", () => {
    const guestRows = [{ id: "a", tag: "vip" }];
    expect(movableRowIds(guestRows, new Set(), (r) => r.tag)).toEqual(["a"]);
  });
});
