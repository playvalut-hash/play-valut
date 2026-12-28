import { describe, expect, it } from "vitest";
import {
  DEFAULT_HERO,
  HERO_SOUNDS,
  normalizeHeroConfig,
  normalizeHeroVolume,
  splitHeadline,
  validateHeroConfig,
} from "../hero";

describe("hero config", () => {
  it("defaults have 5 headline variations and 5 music tracks", () => {
    expect(DEFAULT_HERO.headlines).toHaveLength(5);
    expect(HERO_SOUNDS).toHaveLength(5);
    expect(DEFAULT_HERO.ticker.length).toBeGreaterThan(0);
    expect(DEFAULT_HERO.bottom.length).toBeGreaterThan(0);
  });

  it("null / malformed config falls back to defaults (pre-migration)", () => {
    expect(normalizeHeroConfig(null)).toEqual(DEFAULT_HERO);
    expect(normalizeHeroConfig("junk")).toEqual(DEFAULT_HERO);
    expect(normalizeHeroConfig({ ticker: "nope", sound: "nope" }).ticker).toEqual(
      DEFAULT_HERO.ticker,
    );
    expect(normalizeHeroConfig({ sound: "nope" }).sound).toBe(DEFAULT_HERO.sound);
  });

  it("keeps admin text exactly, drops blank lines", () => {
    const cfg = normalizeHeroConfig({
      ticker: ["  🎁 120% BONUS  ", "", "   "],
      headlines: ["PLAY LIKE A LEGEND!"],
      bottom: ["🏆 da*** WON $160"],
      sound: "jackpot-jazz",
      mutedDefault: false,
    });
    expect(cfg.ticker).toEqual(["  🎁 120% BONUS  "]);
    expect(cfg.headlines).toEqual(["PLAY LIKE A LEGEND!"]);
    expect(cfg.bottom).toEqual(["🏆 da*** WON $160"]);
    expect(cfg.sound).toBe("jackpot-jazz");
    expect(cfg.mutedDefault).toBe(false);
  });

  it("validate rejects empty lists and bad track with plain errors", () => {
    const base = structuredClone(DEFAULT_HERO);
    expect(validateHeroConfig({ ...base, ticker: ["  "] }).ok).toBe(false);
    expect(validateHeroConfig({ ...base, headlines: [] }).ok).toBe(false);
    expect(validateHeroConfig({ ...base, sound: "airhorn" }).ok).toBe(false);
    expect(validateHeroConfig(base).ok).toBe(true);
  });

  it("music volume defaults loud enough, clamps, validates", () => {
    expect(DEFAULT_HERO.volume).toBe(70);
    expect(normalizeHeroConfig({}).volume).toBe(70);
    expect(normalizeHeroConfig({ volume: 40 }).volume).toBe(40);
    expect(normalizeHeroVolume(150)).toBe(100);
    expect(normalizeHeroVolume(-5)).toBe(0);
    expect(normalizeHeroVolume("loud")).toBe(70);
    const base = structuredClone(DEFAULT_HERO);
    expect(validateHeroConfig({ ...base, volume: 85 }).ok).toBe(true);
    expect(validateHeroConfig({ ...base, volume: 101 }).ok).toBe(false);
  });

  it("splitHeadline accents the last word", () => {
    expect(splitHeadline("NON-STOP THRILLS!")).toEqual(["NON-STOP ", "THRILLS!"]);
    expect(splitHeadline("PLAY LIKE A LEGEND!")).toEqual([
      "PLAY LIKE A ",
      "LEGEND!",
    ]);
    expect(splitHeadline("JACKPOT!")).toEqual(["", "JACKPOT!"]);
  });
});

describe("hero music tracks", () => {
  it("legacy one-shot sound ids resolve onto music tracks", async () => {
    const { normalizeHeroConfig } = await import("../hero");
    expect(normalizeHeroConfig({ sound: "coin" }).sound).toBe("casino-lounge");
    expect(normalizeHeroConfig({ sound: "bell" }).sound).toBe("midnight-fortune");
  });

  it("5 original looping tracks with sane tempo/chords", async () => {
    const { HERO_TRACKS, resolveHeroTrackId } = await import("../hero-music");
    expect(HERO_TRACKS).toHaveLength(5);
    for (const t of HERO_TRACKS) {
      expect(t.bpm).toBeGreaterThanOrEqual(80);
      expect(t.bpm).toBeLessThanOrEqual(120);
      expect(t.chords).toHaveLength(4);
      expect(t.bass).toHaveLength(4);
      expect(t.pattern).toHaveLength(16);
    }
    expect(resolveHeroTrackId("coin")).toBe("casino-lounge");
    expect(resolveHeroTrackId("nope")).toBeNull();
  });

  it("volume curve is much louder than the old fixed gain", async () => {
    const { heroVolumeToGain } = await import("../hero-music");
    expect(heroVolumeToGain(0)).toBe(0);
    // Old fixed master gain was 0.14 — default 70 must beat it 3x+.
    expect(heroVolumeToGain(70)).toBeGreaterThan(0.42);
    expect(heroVolumeToGain(100)).toBeGreaterThan(heroVolumeToGain(70));
    expect(heroVolumeToGain(30)).toBeLessThan(heroVolumeToGain(70));
  });
});
