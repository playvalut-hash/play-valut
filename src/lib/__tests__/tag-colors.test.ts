import { describe, expect, it } from "vitest";

import { tagColor } from "../tag-colors";

describe("tagColor", () => {
  it("gives known tags their fixed colours", () => {
    expect(tagColor("VIP").text).toBe("#f5b942"); // gold
    expect(tagColor("paid").text).toBe("#34d399"); // green
    expect(tagColor("High Roller").text).toBe("#c084fc"); // purple
    expect(tagColor("Follow-up").text).toBe("#60a5fa"); // blue
    expect(tagColor("follow up").text).toBe("#60a5fa");
    expect(tagColor("Bonus hunter").text).toBe("#fb923c"); // orange
    expect(tagColor("At risk").text).toBe("#f87171"); // red
    expect(tagColor("New player").text).toBe("#2dd4bf"); // teal
  });

  it("is case/space-insensitive so inbox and detail match", () => {
    expect(tagColor("  VIP ")).toEqual(tagColor("vip"));
    expect(tagColor("High   Roller")).toEqual(tagColor("high roller"));
  });

  it("gives a custom tag a stable palette colour", () => {
    const a = tagColor("whale watcher");
    expect(a).toEqual(tagColor("Whale Watcher"));
    expect(a.bg).toBe(`${a.text}24`);
    expect(a.border).toBe(`${a.text}80`);
    expect(a.dot).toBe(a.text);
  });
});
