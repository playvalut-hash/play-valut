import { describe, expect, it } from "vitest";

import { gameMenuPlacement } from "../game-menu-placement";

describe("gameMenuPlacement", () => {
  it("opens downward and wider than the trigger when there is room below", () => {
    const p = gameMenuPlacement(
      { top: 200, bottom: 244, left: 900, right: 1120 },
      { width: 1280, height: 900 },
      18,
    );
    expect(p.direction).toBe("down");
    expect(p.width).toBeGreaterThan(220);
    expect(p.top).toBe(248);
    // Never clipped by the right viewport edge.
    expect(p.left + p.width).toBeLessThanOrEqual(1280 - 8);
  });

  it("opens upward when the trigger sits near the bottom", () => {
    const p = gameMenuPlacement(
      { top: 800, bottom: 844, left: 900, right: 1120 },
      { width: 1280, height: 900 },
      18,
    );
    expect(p.direction).toBe("up");
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(800 - 4);
    expect(p.top).toBeGreaterThanOrEqual(8);
  });

  it("caps height to the available space so the menu scrolls, not clips", () => {
    const p = gameMenuPlacement(
      { top: 420, bottom: 464, left: 40, right: 260 },
      { width: 480, height: 640 },
      18,
    );
    // More room above than below, so it flips up and fits there.
    expect(p.direction).toBe("up");
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(420 - 4);
    expect(p.width).toBeLessThanOrEqual(480 - 16);
    expect(p.left).toBeGreaterThanOrEqual(8);
  });
});
