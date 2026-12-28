import { describe, expect, it } from "vitest";
import { THUMBS_UP, isThumbsUpOnly } from "../chat-thumbs";
import { matchChatIntent } from "../chat-intent";

describe("thumbs-up quick send", () => {
  it("is exactly one thumbs up", () => {
    expect(THUMBS_UP).toBe("\u{1F44D}");
    expect(isThumbsUpOnly(THUMBS_UP)).toBe(true);
    expect(isThumbsUpOnly(`  ${THUMBS_UP} `)).toBe(true);
  });

  it("does not match text or other emoji", () => {
    expect(isThumbsUpOnly("")).toBe(false);
    expect(isThumbsUpOnly(null)).toBe(false);
    expect(isThumbsUpOnly(undefined)).toBe(false);
    expect(isThumbsUpOnly(`${THUMBS_UP} thanks`)).toBe(false);
    expect(isThumbsUpOnly(`${THUMBS_UP}${THUMBS_UP}`)).toBe(false);
    expect(isThumbsUpOnly("\u{2764}\u{FE0F}")).toBe(false);
  });

  it("never triggers an auto reply on the player side", () => {
    expect(matchChatIntent(THUMBS_UP, ["Juwa 777"])).toBe("silent");
  });
});
