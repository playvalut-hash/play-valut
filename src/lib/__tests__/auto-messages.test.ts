import { describe, expect, it } from "vitest";
import { ALL_AUTO_MESSAGES, playAgainReply, playAgainText } from "@/lib/auto-messages";
import { QUICK_REPLIES } from "@/app/(admin)/_quick-replies";

describe("auto message style (user rule 2026-12-27)", () => {
  it("every auto message is short, human, and has no em dash", () => {
    for (const message of ALL_AUTO_MESSAGES) {
      expect(message).not.toContain("—");
      expect(message.length).toBeLessThanOrEqual(70);
      expect(message.trim().length).toBeGreaterThan(0);
    }
  });

  it("Play Again sends the exact player message and a short reply", () => {
    expect(playAgainText("Orion Stars")).toBe("I want to play Orion Stars");
    expect(playAgainText("Juwa 777")).toBe("I want to play Juwa 777");
    const reply = playAgainReply();
    expect(reply).not.toContain("—");
    expect(reply.length).toBeLessThanOrEqual(70);
  });

  it("quick replies follow the same style", () => {
    for (const preset of Object.values(QUICK_REPLIES)) {
      expect(preset.message).not.toContain("—");
      expect(preset.message.length).toBeLessThanOrEqual(80);
    }
  });

});
