import { describe, expect, it } from "vitest";
import { ALL_AUTO_MESSAGES } from "@/lib/auto-messages";
import { QUICK_REPLIES } from "@/app/(admin)/_quick-replies";

describe("auto message style (user rule 2026-12-27)", () => {
  it("every auto message is short, human, and has no em dash", () => {
    for (const message of ALL_AUTO_MESSAGES) {
      expect(message).not.toContain("—");
      expect(message.length).toBeLessThanOrEqual(70);
      expect(message.trim().length).toBeGreaterThan(0);
    }
  });

  it("quick replies follow the same style", () => {
    for (const preset of Object.values(QUICK_REPLIES)) {
      expect(preset.message).not.toContain("—");
      expect(preset.message.length).toBeLessThanOrEqual(80);
    }
  });

});
