import { describe, expect, it } from "vitest";
import { shouldSeedChatBack } from "../chat-back";

describe("shouldSeedChatBack", () => {
  it("seeds when chat is the first screen of the session (PWA open)", () => {
    expect(
      shouldSeedChatBack({ pathname: "/app/chat", sessionStarted: false }),
    ).toBe(true);
  });

  it("does not seed when chat was reached from inside the app", () => {
    expect(
      shouldSeedChatBack({ pathname: "/app/chat", sessionStarted: true }),
    ).toBe(false);
  });

  it("never seeds on the dashboard or other pages", () => {
    expect(
      shouldSeedChatBack({ pathname: "/app", sessionStarted: false }),
    ).toBe(false);
    expect(
      shouldSeedChatBack({ pathname: "/app/accounts", sessionStarted: false }),
    ).toBe(false);
  });
});
