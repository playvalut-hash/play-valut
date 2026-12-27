import { describe, expect, it } from "vitest";
import {
  BUBBLE_COLORS,
  DEFAULT_BUBBLE_COLOR,
  bubbleColor,
  isBubbleColorId,
} from "@/lib/bubble-colors";

/** WCAG relative luminance + contrast ratio for a #rrggbb pair. */
function luminance(hex: string): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const n = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("player bubble colours", () => {
  it("gold is the default and first option", () => {
    expect(DEFAULT_BUBBLE_COLOR).toBe("gold");
    expect(BUBBLE_COLORS[0].id).toBe("gold");
  });

  it("every option has readable text contrast (WCAG AA)", () => {
    for (const c of BUBBLE_COLORS) {
      expect(contrast(c.bg, c.text), c.id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ids are unique and validated", () => {
    const ids = BUBBLE_COLORS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(isBubbleColorId("blue")).toBe(true);
    expect(isBubbleColorId("neon")).toBe(false);
    expect(isBubbleColorId(null)).toBe(false);
    expect(isBubbleColorId(42)).toBe(false);
  });

  it("unknown stored values fall back to gold", () => {
    expect(bubbleColor("purple").id).toBe("purple");
    expect(bubbleColor("neon").id).toBe("gold");
    expect(bubbleColor(null).id).toBe("gold");
    expect(bubbleColor(undefined).id).toBe("gold");
  });
});
