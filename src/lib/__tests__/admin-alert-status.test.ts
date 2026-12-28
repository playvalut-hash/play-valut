import { describe, expect, it } from "vitest";
import { shouldLatestUnreadAlert } from "../admin-alert-status";

const opened = new Date("2026-12-28T14:00:00Z").getTime();

describe("shouldLatestUnreadAlert (poll fallback v2)", () => {
  it("alerts on a new message after tab open, count rise or not", () => {
    expect(
      shouldLatestUnreadAlert({
        latestId: "m2",
        latestCreatedAt: "2026-12-28T14:01:00Z",
        tabOpenedAt: opened,
        alreadyAlerted: false,
      }),
    ).toBe(true);
  });
  it("old unread from before tab open never alerts", () => {
    expect(
      shouldLatestUnreadAlert({
        latestId: "m1",
        latestCreatedAt: "2026-12-28T13:00:00Z",
        tabOpenedAt: opened,
        alreadyAlerted: false,
      }),
    ).toBe(false);
  });
  it("already alerted / missing id stays silent (no double sound)", () => {
    expect(
      shouldLatestUnreadAlert({
        latestId: "m2",
        latestCreatedAt: "2026-12-28T14:01:00Z",
        tabOpenedAt: opened,
        alreadyAlerted: true,
      }),
    ).toBe(false);
    expect(
      shouldLatestUnreadAlert({
        latestId: null,
        latestCreatedAt: null,
        tabOpenedAt: opened,
        alreadyAlerted: false,
      }),
    ).toBe(false);
  });
});
