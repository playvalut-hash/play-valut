import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPIN_PRIZES,
  isNoPrize,
  normalizeSpinPrizes,
  parseSpinPrizesText,
  pickSpinOutcome,
  pickSpinPrize,
  spinDayKey,
  spinPrizesToText,
  spinNoWinLine,
  SPIN_SEGMENTS,
  spinFirstPoints,
  spinOutcome,
} from "../spin";

describe("spin prizes", () => {
  it("falls back to defaults for missing or malformed config", () => {
    expect(normalizeSpinPrizes(null)).toEqual([...DEFAULT_SPIN_PRIZES]);
    expect(normalizeSpinPrizes("nope")).toEqual([...DEFAULT_SPIN_PRIZES]);
    expect(normalizeSpinPrizes([{ label: "x", weight: 1 }])).toEqual([
      ...DEFAULT_SPIN_PRIZES,
    ]);
  });

  it("keeps a valid admin list and clamps weights", () => {
    const prizes = normalizeSpinPrizes([
      { label: "10% bonus", weight: 5000 },
      { label: "20% bonus", weight: 0 },
      { label: "Freeplay $5", weight: 5 },
      { label: "Try again tomorrow", weight: 5 },
    ]);
    expect(prizes).toHaveLength(4);
    expect(prizes[0].weight).toBe(1000);
    expect(prizes[1].weight).toBe(1);
  });

  it("parses the admin textarea format and round-trips", () => {
    const parsed = parseSpinPrizesText(
      "10% bonus | 30\nFreeplay $5\n50% bonus | 6\nTry again tomorrow | 12",
    );
    expect("prizes" in parsed && parsed.prizes).toEqual([
      { label: "10% bonus", weight: 30 },
      { label: "Freeplay $5", weight: 1 },
      { label: "50% bonus", weight: 6 },
      { label: "Try again tomorrow", weight: 12 },
    ]);
    if ("prizes" in parsed) {
      expect(parseSpinPrizesText(spinPrizesToText(parsed.prizes))).toEqual(
        parsed,
      );
    }
  });

  it("rejects too few prizes and bad weights with a plain reason", () => {
    expect(parseSpinPrizesText("10% bonus")).toHaveProperty("error");
    expect(
      parseSpinPrizesText("a | x\nb\nc\nd"),
    ).toHaveProperty("error");
  });

  it("weighted pick respects segment boundaries", () => {
    const prizes = [
      { label: "a", weight: 1 },
      { label: "b", weight: 1 },
      { label: "c", weight: 2 },
    ];
    expect(pickSpinPrize(prizes, 0)).toBe(0);
    expect(pickSpinPrize(prizes, 0.3)).toBe(1);
    expect(pickSpinPrize(prizes, 0.9)).toBe(2);
    expect(pickSpinPrize(prizes, 1)).toBe(2);
  });

  it("day key is the UTC date", () => {
    expect(spinDayKey(new Date("2026-12-27T23:59:00Z"))).toBe("2026-12-27");
  });

  it("outcome always lands on a no-prize segment", () => {
    for (const roll of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 0.999]) {
      const at = pickSpinOutcome(DEFAULT_SPIN_PRIZES, roll);
      expect(isNoPrize(DEFAULT_SPIN_PRIZES[at].label)).toBe(true);
    }
    // Admin list with no no-prize segment gets one inserted.
    const prizes = normalizeSpinPrizes([
      { label: "10% bonus", weight: 1 },
      { label: "20% bonus", weight: 1 },
      { label: "50% bonus", weight: 1 },
      { label: "100% bonus", weight: 1 },
    ]);
    expect(prizes.some((p) => isNoPrize(p.label))).toBe(true);
    expect(isNoPrize(prizes[pickSpinOutcome(prizes, 0.5)].label)).toBe(true);
  });

  it("no-win lines vary and carry no em-dash", () => {
    const lines = new Set([0, 0.3, 0.6, 0.9].map(spinNoWinLine));
    expect(lines.size).toBeGreaterThan(1);
    for (const line of lines) expect(line).not.toContain("—");
  });
  it("three-spin points wheel: plus, minus same, try again, net zero", () => {
    const firsts = new Set([0, 0.3, 0.6, 0.9].map(spinFirstPoints));
    expect(firsts).toEqual(new Set([2, 3, 4, 5]));
    for (const roll of [0, 0.3, 0.6, 0.9]) {
      const one = spinOutcome(1, 0, roll);
      expect(one.delta).toBeGreaterThanOrEqual(2);
      expect(one.delta).toBeLessThanOrEqual(5);
      expect(SPIN_SEGMENTS[one.segmentIndex].label).toBe(one.label);
      const two = spinOutcome(2, one.delta, roll);
      expect(two.delta).toBe(-one.delta);
      expect(SPIN_SEGMENTS[two.segmentIndex].label).toBe(two.label);
      const three = spinOutcome(3, one.delta, roll);
      expect(three.delta).toBe(0);
      expect(isNoPrize(three.label)).toBe(true);
      expect(one.delta + two.delta + three.delta).toBe(0);
    }
  });
});
