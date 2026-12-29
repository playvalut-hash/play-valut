import { describe, expect, it } from "vitest";
import { chatBackSeedUrls, shouldSeedChatBack } from "../chat-back";

describe("shouldSeedChatBack", () => {
  it("seeds when chat is the first screen of the load (PWA open)", () => {
    expect(shouldSeedChatBack({ initialPathname: "/app/chat" })).toBe(true);
  });

  it("seeds on every cold open — no session flag to go stale", () => {
    // Regression: the sessionStorage gate stopped seeding after the
    // first session because Android restores it on app reopen.
    for (let open = 0; open < 5; open++) {
      expect(shouldSeedChatBack({ initialPathname: "/app/chat" })).toBe(true);
    }
  });

  it("never seeds when the load started elsewhere (in-app chat)", () => {
    expect(shouldSeedChatBack({ initialPathname: "/app" })).toBe(false);
    expect(shouldSeedChatBack({ initialPathname: "/app/accounts" })).toBe(
      false,
    );
    expect(shouldSeedChatBack({ initialPathname: "/login" })).toBe(false);
  });
});

describe("chatBackSeedUrls", () => {
  it("puts the dashboard under chat so back pops to /app", () => {
    expect(
      chatBackSeedUrls({ pathname: "/app/chat", search: "", hash: "" }),
    ).toEqual({ under: "/app", top: "/app/chat" });
  });

  it("keeps the chat query and hash on the top entry", () => {
    expect(
      chatBackSeedUrls({
        pathname: "/app/chat",
        search: "?from=push",
        hash: "#msg-1",
      }),
    ).toEqual({ under: "/app", top: "/app/chat?from=push#msg-1" });
  });
});
