import { describe, expect, it } from "vitest";
import {
  AWAY_FROM_BOTTOM_PX,
  distanceFromBottom,
  isAwayFromBottom,
} from "../chat-scroll";

const el = (scrollTop: number) => ({
  scrollHeight: 2000,
  scrollTop,
  clientHeight: 600,
});

describe("chat scroll-to-bottom arrow rule", () => {
  it("is hidden at the bottom", () => {
    expect(distanceFromBottom(el(1400))).toBe(0);
    expect(isAwayFromBottom(el(1400))).toBe(false);
  });

  it("stays hidden for a small nudge up", () => {
    expect(isAwayFromBottom(el(1400 - AWAY_FROM_BOTTOM_PX))).toBe(false);
  });

  it("shows only when scrolled up into older history", () => {
    expect(isAwayFromBottom(el(1400 - AWAY_FROM_BOTTOM_PX - 1))).toBe(true);
    expect(isAwayFromBottom(el(0))).toBe(true);
  });

  it("never reports a negative distance on short threads", () => {
    expect(
      distanceFromBottom({ scrollHeight: 300, scrollTop: 0, clientHeight: 600 }),
    ).toBe(0);
  });
});
