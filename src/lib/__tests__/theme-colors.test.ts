import { describe, expect, it } from "vitest";

import {
  THEME_COLORS,
  isThemeColorId,
  themeColor,
  themeCssVars,
} from "@/lib/theme-colors";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("site theme colours", () => {
  it("forest is the default and unknown values fall back to it", () => {
    expect(themeColor("gold").id).toBe("gold");
    expect(themeColor("blue").id).toBe("blue");
    expect(themeColor("neon").id).toBe("forest");
    expect(themeColor(null).id).toBe("forest");
    expect(themeColor(undefined).id).toBe("forest");
    expect(isThemeColorId("purple")).toBe(true);
    expect(isThemeColorId("neon")).toBe(false);
    expect(isThemeColorId(42)).toBe(false);
  });

  it("every option has readable contrast", () => {
    for (const c of THEME_COLORS) {
      // Button text on the accent background.
      expect(contrast(c.main, c.ink), `${c.id} ink`).toBeGreaterThanOrEqual(4.5);
      // Light accent (links) on the dark site background.
      expect(contrast(c.light, "#0c1424"), `${c.id} light`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("forest/green are emerald accents on the previous navy surfaces", () => {
    expect(isThemeColorId("forest")).toBe(true);
    for (const id of ["forest", "green"]) {
      const vars = themeCssVars(id);
      // Green-on-green surfaces reverted 2026-12-27: navy stays.
      expect(vars["--color-bg"]).toBe("#0c1424");
      expect(vars["--color-navy"]).toBe("#0b0e14");
      expect(vars["--color-card"]).toBe("#151a26");
      expect(vars["--pv-body-gradient"]).toBe("none");
    }
    const vars = themeCssVars("forest");
    expect(vars["--color-gold"]).toBe("#35b779");
    expect(vars["--color-gold-2"]).toBe("#35b779");
    // Bubble colour is independent: no bubble vars in theme output.
    expect(Object.keys(vars).some((k) => k.includes("bubble"))).toBe(false);
  });

  it("switching away from forest resets surfaces to default navy", () => {
    const vars = themeCssVars("gold");
    expect(vars["--color-bg"]).toBe("#0c1424");
    expect(vars["--color-card"]).toBe("#151a26");
    expect(vars["--pv-body-gradient"]).toBe("none");
  });

  it("text stays bold-white bright on the unchanged navy surfaces", () => {
    for (const c of THEME_COLORS) {
      const vars = themeCssVars(c.id);
      // Backgrounds untouched (user correction 2026-12-28: only the
      // text format changes, never a green background).
      expect(vars["--color-bg"]).toBe("#0c1424");
      expect(vars["--color-card"]).toBe("#151a26");
      // Every text level reads clearly on bg and card.
      for (const key of ["--color-ink", "--color-ink-2", "--color-ink-3"]) {
        expect(contrast(vars[key], "#0c1424"), `${c.id} ${key} on bg`).toBeGreaterThanOrEqual(7);
        expect(contrast(vars[key], "#151a26"), `${c.id} ${key} on card`).toBeGreaterThanOrEqual(7);
      }
      expect(vars["--color-ink"]).toBe("#ffffff");
    }
  });

  it("css vars override the whole gold token family", () => {
    const vars = themeCssVars("blue");
    expect(vars["--color-gold"]).toBe("#2563eb");
    expect(vars["--color-gold-2"]).toBe("#60a5fa");
    expect(vars["--color-gold-light"]).toBe("#60a5fa");
    expect(vars["--color-gold-ink"]).toBe("#ffffff");
    expect(vars["--color-text-ongold"]).toBe("#ffffff");
    expect(vars["--color-gold-bg"]).toContain("#2563eb");
  });
});
